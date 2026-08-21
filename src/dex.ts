import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { AgentRuntimeRegistry, reconcileAgentSession, resolveRuntime } from "./agents";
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
import { type CredentialStore, createCredentialStore, resolveJiraToken } from "./credentials";
import { type DexDb, id, now, openDb } from "./db";
import { DemoGithubProvider, DemoWorkProvider } from "./demo";
import { DexError } from "./errors";
import { findGitRoot, GitCli } from "./git";
import { extractWorkItemIds, GithubProvider } from "./github";
import { JiraProvider } from "./jira";
import { Logger } from "./log";
import { type DexPaths, resolvePaths } from "./paths";
import { maybeJoke } from "./personality";
import type { GitHostProvider, WorkProvider } from "./providers";
import { assessReadiness } from "./readiness";
import { deriveState, recommend } from "./state";
import { TestRunner } from "./tests";
import type {
  AgentRole,
  AgentSession,
  DexEvent,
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
      jiraSite: input.jiraSite ?? this.global.jira?.site,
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
    const site = project.config.jira.site ?? this.global.jira?.site ?? process.env.DEX_JIRA_SITE;
    const email = this.global.jira?.email ?? process.env.DEX_JIRA_EMAIL;
    if (!site || !email) {
      throw new DexError("Jira is not authenticated.", {
        code: "JIRA_AUTH",
        hint: "Run `dex auth jira` or set DEX_JIRA_SITE / DEX_JIRA_EMAIL / DEX_JIRA_TOKEN.",
      });
    }
    const token = await resolveJiraToken(this.credentials, site, email);
    if (!token) {
      throw new DexError("No Jira API token stored.", {
        code: "JIRA_TOKEN_MISSING",
        hint: "Run `dex auth jira`.",
      });
    }
    return new JiraProvider(project, email, token);
  }

  async authJira(input: { site: string; email: string; token: string }) {
    const site = input.site.replace(/\/$/, "");
    await this.credentials.set("dex.jira", `${site}::${input.email}`, input.token);
    this.global.jira = { site, email: input.email };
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
      await this.refreshPullRequests(loaded);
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

    try {
      await this.refreshPullRequests(loaded);
    } catch {
      // cached
    }
    const pr = this.db
      .listPullRequests(loaded.config.project.id)
      .find(
        (itemPr) => itemPr.linkedWorkItemIds.includes(item.id) || itemPr.headRef.includes(item.id),
      );
    const agent = (await this.liveAgentRuns(loaded.config.project.id, item.id))[0];

    const evidence = {
      workItem: item,
      readiness: assessReadiness(item),
      worktree: this.db.activeWorktree(loaded.config.project.id, item.id),
      agent,
      tests: this.db.listTestRuns(loaded.config.project.id, item.id),
      pr,
      findings: this.db.listFindings(loaded.config.project.id, item.id),
      humanApproved:
        pr?.reviewDecision === "APPROVED" ||
        pr?.reviews.some((review) => review.state === "APPROVED") === true,
      humanReviewRequired: loaded.workflow.workflow.human_review_required,
    };
    const state = deriveState(evidence);
    return { evidence, state, recommendation: recommend(evidence, state) };
  }

  async start(taskId: string | undefined, options: { runtime?: RuntimeKind; yes?: boolean } = {}) {
    const project = await this.resolveProject();
    const idToUse = taskId ?? (await this.pickReadyTask(project));
    const snapshot = await this.task(idToUse, project);
    const item = snapshot.evidence.workItem;
    const active = (await this.liveAgentRuns(project.config.project.id, item.id)).find(
      (run) => run.status === "running",
    );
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
      baseBranch: worktree.baseBranch,
      prompt,
      command: project.config.agents.implementation.command,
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

  async fix(target: string | undefined, options: { runtime?: RuntimeKind; yes?: boolean } = {}) {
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
      baseBranch: worktree.baseBranch,
      prompt,
      command: project.config.agents.fix.command,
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
    return {
      project,
      snapshot: await this.task(item.id, project),
      session,
      joke: maybeJoke("fix"),
    };
  }

  async review(target: string | undefined, options: { runtime?: RuntimeKind } = {}) {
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
      baseBranch: worktree.baseBranch,
      prompt,
      command: project.config.agents.review.command,
    });
    await this.emit({
      projectId: project.config.project.id,
      taskId: item.id,
      sessionId: session.id,
      type: "pr.reviewed",
      summary: `Review started for ${item.id}`,
    });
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
    return await this.liveAgentRuns(loaded.config.project.id);
  }

  async attach(target?: string) {
    const project = await this.resolveProject();
    const runs = (await this.liveAgentRuns(project.config.project.id)).filter(
      (run) => run.status === "running",
    );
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
    return selected;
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
    return { project, pr };
  }

  async prepare(taskId: string) {
    const snapshot = await this.task(taskId);
    return snapshot.evidence.readiness!;
  }

  async emit(event: Omit<DexEvent, "id" | "timestamp"> & { timestamp?: string }) {
    this.db.insertEvent({
      id: id(),
      timestamp: event.timestamp ?? now(),
      ...event,
    });
  }

  private async refreshPullRequests(loaded: LoadedProject) {
    const host = await this.gitHost(loaded);
    const projectId = loaded.config.project.id;
    const live = await host.listPullRequests();
    const seen = new Set<number>();
    for (const pr of live) {
      seen.add(pr.number);
      this.db.upsertPullRequest(
        projectId,
        pr.linkedWorkItemIds[0] ?? extractWorkItemIds(pr.headRef)[0],
        pr,
      );
    }
    for (const cached of this.db.listPullRequests(projectId)) {
      if (seen.has(cached.number) || cached.state !== "open") continue;
      try {
        const fresh = await host.getPullRequest(cached.number);
        this.db.upsertPullRequest(
          projectId,
          fresh.linkedWorkItemIds[0] ?? extractWorkItemIds(fresh.headRef)[0],
          fresh,
        );
      } catch {
        // keep the cached row
      }
    }
  }

  private async liveAgentRuns(projectId: string, workItemId?: string) {
    const runs = this.db.listAgentRuns(projectId, workItemId);
    const next: AgentSession[] = [];
    for (const run of runs) {
      const updated = await reconcileAgentSession(this.db, run);
      if (run.status === "running" && updated.status === "completed") {
        await this.emit({
          projectId: updated.projectId,
          taskId: updated.workItemId,
          sessionId: updated.id,
          type: "agent.completed",
          summary: `${updated.agent} finished ${updated.role}`,
        });
      }
      next.push(updated);
    }
    return next;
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
