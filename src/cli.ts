#!/usr/bin/env bun
import { defineCommand, runMain } from "citty";
import { Dex, formatSessions } from "./dex";
import { doctor } from "./doctor";
import { DexError } from "./errors";
import {
  printAcceptance,
  printDashboard,
  printDoctor,
  printEnrichment,
  printError,
  printHistory,
  printHome,
  printNext,
  printPr,
  printPrDiff,
  printReadiness,
  printSessions,
  printStatus,
  printTasks,
  printTests,
} from "./render";
import { VERSION } from "./version";

type SharedFlags = {
  yes?: boolean;
  json?: boolean;
};

async function withDex<T>(flags: SharedFlags, fn: (dex: Dex) => Promise<T>) {
  const dex = await Dex.open({ yes: flags.yes });
  try {
    return await fn(dex);
  } finally {
    dex.close();
  }
}

function jsonOut(value: unknown) {
  console.log(JSON.stringify(value, null, 2));
}

const yesArg = {
  type: "boolean" as const,
  description: "Confirm ask-level permissions",
  default: false,
};
const jsonArg = { type: "boolean" as const, description: "JSON output", default: false };
const runtimeArg = {
  type: "string" as const,
  description: "Agent runtime: terminal | stub | acp",
};

const init = defineCommand({
  meta: { name: "init", description: "Initialize Dex in a repository" },
  args: {
    name: { type: "string", description: "Project name" },
    demo: {
      type: "boolean",
      description: "Use the built-in demo Jira/GitHub fixtures",
      default: false,
    },
    yes: yesArg,
    "jira-site": { type: "string", description: "Jira site URL" },
    jql: { type: "string", description: "Jira JQL queue" },
    github: { type: "string", description: "GitHub owner/repo" },
  },
  async run({ args }) {
    await withDex({ yes: args.yes }, async (dex) => {
      let name = args.name;
      let demo = args.demo;
      let jiraSite = args["jira-site"];
      const jql = args.jql;
      const githubRepo = args.github;
      if (process.stdin.isTTY && process.stdout.isTTY && !args.yes && !name) {
        const prompts = await import("@clack/prompts");
        prompts.intro("Dex project setup");
        const nextName = await prompts.text({
          message: "Project name",
          placeholder: "MCP Profile Hub",
        });
        if (prompts.isCancel(nextName)) {
          prompts.cancel("Setup cancelled.");
          process.exit(0);
        }
        name = String(nextName);
        const useDemo = await prompts.confirm({
          message: "Use demo Jira/GitHub fixtures?",
          initialValue: true,
        });
        if (prompts.isCancel(useDemo)) process.exit(0);
        demo = Boolean(useDemo);
        if (!demo) {
          const site = await prompts.text({
            message: "Jira site",
            placeholder: "https://contentstack.atlassian.net",
            initialValue: "https://contentstack.atlassian.net",
          });
          if (!prompts.isCancel(site) && site) jiraSite = String(site);
        }
        prompts.outro("Writing .dex/");
      }
      const project = await dex.init({
        name,
        demo,
        jiraSite,
        jql,
        githubRepo,
      });
      console.log(`Dex is ready for ${project.config.project.name}.`);
      console.log("Configuration files:");
      console.log("  .dex/project.yaml");
      console.log("  .dex/workflow.yaml");
      console.log("  .dex/agents/*");
      if (demo) console.log("Demo fixtures loaded. Because apparently YAML needed a manager.");
    });
  },
});

const doctorCmd = defineCommand({
  meta: { name: "doctor", description: "Check local tooling and integrations" },
  args: { json: jsonArg },
  async run({ args }) {
    await withDex({}, async (dex) => {
      const checks = await doctor(dex);
      if (args.json) jsonOut(checks);
      else printDoctor(checks);
    });
  },
});

const projects = defineCommand({
  meta: { name: "projects", description: "List registered Dex projects" },
  args: { json: jsonArg },
  async run({ args }) {
    await withDex({}, async (dex) => {
      const list = dex.db.listProjects();
      if (args.json) jsonOut(list);
      else {
        if (!list.length) console.log("No projects yet. Run dex init.");
        for (const project of list)
          console.log(`${project.id}  ${project.name}  ${project.rootPath}`);
      }
    });
  },
});

const project = defineCommand({
  meta: { name: "project", description: "Show or select the current project" },
  args: {
    id: { type: "positional", description: "Project id", required: false },
    json: jsonArg,
  },
  async run({ args }) {
    await withDex({}, async (dex) => {
      const loaded = await dex.resolveProject(args.id);
      if (args.json) jsonOut(loaded.config);
      else {
        console.log(loaded.config.project.name);
        console.log(loaded.root);
        console.log(
          `work: ${loaded.config.work.provider}   github: ${loaded.config.github.provider}`,
        );
      }
    });
  },
});

const tasks = defineCommand({
  meta: { name: "tasks", description: "Show the work queue" },
  args: { json: jsonArg },
  async run({ args }) {
    await withDex({}, async (dex) => {
      const { project, items, cached } = await dex.tasks();
      const snapshots = await dex.snapshots(project);
      if (args.json) jsonOut({ items, snapshots, cached });
      else printTasks(project.config.project.name, items, snapshots, cached);
    });
  },
});

const prepare = defineCommand({
  meta: { name: "prepare", description: "Assess whether a ticket is agent-ready" },
  args: {
    task: { type: "positional", description: "Task id", required: false },
    enrich: {
      type: "boolean",
      description: "Run the ticket agent and propose a Jira update",
      default: false,
    },
    apply: {
      type: "boolean",
      description: "Apply the enrichment proposal (Dex mutates Jira/demo, not the agent)",
      default: false,
    },
    yes: yesArg,
    runtime: runtimeArg,
    json: jsonArg,
  },
  async run({ args }) {
    await withDex({ yes: args.yes }, async (dex) => {
      const taskId = args.task ?? (await dex.next()).recommendation.taskId;
      if (!taskId) throw new DexError("Pass a task id.", { hint: "dex prepare MCP-482" });
      if (args.enrich) {
        const result = await dex.enrich(taskId, {
          apply: args.apply,
          yes: args.yes,
          runtime: parseRuntime(args.runtime),
        });
        if (args.json) jsonOut(result.proposal);
        else {
          printEnrichment(
            result.proposal,
            result.before?.score,
            result.after?.score,
            result.applied,
          );
          if (!result.applied) console.log("\nA Apply with --apply   otherwise Dex only proposed.");
        }
        return;
      }
      const assessment = await dex.prepare(taskId);
      if (args.json) jsonOut(assessment);
      else printReadiness(taskId, assessment);
    });
  },
});

const start = defineCommand({
  meta: { name: "start", description: "Start a task: worktree, branch, agent" },
  args: {
    task: { type: "positional", description: "Task id", required: false },
    runtime: runtimeArg,
    terminal: { type: "boolean", description: "Force native terminal runtime", default: false },
    yes: yesArg,
    json: jsonArg,
  },
  async run({ args }) {
    await withDex({ yes: args.yes }, async (dex) => {
      const runtime = args.terminal ? "terminal" : parseRuntime(args.runtime);
      const result = await dex.start(args.task, { runtime, yes: args.yes });
      if (args.json) jsonOut(result);
      else {
        console.log(`${result.item.id} · ${result.item.title}`);
        console.log(`worktree  ${result.worktree.path}`);
        console.log(`branch    ${result.worktree.branch}`);
        console.log(
          `agent     ${result.session.agent} (${result.session.runtime}) ${result.session.status}`,
        );
        if (result.joke) console.log(`\n${result.joke}`);
      }
    });
  },
});

const status = defineCommand({
  meta: { name: "status", description: "Show derived status for a task or the current context" },
  args: {
    task: { type: "positional", description: "Task id", required: false },
    json: jsonArg,
  },
  async run({ args }) {
    await withDex({}, async (dex) => {
      if (!args.task) {
        const next = await dex.next();
        if (args.json) jsonOut(next);
        else
          printHome({
            projectName: next.project.config.project.name,
            snapshots: next.snapshots,
            recommendation: next.recommendation,
          });
        return;
      }
      const snapshot = await dex.task(args.task);
      if (args.json) jsonOut(snapshot);
      else printStatus(snapshot);
    });
  },
});

const next = defineCommand({
  meta: { name: "next", description: "Recommend the highest-value next action" },
  args: { json: jsonArg },
  async run({ args }) {
    await withDex({}, async (dex) => {
      const result = await dex.next();
      if (args.json) jsonOut(result.recommendation);
      else printNext(result.recommendation);
    });
  },
});

const prs = defineCommand({
  meta: { name: "prs", description: "List pull requests" },
  args: { json: jsonArg },
  async run({ args }) {
    await withDex({}, async (dex) => {
      const result = await dex.prs();
      if (args.json) jsonOut(result.prs);
      else {
        if (!result.prs.length) console.log("No pull requests.");
        for (const pr of result.prs) {
          const unresolved = pr.conversations.filter((item) => !item.resolved).length;
          const checks = `${pr.checks.filter((check) => check.status === "passed").length}/${pr.checks.length}`;
          console.log(`#${pr.number}  ${pr.title}  CI ${checks}  ${unresolved} unresolved`);
        }
      }
    });
  },
});

const pr = defineCommand({
  meta: { name: "pr", description: "Show a pull request" },
  args: {
    number: { type: "positional", description: "PR number", required: false },
    json: jsonArg,
  },
  async run({ args }) {
    await withDex({}, async (dex) => {
      if (!args.number) {
        const result = await dex.prs();
        if (args.json) jsonOut(result.prs);
        else {
          if (!result.prs.length) console.log("No pull requests.");
          for (const item of result.prs) console.log(`#${item.number}  ${item.title}`);
        }
        return;
      }
      const result = await dex.pr(Number(args.number));
      if (args.json) jsonOut(result);
      else printPr(result.pr, result.stack);
    });
  },
});

const diff = defineCommand({
  meta: { name: "diff", description: "Show a pull request diff with line numbers" },
  args: {
    target: { type: "positional", description: "Task id or PR number", required: false },
    json: jsonArg,
  },
  async run({ args }) {
    await withDex({}, async (dex) => {
      const result = await dex.diff(args.target);
      if (args.json) jsonOut({ pr: result.pr, diff: result.raw, stack: result.stack });
      else printPrDiff(result.pr, result.raw, result.stack);
    });
  },
});

const review = defineCommand({
  meta: { name: "review", description: "Run the review agent against a task or PR" },
  args: {
    target: { type: "positional", description: "Task id or PR number", required: false },
    runtime: runtimeArg,
    json: jsonArg,
  },
  async run({ args }) {
    await withDex({}, async (dex) => {
      const result = await dex.review(args.target, { runtime: parseRuntime(args.runtime) });
      if (args.json) jsonOut(result);
      else {
        console.log(`Review ${result.session.status} for ${result.snapshot.evidence.workItem.id}`);
        if (result.snapshot.evidence.acceptance?.length) {
          printAcceptance(result.snapshot.evidence.acceptance);
          console.log();
        }
        for (const finding of result.snapshot.evidence.findings) {
          console.log(`- [${finding.severity}] ${finding.title}`);
        }
      }
    });
  },
});

const fix = defineCommand({
  meta: { name: "fix", description: "Fix failing tests, CI, or review comments" },
  args: {
    target: { type: "positional", description: "Task id or PR number", required: false },
    runtime: runtimeArg,
    yes: yesArg,
    json: jsonArg,
  },
  async run({ args }) {
    await withDex({ yes: args.yes }, async (dex) => {
      const result = await dex.fix(args.target, {
        runtime: parseRuntime(args.runtime),
        yes: args.yes,
      });
      if (args.json) jsonOut(result);
      else {
        console.log(`Fix ${result.session.status} for ${result.snapshot.evidence.workItem.id}`);
        if (result.joke) console.log(result.joke);
      }
    });
  },
});

const test = defineCommand({
  meta: { name: "test", description: "Run configured project test commands" },
  args: {
    target: { type: "positional", description: "Task id", required: false },
    json: jsonArg,
  },
  async run({ args }) {
    await withDex({}, async (dex) => {
      const result = await dex.test(args.target);
      if (args.json) jsonOut(result.runs);
      else {
        printTests(result.runs);
        if (result.joke) console.log(`\n${result.joke}`);
      }
    });
  },
});

const sessions = defineCommand({
  meta: { name: "sessions", description: "List agent sessions" },
  args: { json: jsonArg },
  async run({ args }) {
    await withDex({}, async (dex) => {
      const runs = await dex.sessions();
      if (args.json) jsonOut(runs);
      else {
        const grouped = formatSessions(runs);
        printSessions(grouped.active, grouped.recent);
      }
    });
  },
});

const attach = defineCommand({
  meta: { name: "attach", description: "Attach to an active agent session" },
  args: {
    target: { type: "positional", description: "Task id", required: false },
  },
  async run({ args }) {
    await withDex({}, async (dex) => {
      const session = await dex.attach(args.target);
      console.log(`Attached to ${session.workItemId} (${session.agent}).`);
    });
  },
});

const send = defineCommand({
  meta: { name: "send", description: "Send a follow-up prompt to a running ACP session" },
  args: {
    target: { type: "positional", description: "Task id", required: true },
    message: { type: "positional", description: "Follow-up text", required: true },
    json: jsonArg,
  },
  async run({ args }) {
    await withDex({}, async (dex) => {
      const session = await dex.send(args.target, args.message);
      if (args.json) jsonOut(session);
      else {
        console.log(`Sent to ${session.workItemId} (${session.agent}).`);
        if (typeof session.metadata?.lastActivity === "string") {
          console.log(session.metadata.lastActivity);
        }
      }
    });
  },
});

const permit = defineCommand({
  meta: { name: "permit", description: "Allow or deny a pending ACP tool permission" },
  args: {
    target: { type: "positional", description: "Task id", required: true },
    allow: { type: "boolean", description: "Allow the pending tool", default: false },
    deny: { type: "boolean", description: "Deny the pending tool", default: false },
    json: jsonArg,
  },
  async run({ args }) {
    if (args.allow === args.deny) {
      throw new DexError("Pass --allow or --deny.", { code: "PERMIT_AMBIGUOUS" });
    }
    await withDex({}, async (dex) => {
      const session = await dex.resolveAcpPermission(args.target, args.allow ? "allow" : "deny");
      if (args.json) jsonOut(session);
      else console.log(`${args.allow ? "Allowed" : "Denied"} ${session.workItemId}.`);
    });
  },
});

const stop = defineCommand({
  meta: { name: "stop", description: "Stop an agent session" },
  args: {
    target: { type: "positional", description: "Task id", required: true },
  },
  async run({ args }) {
    await withDex({}, async (dex) => {
      const session = await dex.stop(args.target);
      console.log(`Stopped ${session.workItemId}.`);
    });
  },
});

const sync = defineCommand({
  meta: { name: "sync", description: "Refresh Jira, git, and GitHub state" },
  args: { json: jsonArg },
  async run({ args }) {
    await withDex({}, async (dex) => {
      const result = await dex.sync();
      if (args.json) jsonOut({ cached: result.cached, warning: result.warning });
      else if (result.warning) console.log(`Synced with warnings: ${result.warning}`);
      else console.log("Synced.");
    });
  },
});

const auth = defineCommand({
  meta: { name: "auth", description: "Manage credentials" },
  subCommands: {
    jira: defineCommand({
      meta: { name: "jira", description: "Log in to Jira via Atlassian CLI (acli)" },
      args: {
        site: {
          type: "string",
          description: "Atlassian site (default contentstack.atlassian.net)",
        },
        email: { type: "string", description: "Atlassian account email (token login)" },
        token: { type: "string", description: "API token (or set DEX_JIRA_TOKEN)" },
        web: {
          type: "boolean",
          description: "OAuth in the browser (default when no token is passed)",
          default: false,
        },
      },
      async run({ args }) {
        const token = args.token || process.env.DEX_JIRA_TOKEN;
        const web = args.web || !token;
        if (!web && !args.email) {
          throw new DexError("Pass --email with --token, or use --web.", { code: "JIRA_AUTH" });
        }
        await withDex({}, async (dex) => {
          await dex.authJira({
            site: args.site,
            email: args.email,
            token: web ? undefined : token,
            web,
          });
          console.log("Connected.");
          console.log("Jira is authenticated through acli.");
        });
      },
    }),
  },
  run() {
    console.log("dex auth jira                  # browser OAuth via acli");
    console.log("dex auth jira --email you@x.com --token $DEX_JIRA_TOKEN");
  },
});

const configCmd = defineCommand({
  meta: { name: "config", description: "Show Dex paths and global config" },
  args: { json: jsonArg },
  async run({ args }) {
    await withDex({}, async (dex) => {
      if (args.json) jsonOut({ paths: dex.paths, global: dex.global });
      else {
        console.log(`config   ${dex.paths.configFile}`);
        console.log(`db       ${dex.paths.dbFile}`);
        console.log(`logs     ${dex.paths.logsDir}`);
        console.log(`trees    ${dex.paths.worktreesRoot}`);
      }
    });
  },
});

const approve = defineCommand({
  meta: { name: "approve", description: "Record human approval for a task" },
  args: {
    task: { type: "positional", description: "Task id", required: true },
    json: jsonArg,
  },
  async run({ args }) {
    await withDex({}, async (dex) => {
      const snapshot = await dex.approve(args.task);
      if (args.json) jsonOut(snapshot);
      else {
        console.log(`Human approval acquired.`);
        console.log(`The ancient ritual is complete.`);
        console.log();
        printStatus(snapshot);
      }
    });
  },
});

const merge = defineCommand({
  meta: { name: "merge", description: "Merge a ready PR and close the Jira ticket" },
  args: {
    task: { type: "positional", description: "Task id", required: false },
    yes: yesArg,
    json: jsonArg,
  },
  async run({ args }) {
    await withDex({ yes: args.yes }, async (dex) => {
      const snapshot = await dex.merge(args.task, { yes: args.yes });
      if (args.json) jsonOut(snapshot);
      else {
        console.log(`Merged ${snapshot.evidence.workItem.id}.`);
        console.log();
        printStatus(snapshot);
      }
    });
  },
});

const history = defineCommand({
  meta: { name: "history", description: "Show the activity timeline" },
  args: {
    target: { type: "positional", description: "Task id", required: false },
    json: jsonArg,
  },
  async run({ args }) {
    await withDex({}, async (dex) => {
      const events = await dex.history(args.target);
      if (args.json) jsonOut(events);
      else printHistory(events);
    });
  },
});

const cockpit = defineCommand({
  meta: {
    name: "cockpit",
    description: "Open the TUI or print a text dashboard",
    hidden: true,
  },
  args: { json: jsonArg },
  async run({ args }) {
    await withDex({}, async (dex) => {
      if (!process.stdout.isTTY || process.env.DEX_NO_TUI === "1") {
        try {
          await printDashboard(dex);
        } catch {
          console.log(`Dex v${VERSION}`);
          console.log("Run `dex init --demo` in a git repo to see the workflow.");
          console.log("Run `dex doctor` to inspect the local environment.");
        }
        return;
      }
      if (args.json) {
        const nextResult = await dex.next();
        jsonOut(nextResult);
        return;
      }
      const { launchTui } = await import("./tui");
      await launchTui(dex);
    });
  },
});

const main = defineCommand({
  meta: {
    name: "dex",
    version: VERSION,
    description: "Local-first AI engineering orchestration",
  },
  args: {
    json: jsonArg,
  },
  default: "cockpit",
  subCommands: {
    cockpit,
    init,
    doctor: doctorCmd,
    projects,
    project,
    tasks,
    prepare,
    start,
    status,
    next,
    prs,
    pr,
    diff,
    review,
    fix,
    test,
    sessions,
    attach,
    send,
    permit,
    stop,
    sync,
    auth,
    config: configCmd,
    history,
    approve,
    merge,
  },
});

function parseRuntime(value?: string) {
  if (!value) return undefined;
  if (value === "terminal" || value === "stub" || value === "acp") return value;
  throw new DexError(`Unknown runtime ${value}.`, { hint: "Use terminal, stub, or acp." });
}

runMain(main).catch((error) => {
  printError(error);
  process.exit(1);
});
