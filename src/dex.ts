import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { type AcpPermissionPrompt, asAcpPermission, callAcpHost } from "./acp";
import { AgentRuntimeRegistry, acpSocket, resolveRuntime, sendUnsupported } from "./agents";
import { buildBrief, buildFixBrief } from "./brief";
import {
  agentTemplates,
  defaultProjectYaml,
  defaultWorkflowYaml,
  type GlobalConfig,
  type LoadedProject,
  loadGlobalConfig,
  loadProject,
  loadProjectsFile,
  saveGlobalConfig,
  saveProjectsFile,
  writeYaml,
} from "./config";
import { type CredentialStore, createCredentialStore } from "./credentials";
import { type DexDb, id, now, openDb } from "./db";
import { DemoGithubProvider, DemoWorkProvider } from "./demo";
import { loadAgentProposal, proposalToPatch, proposeEnrichment, verifyAcceptance } from "./enrich";
import { DexError } from "./errors";
import { findGitRoot, GitCli } from "./git";
import { extractWorkItemIds, GithubProvider } from "./github";
import {
  acliAuthStatus,
  acliLogin,
  DEFAULT_JIRA_SITE,
  JiraProvider,
  jiraBrowseBase,
  requireAcli,
} from "./jira";
import { Logger } from "./log";
import { type DexPaths, resolvePaths } from "./paths";
import { maybeJoke } from "./personality";
import type { GitHostProvider, WorkProvider } from "./providers";
import { assessReadiness } from "./readiness";
import { buildChangeStack } from "./stack";
import { deriveState, latestTestsByName, recommend } from "./state";
import { TestRunner } from "./tests";
import type {
  AgentRole,
  AgentSession,
  DexEvent,
  PullRequest,
  Recommendation,
  RuntimeKind,
  TaskSnapshot,
} from "./types";
import { WorktreeManager } from "./worktrees";

export type DexOptions = {
  cwd?: string;
  home?: string;
  yes?: boolean;
};

export class Dex {
  readonly paths: DexPaths;
  readonly db: DexDb;
  readonly log: Logger;
  readonly credentials: CredentialStore;
  readonly yes: boolean;
  readonly cwd: string;
  global: GlobalConfig;
  private workProviders = new Map<string, WorkProvider>();
  private gitHosts = new Map<string, GitHostProvider>();

  private constructor(paths: DexPaths, db: DexDb, global: GlobalConfig, options: DexOptions) {
    this.paths = paths;
    this.db = db;
    this.global = global;
    this.yes = options.yes ?? envYes();
    this.cwd = options.cwd ?? process.cwd();
    this.log = new Logger(paths.logsDir);
    this.credentials = createCredentialStore(paths.secretsFile);
  }

  static async open(options: DexOptions = {}) {
    const cwd = options.cwd ?? process.cwd();
    const env = options.home ? { ...process.env, DEX_HOME: options.home } : process.env;
    const paths = resolvePaths(cwd, env);
    await mkdir(paths.configDir, { recursive: true });
    await mkdir(paths.logsDir, { recursive: true });
    await mkdir(paths.worktreesRoot, { recursive: true });
    const db = await openDb(paths.dbFile);
    const global = await loadGlobalConfig(paths);
    return new Dex(paths, db, global, { ...options, cwd });
  }

  close() {
    this.db.close();
  }

  async init(input: {
    name?: string;
    root?: string;
    githubRepo?: string;
    jiraSite?: string;
    jql?: string;
    demo?: boolean;
  }) {
    const root = resolve(input.root ?? this.cwd);
    const git = new GitCli(root);
    const gitRoot = existsSync(join(root, ".git")) ? root : await git.root().catch(() => root);
    const name = input.name ?? guessName(gitRoot);
    const projectId = slugId(name);
    const dexDir = join(gitRoot, ".dex");
    await mkdir(join(dexDir, "agents"), { recursive: true });

    const tests = await detectTestCommands(gitRoot);
    const githubRepo =
      input.githubRepo ?? (await new GitCli(gitRoot).githubRepo().catch(() => undefined));
    const yaml = defaultProjectYaml({
      name,
      id: projectId,
      root: gitRoot,
      githubRepo,
      jiraSite:
        input.jiraSite ?? this.global.jira?.site ?? (input.demo ? undefined : DEFAULT_JIRA_SITE),
      jql: input.jql,
      demo: input.demo,
      tests,
    });
    await writeYaml(join(dexDir, "project.yaml"), yaml);
    await writeYaml(join(dexDir, "workflow.yaml"), defaultWorkflowYaml());
    await writeFile(
      join(dexDir, "README.md"),
      "# Dex project\n\nThis directory is Dex's project configuration. Agents stay native. Dex owns the workflow.\n",
      "utf8",
    );
    for (const [file, body] of Object.entries(agentTemplates)) {
      await writeFile(join(dexDir, "agents", file), body, "utf8");
    }

    await this.registerProject({
      id: projectId,
      name,
      root: gitRoot,
      config: join(dexDir, "project.yaml"),
    });
    this.global.last_project_id = projectId;
    await saveGlobalConfig(this.paths, this.global);
    await this.emit({
      projectId,
      type: "project.initialized",
      summary: `Initialized ${name}`,
    });
    return loadProject(gitRoot);
  }

  async registerProject(project: { id: string; name: string; root: string; config: string }) {
    const stamp = now();
    this.db.upsertProject({
      id: project.id,
      name: project.name,
      rootPath: project.root,
      configPath: project.config,
      createdAt: this.db.getProject(project.id)?.createdAt ?? stamp,
      updatedAt: stamp,
    });
    const file = await loadProjectsFile(this.paths);
    file.projects = [
      ...file.projects.filter((item) => item.id !== project.id),
      { id: project.id, name: project.name, root: project.root, config: project.config },
    ];
    await saveProjectsFile(this.paths, file);
  }

  async resolveProject(explicitId?: string): Promise<LoadedProject> {
    if (explicitId) {
      const record =
        this.db.getProject(explicitId) ??
        (await loadProjectsFile(this.paths)).projects.find((item) => item.id === explicitId);
      if (!record) {
        throw new DexError(`Unknown project ${explicitId}.`, {
          code: "PROJECT_UNKNOWN",
          hint: "Run `dex projects` or `dex init`.",
        });
      }
      const root = "rootPath" in record ? record.rootPath : record.root;
      return await loadProject(root);
    }

    const fromCwd = findGitRoot(this.cwd);
    if (fromCwd && existsSync(join(fromCwd, ".dex", "project.yaml"))) {
      const loaded = await loadProject(fromCwd);
      await this.registerProject({
        id: loaded.config.project.id,
        name: loaded.config.project.name,
        root: loaded.root,
        config: join(loaded.dexDir, "project.yaml"),
      });
      return loaded;
    }

    if (this.global.last_project_id) {
      const record = this.db.getProject(this.global.last_project_id);
      if (record && existsSync(join(record.rootPath, ".dex", "project.yaml"))) {
        return await loadProject(record.rootPath);
      }
    }

    const projects = this.db.listProjects();
    if (projects.length === 1 && existsSync(join(projects[0]!.rootPath, ".dex", "project.yaml"))) {
      return await loadProject(projects[0]!.rootPath);
    }

    throw new DexError("Could not infer the Dex project.", {
      code: "PROJECT_AMBIGUOUS",
      hint: "Run `dex init` in a repository, or `dex project` to select one.",
    });
  }

  async work(project: LoadedProject): Promise<WorkProvider> {
    const key = project.config.project.id;
    const cached = this.workProviders.get(key);
    if (cached) return cached;
    const provider =
      project.config.work.provider === "demo"
        ? new DemoWorkProvider(this.db.listWorkItems(key))
        : await this.jiraProvider(project);
    this.workProviders.set(key, provider);
    return provider;
  }

  async gitHost(project: LoadedProject): Promise<GitHostProvider> {
    const key = project.config.project.id;
    const cached = this.gitHosts.get(key);
    if (cached) return cached;
    const provider =
      project.config.github.provider === "demo"
        ? new DemoGithubProvider(this.db.listPullRequests(key))
        : new GithubProvider(project.config.github.repo);
    this.gitHosts.set(key, provider);
    return provider;
  }

  private async jiraProvider(project: LoadedProject) {
    await requireAcli();
    const status = await acliAuthStatus();
    if (!status.ok) {
      throw new DexError("Jira is not authenticated.", {
        code: "JIRA_AUTH",
        hint: "Run `dex auth jira` or `acli jira auth login --web`.",
      });
    }
    return new JiraProvider(project);
  }

  async authJira(input: { site?: string; email?: string; token?: string; web?: boolean }) {
    const site = jiraBrowseBase(input.site ?? this.global.jira?.site ?? DEFAULT_JIRA_SITE);
    await acliLogin({
      site,
      email: input.email ?? this.global.jira?.email ?? process.env.DEX_JIRA_EMAIL,
      token: input.token,
      web: input.web,
    });
    const status = await acliAuthStatus();
    this.global.jira = {
      site: status.site ? jiraBrowseBase(status.site) : site,
      email: status.email ?? input.email,
    };
    await saveGlobalConfig(this.paths, this.global);
  }

  async sync(project = this.resolveProject()) {
    const loaded = await project;
    let remoteError: string | undefined;
    try {
      const items = await (await this.work(loaded)).listWorkItems();
      for (const item of items) this.db.upsertWorkItem(loaded.config.project.id, item);
      await this.emit({
        projectId: loaded.config.project.id,
        type: "task.loaded",
        summary: `Synced ${items.length} work items`,
      });
    } catch (error) {
      remoteError = error instanceof Error ? error.message : String(error);
      await this.log.warn("work sync failed", { error: remoteError });
    }

    try {
      const prs = await (await this.gitHost(loaded)).listPullRequests();
      for (const pr of prs) {
        const workItemId = pr.linkedWorkItemIds[0] ?? extractWorkItemIds(pr.headRef)[0];
        this.db.upsertPullRequest(loaded.config.project.id, workItemId, pr);
      }
    } catch (error) {
      remoteError ??= error instanceof Error ? error.message : String(error);
      await this.log.warn("github sync failed", { error: remoteError });
    }

    return { project: loaded, cached: Boolean(remoteError), warning: remoteError };
  }

  async tasks(project?: LoadedProject) {
    const loaded = project ?? (await this.resolveProject());
    const synced = await this.sync(Promise.resolve(loaded));
    const items = this.db.listWorkItems(loaded.config.project.id);
    return {
      project: loaded,
      items,
      cached: synced.cached,
      warning: synced.warning,
    };
  }

  async task(taskId: string, project?: LoadedProject): Promise<TaskSnapshot> {
    const loaded = project ?? (await this.resolveProject());
    const work = await this.work(loaded);
    let item = this.db.getWorkItem(loaded.config.project.id, taskId);
    try {
      item = await work.getWorkItem(taskId);
      this.db.upsertWorkItem(loaded.config.project.id, item);
    } catch {
      if (!item) {
        throw new DexError(`Unknown task ${taskId}.`, {
          code: "TASK_UNKNOWN",
          hint: "Run `dex tasks` or `dex sync`.",
        });
      }
    }

    const host = await this.gitHost(loaded);
    const prs = this.db.listPullRequests(loaded.config.project.id);
    let pr = prs.find(
      (itemPr) => itemPr.linkedWorkItemIds.includes(item.id) || itemPr.headRef.includes(item.id),
    );
    try {
      const live = await host.listPullRequests();
      for (const livePr of live)
        this.db.upsertPullRequest(loaded.config.project.id, livePr.linkedWorkItemIds[0], livePr);
      pr =
        live.find(
          (itemPr) =>
            itemPr.linkedWorkItemIds.includes(item.id) || itemPr.headRef.includes(item.id),
        ) ?? pr;
    } catch {
      // cached
    }

    const worktree = this.db.activeWorktree(loaded.config.project.id, item.id);
    if (pr && !pr.headSha && worktree) {
      const sha = await new GitCli(worktree.path).headSha();
      if (sha) {
        pr.headSha = sha;
        this.db.upsertPullRequest(loaded.config.project.id, item.id, pr);
      }
    }

    const githubApproved =
      pr?.reviewDecision === "APPROVED" ||
      pr?.reviews.some((review) => review.state === "APPROVED") === true;
    const localApproved = approvalMatches(
      this.db.getState<LocalApproval>(approvalKey(loaded.config.project.id, item.id)),
      pr,
    );
    const evidenceTests = this.db.listTestRuns(loaded.config.project.id, item.id);
    const latestTests = latestTestsByName(evidenceTests);
    const testsPassed =
      latestTests.length > 0 && latestTests.every((run) => run.status === "passed");
    const files = pr?.files ?? [];
    const changeStack = files.length
      ? buildChangeStack(files, pr?.number)
      : pr
        ? this.db.getChangeStack(loaded.config.project.id, pr.number)
        : undefined;
    if (changeStack && pr)
      this.db.upsertChangeStack(loaded.config.project.id, pr.number, changeStack);
    const evidence = {
      workItem: item,
      readiness: assessReadiness(item),
      worktree,
      agent: this.db.latestAgentRun(loaded.config.project.id, item.id),
      tests: evidenceTests,
      pr,
      findings: this.db.listFindings(loaded.config.project.id, item.id),
      acceptance: verifyAcceptance({
        item,
        implementationText: implementationEvidence(pr),
        testsPassed,
        prBody: pr?.body,
      }),
      changeStack,
      humanApproved: Boolean(githubApproved || localApproved),
      humanReviewRequired: loaded.workflow.workflow.human_review_required,
    };
    const state = deriveState(evidence);
    return { evidence, state, recommendation: recommend(evidence, state) };
  }

  async start(
    taskId: string | undefined,
    options: { runtime?: RuntimeKind; yes?: boolean; autoAllow?: boolean } = {},
  ) {
    const project = await this.resolveProject();
    const idToUse = taskId ?? (await this.pickReadyTask(project));
    const snapshot = await this.task(idToUse, project);
    const item = snapshot.evidence.workItem;
    const active = this.db
      .listAgentRuns(project.config.project.id, item.id)
      .find((run) => run.status === "running");
    if (active) {
      throw new DexError(`${item.id} already has an active agent session.`, {
        code: "TASK_ALREADY_ACTIVE",
        hint: `Run \`dex attach ${item.id}\` or \`dex stop ${item.id}\`.`,
      });
    }

    await this.permit(project, "create_worktree", options.yes);
    const worktrees = new WorktreeManager(this.db, this.paths.worktreesRoot);
    const worktree = await worktrees.ensure(project, item);
    await this.emit({
      projectId: project.config.project.id,
      taskId: item.id,
      type: "worktree.created",
      summary: `Worktree created at ${worktree.path}`,
    });

    const transitionTo = project.workflow.workflow.transitions.on_start.jira_status;
    if (transitionTo) {
      const allowed = await this.permit(project, "jira_transition", options.yes, true);
      if (allowed) {
        try {
          await (await this.work(project)).transition(item.id, transitionTo);
          await this.emit({
            projectId: project.config.project.id,
            taskId: item.id,
            type: "task.transitioned",
            summary: `Jira → ${transitionTo}`,
          });
        } catch (error) {
          await this.log.warn("jira transition skipped", { error: String(error) });
        }
      }
    }

    const role: AgentRole = "implementation";
    const runtime = resolveRuntime(project, role, options.runtime);
    const prompt = await buildBrief({ project, item, worktree, role });
    const agents = new AgentRuntimeRegistry(this.db, await this.gitHost(project));
    const session = await agents.runtime(runtime).start({
      projectId: project.config.project.id,
      workItemId: item.id,
      role,
      agent: project.config.agents.implementation.agent,
      runtime,
      worktreePath: worktree.path,
      branch: worktree.branch,
      prompt,
      command: project.config.agents.implementation.command,
      ...this.agentAllow(options),
    });
    await this.emit({
      projectId: project.config.project.id,
      taskId: item.id,
      sessionId: session.id,
      type: "agent.started",
      summary: `${session.agent} started (${session.role})`,
    });
    if (session.status === "completed") {
      await this.emit({
        projectId: project.config.project.id,
        taskId: item.id,
        sessionId: session.id,
        type: "agent.completed",
        summary: `${session.agent} finished ${session.role}`,
      });
      await this.sync(Promise.resolve(project));
    }
    return {
      project,
      item,
      worktree,
      session,
      joke: maybeJoke("start"),
    };
  }

  async fix(
    target: string | undefined,
    options: { runtime?: RuntimeKind; yes?: boolean; autoAllow?: boolean } = {},
  ) {
    const project = await this.resolveProject();
    const snapshot = target
      ? await this.task(await this.resolveTarget(project, target), project)
      : await this.bestFix(project);
    if (
      snapshot.state !== "FIXING" &&
      snapshot.state !== "VALIDATING" &&
      snapshot.state !== "PR_OPEN"
    ) {
      // still allow a focused fix
    }
    const item = snapshot.evidence.workItem;
    const worktrees = new WorktreeManager(this.db, this.paths.worktreesRoot);
    const worktree = snapshot.evidence.worktree ?? (await worktrees.ensure(project, item));
    const prompt = await buildBrief({
      project,
      item,
      worktree,
      role: "fix",
      extra: buildFixBrief({ item, pr: snapshot.evidence.pr }),
    });
    const runtime = resolveRuntime(project, "fix", options.runtime);
    const agents = new AgentRuntimeRegistry(this.db, await this.gitHost(project));
    const session = await agents.runtime(runtime).start({
      projectId: project.config.project.id,
      workItemId: item.id,
      role: "fix",
      agent: project.config.agents.fix.agent,
      runtime,
      worktreePath: worktree.path,
      branch: worktree.branch,
      prompt,
      command: project.config.agents.fix.command,
      ...this.agentAllow(options),
    });
    await this.emit({
      projectId: project.config.project.id,
      taskId: item.id,
      sessionId: session.id,
      type: "agent.started",
      summary: `Fix agent started for ${item.id}`,
    });
    if (session.status === "completed") {
      await this.sync(Promise.resolve(project));
    }
    return { project, snapshot, session, joke: maybeJoke("fix") };
  }

  async review(
    target: string | undefined,
    options: { runtime?: RuntimeKind; yes?: boolean; autoAllow?: boolean } = {},
  ) {
    const project = await this.resolveProject();
    const snapshot = target
      ? await this.task(await this.resolveTarget(project, target), project)
      : await this.bestReview(project);
    const item = snapshot.evidence.workItem;
    const worktrees = new WorktreeManager(this.db, this.paths.worktreesRoot);
    const worktree = snapshot.evidence.worktree ?? (await worktrees.ensure(project, item));
    const extra = snapshot.evidence.pr
      ? `PR #${snapshot.evidence.pr.number}\n${snapshot.evidence.pr.title}\n\nCompare implementation to acceptance criteria.`
      : "No PR yet. Review the worktree against the ticket.";
    const prompt = await buildBrief({ project, item, worktree, role: "review", extra });
    const runtime = resolveRuntime(project, "review", options.runtime);
    const agents = new AgentRuntimeRegistry(this.db, await this.gitHost(project));
    const session = await agents.runtime(runtime).start({
      projectId: project.config.project.id,
      workItemId: item.id,
      role: "review",
      agent: project.config.agents.review.agent,
      runtime,
      worktreePath: worktree.path,
      branch: worktree.branch,
      prompt,
      command: project.config.agents.review.command,
      ...this.agentAllow(options),
    });
    await this.emit({
      projectId: project.config.project.id,
      taskId: item.id,
      sessionId: session.id,
      type: "pr.reviewed",
      summary: `Review started for ${item.id}`,
    });
    const reviewed = await this.task(item.id, project);
    this.db.resolveOpenFindings(project.config.project.id, item.id, "Acceptance:");
    for (const check of reviewed.evidence.acceptance ?? []) {
      this.db.insertFinding(project.config.project.id, item.id, reviewed.evidence.pr?.number, {
        id: id(),
        severity: check.state === "fail" ? "medium" : check.state === "warn" ? "low" : "info",
        title: `Acceptance: ${check.criterion}`,
        explanation: check.reason,
        source: "dex-agent",
        status: check.state === "fail" ? "open" : "resolved",
        createdAt: now(),
      });
    }
    return { project, snapshot: await this.task(item.id, project), session };
  }

  async test(target?: string, names?: string[]) {
    const project = await this.resolveProject();
    const taskId = target
      ? await this.resolveTarget(project, target)
      : await this.inferTaskFromCwd(project);
    const snapshot = taskId ? await this.task(taskId, project) : undefined;
    const cwd = snapshot?.evidence.worktree?.path ?? project.root;
    const runner = new TestRunner(this.db, this.paths.logsDir);
    await this.emit({
      projectId: project.config.project.id,
      taskId,
      type: "test.started",
      summary: `Running tests in ${cwd}`,
    });
    const runs = await runner.run(project, taskId, cwd, names);
    await this.emit({
      projectId: project.config.project.id,
      taskId,
      type: "test.completed",
      summary: runs.every((run) => run.status === "passed")
        ? "All configured tests passed"
        : "One or more tests failed",
    });
    return {
      project,
      snapshot,
      runs,
      joke: maybeJoke(runs.every((run) => run.status === "passed") ? "testsPass" : "testsFail"),
    };
  }

  async next() {
    const project = await this.resolveProject();
    await this.sync(Promise.resolve(project));
    const snapshots = await this.snapshots(project);
    const ranked = snapshots
      .map((snapshot) => snapshot.recommendation)
      .sort((a, b) => a.priority - b.priority);
    return { project, snapshots, recommendation: ranked[0] ?? idleRecommendation() };
  }

  async snapshots(project?: LoadedProject) {
    const loaded = project ?? (await this.resolveProject());
    const items = this.db.listWorkItems(loaded.config.project.id);
    const snapshots: TaskSnapshot[] = [];
    for (const item of items) {
      snapshots.push(await this.task(item.id, loaded));
    }
    return snapshots;
  }

  async sessions(project?: LoadedProject) {
    const loaded = project ?? (await this.resolveProject());
    return this.db.listAgentRuns(loaded.config.project.id);
  }

  async attach(target?: string) {
    const project = await this.resolveProject();
    const runs = this.db
      .listAgentRuns(project.config.project.id)
      .filter((run) => run.status === "running");
    const selected = target
      ? runs.find((run) => run.workItemId === target || run.id === target)
      : runs.length === 1
        ? runs[0]
        : undefined;
    if (!selected) {
      throw new DexError("No unique active session to attach.", {
        code: "SESSION_AMBIGUOUS",
        hint: "Pass a task id: `dex attach MCP-482`.",
      });
    }
    const runtime = new AgentRuntimeRegistry(this.db, await this.gitHost(project)).runtime(
      selected.runtime,
    );
    await runtime.attach(selected.id);
    return selected;
  }

  async send(target: string, message: string) {
    const project = await this.resolveProject();
    const runs = this.db.listAgentRuns(project.config.project.id);
    const selected = runs.find(
      (run) => (run.workItemId === target || run.id === target) && run.status === "running",
    );
    if (!selected) {
      throw new DexError(`No running session found for ${target}.`, {
        code: "SESSION_UNKNOWN",
        hint: 'Start the task first, then `dex send <task> "follow up"`.',
      });
    }
    if (selected.runtime !== "acp") {
      sendUnsupported(selected.runtime);
    }
    const runtime = new AgentRuntimeRegistry(this.db, await this.gitHost(project)).runtime(
      selected.runtime,
    );
    await runtime.send(selected.id, message);
    const updated = this.db.getAgentRun(selected.id) ?? selected;
    await this.emit({
      projectId: project.config.project.id,
      taskId: selected.workItemId,
      sessionId: selected.id,
      type: "agent.started",
      summary: `Sent follow-up to ${selected.agent} on ${selected.workItemId}`,
    });
    return updated;
  }

  async stop(target: string) {
    const project = await this.resolveProject();
    const runs = this.db.listAgentRuns(project.config.project.id);
    const selected = runs.find((run) => run.workItemId === target || run.id === target);
    if (!selected) {
      throw new DexError(`No session found for ${target}.`, { code: "SESSION_UNKNOWN" });
    }
    const runtime = new AgentRuntimeRegistry(this.db, await this.gitHost(project)).runtime(
      selected.runtime,
    );
    await runtime.stop(selected.id);
    await this.emit({
      projectId: project.config.project.id,
      taskId: selected.workItemId,
      sessionId: selected.id,
      type: "agent.failed",
      summary: `Stopped ${selected.agent} on ${selected.workItemId}`,
    });
    return this.db.getAgentRun(selected.id) ?? selected;
  }

  async pendingAcpPermission(target?: string) {
    const runs = await this.refreshAcpActivity(target);
    for (const session of runs) {
      const permission = asAcpPermission(session.metadata?.pendingPermission);
      if (permission) return { session, permission };
    }
    return undefined;
  }

  async refreshAcpActivity(target?: string) {
    const runs = await this.runningAcpSessions(target);
    const next: AgentSession[] = [];
    for (const session of runs) {
      try {
        const status = (await callAcpHost(acpSocket(session), "status", {}, 1_000)) as {
          lastActivity?: string;
          activities?: string[];
          updates?: number;
          permissions?: number;
          pendingPermission?: AcpPermissionPrompt;
        };
        session.metadata = {
          ...session.metadata,
          lastActivity: status.lastActivity,
          activities: status.activities,
          updates: status.updates,
          permissions: status.permissions,
          pendingPermission: status.pendingPermission,
        };
        this.db.updateAgentRun(session);
        next.push(this.db.getAgentRun(session.id) ?? session);
      } catch {
        // host not ready
      }
    }
    return next;
  }

  async resolveAcpPermission(target: string, decision: "allow" | "deny" | { optionId: string }) {
    const runs = await this.runningAcpSessions(target);
    const session = runs[0];
    if (!session) {
      throw new DexError(`No running ACP session found for ${target}.`, {
        code: "SESSION_UNKNOWN",
        hint: "Start the task with `--runtime acp` first.",
      });
    }
    const params =
      decision === "allow" || decision === "deny"
        ? { outcome: decision }
        : { optionId: decision.optionId };
    await callAcpHost(acpSocket(session), "permission", params, 4_000);
    return this.db.getAgentRun(session.id) ?? session;
  }

  private async runningAcpSessions(target?: string) {
    const project = await this.resolveProject();
    return this.db
      .listAgentRuns(project.config.project.id)
      .filter(
        (run) =>
          run.runtime === "acp" &&
          run.status === "running" &&
          (!target || run.workItemId === target || run.id === target),
      );
  }

  private agentAllow(options: { yes?: boolean; autoAllow?: boolean } = {}) {
    const yes = Boolean(options.yes || this.yes);
    return { yes, autoAllow: options.autoAllow ?? yes };
  }

  async history(target?: string) {
    const project = await this.resolveProject();
    const taskId = target
      ? await this.resolveTarget(project, target).catch(() => target)
      : undefined;
    return this.db.listEvents(project.config.project.id, taskId);
  }

  async prs() {
    const project = await this.resolveProject();
    await this.sync(Promise.resolve(project));
    return { project, prs: this.db.listPullRequests(project.config.project.id) };
  }

  async pr(number: number) {
    const project = await this.resolveProject();
    const host = await this.gitHost(project);
    const pr = await host.getPullRequest(number);
    this.db.upsertPullRequest(project.config.project.id, pr.linkedWorkItemIds[0], pr);
    const stack = buildChangeStack(pr.files ?? [], pr.number);
    if (stack.cohorts.length)
      this.db.upsertChangeStack(project.config.project.id, pr.number, stack);
    return { project, pr, stack };
  }

  async diff(target?: string) {
    const project = await this.resolveProject();
    let snapshot: TaskSnapshot | undefined;
    if (target) {
      snapshot = await this.task(await this.resolveTarget(project, target), project);
    } else {
      const inferred =
        (await this.next()).recommendation.taskId ?? (await this.inferTaskFromCwd(project));
      if (inferred) snapshot = await this.task(inferred, project);
    }
    if (!snapshot?.evidence.pr) {
      throw new DexError("No pull request to diff.", {
        code: "DIFF_NO_PR",
        hint: "Pass a task id or PR number.",
      });
    }
    const host = await this.gitHost(project);
    const raw = await host.diffPullRequest(snapshot.evidence.pr.number);
    return {
      project,
      pr: snapshot.evidence.pr,
      raw,
      stack: snapshot.evidence.changeStack,
    };
  }

  async prepare(taskId: string) {
    const snapshot = await this.task(taskId);
    return snapshot.evidence.readiness!;
  }

  async enrich(
    taskId: string,
    options: { apply?: boolean; yes?: boolean; runtime?: RuntimeKind } = {},
  ) {
    const project = await this.resolveProject();
    const snapshot = await this.task(taskId, project);
    const item = snapshot.evidence.workItem;
    const localDraft = proposeEnrichment(item);
    const cwd = snapshot.evidence.worktree?.path ?? project.root;
    const prompt = await buildBrief({
      project,
      item,
      worktree: snapshot.evidence.worktree ?? {
        id: "project-root",
        projectId: project.config.project.id,
        workItemId: item.id,
        path: project.root,
        branch: project.config.git.base_branch,
        baseBranch: project.config.git.base_branch,
        status: "active",
        createdAt: now(),
      },
      role: "ticket",
      extra: "Return a structured enrichment proposal. Do not mutate Jira.",
    });
    const runtime = resolveRuntime(project, "ticket", options.runtime);
    const agents = new AgentRuntimeRegistry(this.db, await this.gitHost(project));
    const session = await agents.runtime(runtime).start({
      projectId: project.config.project.id,
      workItemId: item.id,
      role: "ticket",
      agent: project.config.agents.ticket.agent,
      runtime,
      worktreePath: cwd,
      branch: snapshot.evidence.worktree?.branch ?? "main",
      prompt,
      command: project.config.agents.ticket.command,
      ...this.agentAllow(options),
    });
    await this.emit({
      projectId: project.config.project.id,
      taskId: item.id,
      sessionId: session.id,
      type: "task.enriched",
      summary: `${item.id} enrichment proposed`,
      metadata: { apply: Boolean(options.apply) },
    });

    if (options.apply && session.status !== "completed") {
      throw new DexError("Ticket agent is still running; Dex will not apply a local draft.", {
        code: "ENRICH_AGENT_PENDING",
        hint: `Wait for the ticket agent to finish, then re-run \`dex prepare ${item.id} --enrich --apply\`.`,
      });
    }

    const proposal =
      session.status === "completed"
        ? ((await loadAgentProposal(cwd, item)) ?? localDraft)
        : localDraft;

    if (options.apply) {
      await this.permit(project, "jira_edit", options.yes);
      await (await this.work(project)).update(item.id, proposalToPatch(proposal));
      const updated = await (await this.work(project)).getWorkItem(item.id);
      this.db.upsertWorkItem(project.config.project.id, updated);
      await this.emit({
        projectId: project.config.project.id,
        taskId: item.id,
        type: "task.enriched",
        summary: `Dex updated ${item.id} from the enrichment proposal`,
      });
    }

    const after = await this.task(item.id, project);
    return {
      project,
      snapshot: after,
      proposal,
      session,
      applied: Boolean(options.apply),
      before: snapshot.evidence.readiness,
      after: after.evidence.readiness,
    };
  }

  async approve(taskId: string) {
    const project = await this.resolveProject();
    const snapshot = await this.task(taskId, project);
    const pr = snapshot.evidence.pr;
    if (!pr?.number || !pr.headSha) {
      throw new DexError(
        `Cannot record approval for ${snapshot.evidence.workItem.id} without a PR head SHA.`,
        {
          code: "APPROVAL_UNBOUND",
          hint: "Open or refresh the pull request so Dex can bind approval to its current head, then re-run `dex approve`.",
        },
      );
    }
    this.db.setState(approvalKey(project.config.project.id, snapshot.evidence.workItem.id), {
      approved: true,
      prNumber: pr.number,
      headSha: pr.headSha,
      at: now(),
    } satisfies LocalApproval);
    await this.emit({
      projectId: project.config.project.id,
      taskId: snapshot.evidence.workItem.id,
      type: "task.transitioned",
      summary: `Human approval recorded for ${snapshot.evidence.workItem.id}`,
    });
    return await this.task(taskId, project);
  }

  async merge(taskId?: string, options: { yes?: boolean } = {}) {
    const project = await this.resolveProject();
    const idToUse = taskId ?? (await this.pickMergeableTask(project));
    const snapshot = await this.task(idToUse, project);
    if (snapshot.state !== "READY_TO_MERGE") {
      throw new DexError(`${snapshot.evidence.workItem.id} is not ready to merge.`, {
        code: "MERGE_NOT_READY",
        hint:
          snapshot.state === "HUMAN_REVIEW"
            ? `Run \`dex approve ${snapshot.evidence.workItem.id}\` first.`
            : "Automated gates are still red, or there is no PR.",
      });
    }
    const pr = snapshot.evidence.pr;
    if (!pr) {
      throw new DexError("No pull request to merge.", { code: "MERGE_NO_PR" });
    }
    if (project.workflow.permissions.merge_pr !== "human") {
      await this.permit(project, "merge_pr", options.yes);
    }
    const host = await this.gitHost(project);
    const merged = await host.mergePullRequest(pr.number);
    this.db.upsertPullRequest(project.config.project.id, snapshot.evidence.workItem.id, merged);
    await this.emit({
      projectId: project.config.project.id,
      taskId: snapshot.evidence.workItem.id,
      prNumber: pr.number,
      type: "pr.merged",
      summary: `Merged PR #${pr.number} for ${snapshot.evidence.workItem.id}`,
    });
    const doneStatus = project.workflow.workflow.transitions.on_merge.jira_status;
    const closeTicket = project.workflow.permissions.close_ticket;
    if (doneStatus && closeTicket !== "disabled") {
      const allowed =
        closeTicket === "human" || closeTicket === "automatic"
          ? true
          : await this.permit(project, "close_ticket", options.yes, true);
      if (allowed) {
        try {
          await (await this.work(project)).transition(snapshot.evidence.workItem.id, doneStatus);
          const updated = await (await this.work(project)).getWorkItem(
            snapshot.evidence.workItem.id,
          );
          this.db.upsertWorkItem(project.config.project.id, updated);
          await this.emit({
            projectId: project.config.project.id,
            taskId: snapshot.evidence.workItem.id,
            type: "task.transitioned",
            summary: `Jira → ${doneStatus}`,
          });
        } catch (error) {
          await this.log.warn("jira close skipped", { error: String(error) });
        }
      }
    }
    return await this.task(idToUse, project);
  }

  async emit(event: Omit<DexEvent, "id" | "timestamp"> & { timestamp?: string }) {
    this.db.insertEvent({
      id: id(),
      timestamp: event.timestamp ?? now(),
      ...event,
    });
  }

  private async permit(
    project: LoadedProject,
    key: keyof LoadedProject["workflow"]["permissions"],
    yes?: boolean,
    optional = false,
  ) {
    const value = project.workflow.permissions[key];
    if (value === "disabled") {
      if (optional) return false;
      throw new DexError(`Permission ${key} is disabled for this project.`, {
        code: "PERMISSION_DISABLED",
      });
    }
    if (value === "human") {
      if (optional) return false;
      throw new DexError(`Permission ${key} requires a human to perform the action.`, {
        code: "PERMISSION_HUMAN",
        hint: "Dex can recommend this, but will not do it automatically.",
      });
    }
    if (value === "ask" && !(yes || this.yes)) {
      if (optional) return false;
      throw new DexError(`Permission ${key} requires confirmation.`, {
        code: "PERMISSION_ASK",
        hint: "Re-run with --yes, or confirm in the TUI.",
      });
    }
    return true;
  }

  private async pickReadyTask(project: LoadedProject) {
    await this.sync(Promise.resolve(project));
    const snapshots = await this.snapshots(project);
    const ready = snapshots.find((snapshot) => snapshot.state === "AGENT_READY");
    if (!ready) {
      throw new DexError("No agent-ready task found.", {
        code: "TASK_NONE_READY",
        hint: "Pass a task id or run `dex tasks`.",
      });
    }
    return ready.evidence.workItem.id;
  }

  private async pickMergeableTask(project: LoadedProject) {
    await this.sync(Promise.resolve(project));
    const snapshots = await this.snapshots(project);
    const ready = snapshots.find((snapshot) => snapshot.state === "READY_TO_MERGE");
    if (!ready) {
      throw new DexError("No task is ready to merge.", {
        code: "MERGE_NONE",
        hint: "Approve a green PR first, or pass a task id.",
      });
    }
    return ready.evidence.workItem.id;
  }

  private async bestFix(project: LoadedProject) {
    const snapshots = await this.snapshots(project);
    const hit =
      snapshots.find((snapshot) => snapshot.state === "FIXING") ??
      snapshots.find((snapshot) => snapshot.recommendation.action === "fix");
    if (!hit) {
      throw new DexError("Nothing obviously needs a fix.", {
        code: "FIX_NONE",
        hint: "Pass a task or PR number.",
      });
    }
    return hit;
  }

  private async bestReview(project: LoadedProject) {
    const snapshots = await this.snapshots(project);
    const hit =
      snapshots.find(
        (snapshot) => snapshot.state === "PR_OPEN" || snapshot.state === "HUMAN_REVIEW",
      ) ?? snapshots.find((snapshot) => snapshot.evidence.pr);
    if (!hit) {
      throw new DexError("No PR is available to review.", {
        code: "REVIEW_NONE",
        hint: "Pass a PR number or task id.",
      });
    }
    return hit;
  }

  private async resolveTarget(project: LoadedProject, target: string) {
    if (/^\d+$/.test(target)) {
      const pr = this.db.getPullRequest(project.config.project.id, Number(target));
      if (pr?.linkedWorkItemIds[0]) return pr.linkedWorkItemIds[0];
      const live = await (await this.gitHost(project)).getPullRequest(Number(target));
      if (live.linkedWorkItemIds[0]) return live.linkedWorkItemIds[0];
    }
    return target;
  }

  private async inferTaskFromCwd(project: LoadedProject) {
    const git = new GitCli(this.cwd);
    const status = await git.status().catch(() => undefined);
    if (!status) return undefined;
    const match = status.branch.match(/[A-Z][A-Z0-9]+-\d+/);
    if (match) return match[0];
    const tree = this.db
      .listWorktrees(project.config.project.id)
      .find((item) => this.cwd.startsWith(item.path) && item.status === "active");
    return tree?.workItemId;
  }
}

export function formatSessions(runs: AgentSession[]) {
  const active = runs.filter((run) => run.status === "running");
  const recent = runs.filter((run) => run.status !== "running").slice(0, 8);
  return { active, recent };
}

function idleRecommendation(): Recommendation {
  return { action: "idle", reason: "Nothing needs you. That never lasts.", priority: 1000 };
}

function envYes() {
  return process.env.DEX_YES === "1" || process.env.CI === "true";
}

function guessName(root: string) {
  return root.split("/").filter(Boolean).pop() ?? "project";
}

function implementationEvidence(pr?: PullRequest) {
  if (!pr) return "";
  return [
    pr.title,
    pr.headRef,
    ...pr.checks.flatMap((check) => [check.name, check.description ?? ""]),
    ...pr.reviews.map((review) => review.body ?? ""),
    ...pr.conversations.flatMap((item) => [item.file ?? "", item.body]),
  ].join("\n");
}

type LocalApproval = {
  approved?: boolean;
  prNumber?: number;
  headSha?: string;
  at?: string;
};

function approvalKey(projectId: string, taskId: string) {
  return `approval:${projectId}:${taskId}`;
}

function approvalMatches(
  record: LocalApproval | undefined,
  pr?: { number: number; headSha?: string },
) {
  if (!record?.approved || !pr) return false;
  return record.prNumber === pr.number && Boolean(record.headSha) && record.headSha === pr.headSha;
}

function slugId(name: string) {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "project"
  );
}

async function detectTestCommands(root: string) {
  const commands: Record<string, string> = {};
  const pkgPath = join(root, "package.json");
  if (!existsSync(pkgPath)) return commands;
  try {
    const pkg = JSON.parse(await Bun.file(pkgPath).text()) as { scripts?: Record<string, string> };
    const scripts = pkg.scripts ?? {};
    if (scripts.lint) commands.lint = "npm run lint";
    if (scripts.typecheck) commands.typecheck = "npm run typecheck";
    if (scripts.test) commands.unit = "npm test";
    if (scripts["test:e2e"]) commands.e2e = "npm run test:e2e";
  } catch {
    return commands;
  }
  return commands;
}
