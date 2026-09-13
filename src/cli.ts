#!/usr/bin/env node
import { type ArgsDef, type CommandDef, defineCommand, runCommand, showUsage } from "citty";
import { parseCodebases } from "./codebase.ts";
import { playbookFor } from "./config.ts";
import { Dex } from "./dex.ts";
import { doctor } from "./doctor.ts";
import { DexError } from "./errors.ts";
import { helpText } from "./help.ts";
import { runInteractive } from "./interactive.ts";
import { runMcp } from "./mcp.ts";
import { maybeJoke } from "./personality.ts";
import { askConfirm, askText, canPrompt } from "./prompt.ts";
import { runRecord } from "./record.ts";
import {
  describeForgotten,
  printBoard,
  printDoctor,
  printError,
  printIdeas,
  printLook,
  printStatus,
} from "./render.ts";
import { serveBoard } from "./serve.ts";
import { applySetup, runSetupWizard } from "./setup.ts";
import { VERSION } from "./version.ts";
import { asSpecKind, executeLook, fillLookArgs, fillRecordArgs, pickIdeaKey } from "./wizard.ts";

async function withDex<T>(fn: (dex: Dex) => Promise<T>) {
  const dex = await Dex.open();
  try {
    return await fn(dex);
  } finally {
    dex.close();
  }
}

function jsonOut(value: unknown) {
  console.log(JSON.stringify(value, null, 2));
}

const jsonArg = {
  type: "boolean" as const,
  description: "JSON output. Skips prompts. Preferred for agents.",
  default: false,
};
const yesArg = {
  type: "boolean" as const,
  description: "Skip prompts. Same as DEX_YES=1.",
  default: false,
};

const setup = defineCommand({
  meta: {
    name: "setup",
    description: "Configure the Discovery board and this codebase. --demo seeds a sample board.",
  },
  args: {
    yes: yesArg,
    json: jsonArg,
    demo: { type: "boolean", description: "Seed the demo Discovery tree", default: false },
    name: { type: "string", description: "Board name" },
    workspace: { type: "string", description: "Shared board id" },
    join: { type: "boolean", description: "Join an existing board", default: false },
    codebase: { type: "string", description: "This repo's codebase id" },
    jql: { type: "string", description: "Discovery JQL" },
    discovery: { type: "string", description: "Discovery project key" },
    delivery: { type: "string", description: "Delivery project key for this repo" },
    space: { type: "string", description: "Confluence space for this repo" },
    parent: { type: "string", description: "Confluence parent page" },
    base: { type: "string", description: "Git base branch" },
    prefix: { type: "string", description: "Branch prefix" },
    remote: { type: "string", description: "Git remote" },
    field: { type: "string", description: "Jira field that maps tickets to repos" },
    values: { type: "string", description: "Comma-separated field values for this repo" },
  },
  async run({ args }) {
    await withDex(async (dex) => {
      const hasFlags = Boolean(args.name || args.workspace || args.codebase || args.demo);
      const project =
        canPrompt(args) && !hasFlags
          ? await runSetupWizard(dex)
          : await applySetup(dex, {
              name: args.name,
              workspace: args.workspace,
              join: args.join,
              codebase: args.codebase,
              jql: args.jql,
              discoveryProject: args.discovery,
              deliveryProject: args.delivery,
              confluenceSpace: args.space,
              parentPage: args.parent,
              baseBranch: args.base,
              branchPrefix: args.prefix,
              remote: args.remote,
              matchField: args.field,
              matchValues: parseCodebases(args.values),
              demo: args.demo,
            });
      if (args.json) {
        jsonOut({ root: project.root, config: project.config });
        return;
      }
      const playbook = playbookFor(project.config);
      console.log(`Dex is ready for ${project.config.project.name}.`);
      console.log(`  board     ${project.config.project.id}`);
      console.log(`  codebase  ${project.config.codebase.id}  ${project.root}`);
      console.log(
        `  delivery  ${playbook.delivery.project || "-"}   wiki ${playbook.confluence.space || "-"}`,
      );
      console.log(
        `  git       ${project.config.git.base_branch}  ${project.config.git.branch_prefix}/`,
      );
      console.log("  .dex/project.yaml");
      console.log("  .claude/skills/dex-discovery/SKILL.md");
      if (args.demo) console.log("Demo board loaded. Try: dex status PD-12");
    });
  },
});

const doctorCmd = defineCommand({
  meta: { name: "doctor", description: "Check project config" },
  args: { json: jsonArg },
  async run({ args }) {
    await withDex(async (dex) => {
      const checks = await doctor(dex);
      if (args.json) jsonOut(checks);
      else printDoctor(checks);
    });
  },
});

const projects = defineCommand({
  meta: { name: "projects", description: "List registered boards and codebases" },
  args: { json: jsonArg },
  async run({ args }) {
    await withDex(async (dex) => {
      const list = dex.db.listProjects();
      const codebases = dex.listCodebases();
      if (args.json) {
        jsonOut({ projects: list, codebases });
        return;
      }
      if (!list.length) console.log("No boards yet. Run dex setup.");
      for (const project of list)
        console.log(`${project.id}  ${project.name}  ${project.rootPath}`);
      if (codebases.length) {
        console.log();
        for (const row of codebases) console.log(`${row.workspaceId}/${row.id}  ${row.rootPath}`);
      }
    });
  },
});

const project = defineCommand({
  meta: { name: "project", description: "Show the current board and codebase" },
  args: {
    id: { type: "positional", description: "Board or codebase id", required: false },
    json: jsonArg,
  },
  async run({ args }) {
    await withDex(async (dex) => {
      const loaded = await dex.resolveProject(args.id);
      if (args.json) {
        jsonOut({ root: loaded.root, config: loaded.config });
        return;
      }
      console.log(loaded.config.project.name);
      console.log(loaded.root);
      console.log(`board ${loaded.config.project.id}   codebase ${loaded.config.codebase.id}`);
      console.log(
        `discovery ${loaded.config.discovery.project}   jql set: ${Boolean(loaded.config.discovery.jql)}`,
      );
    });
  },
});

const ideas = defineCommand({
  meta: { name: "ideas", description: "Show the local Discovery tree" },
  args: { json: jsonArg },
  async run({ args }) {
    await withDex(async (dex) => {
      const result = await dex.ideas();
      if (args.json) jsonOut(result.views);
      else printIdeas(result.project.config.project.name, result.views, result.lastIngestAt);
    });
  },
});

const idea = defineCommand({
  meta: { name: "idea", description: "One idea plus options. Example: dex idea PD-12 --json" },
  args: {
    key: { type: "positional", description: "Idea key", required: false },
    json: jsonArg,
    yes: yesArg,
  },
  async run({ args }) {
    await withDex(async (dex) => {
      const key = args.key || (canPrompt(args) ? await pickIdeaKey(dex) : undefined);
      if (!key) throw new DexError("Pass an idea key.", { hint: "dex idea PD-12 --json" });
      const status = await dex.idea(key);
      if (args.json) jsonOut(status);
      else printStatus(status);
    });
  },
});

const look = defineCommand({
  meta: {
    name: "look",
    description: "Print a playbook. Example: dex look spec --key PD-12 --kind prd --json",
  },
  args: {
    target: {
      type: "positional",
      description: "ideas | idea | spec | epic | subtask",
      required: false,
    },
    key: { type: "string", description: "Idea or epic key" },
    kind: { type: "string", description: "prd | trd | spec" },
    title: { type: "string", description: "Subtask title" },
    "key-hint": { type: "string", description: "Subtask key, if known, for the branch name" },
    json: jsonArg,
    yes: yesArg,
  },
  async run({ args }) {
    await withDex(async (dex) => {
      const lookArgs = { ...args, keyHint: args["key-hint"] };
      const filled = canPrompt(args) ? await fillLookArgs(lookArgs) : lookArgs;
      const result = await executeLook(dex, filled);
      if (args.json) jsonOut(result.result);
      else printLook(result);
    });
  },
});

const status = defineCommand({
  meta: {
    name: "status",
    description: "Options, not orders. Example: dex status PD-12 --json",
  },
  args: {
    key: { type: "positional", description: "Idea key", required: false },
    json: jsonArg,
    yes: yesArg,
  },
  async run({ args }) {
    await withDex(async (dex) => {
      const key = args.key || (canPrompt(args) ? await pickIdeaKey(dex) : undefined);
      const result = await dex.status(key);
      if (args.json) {
        jsonOut(result);
        return;
      }
      if (!result.focused) {
        printIdeas(result.project.config.project.name, result.views, result.lastIngestAt);
        return;
      }
      if (!key) console.log(`Most mature idea on the board: ${result.focused.idea.key}\n`);
      printStatus(result.focused);
      console.log(`\n${maybeJoke("status")}`);
    });
  },
});

const record = defineCommand({
  meta: {
    name: "record",
    description:
      "Store what you fetched. Example: dex record epic --key MCP-100 --idea PD-12 --title Epic --json",
  },
  args: {
    kind: {
      type: "positional",
      description: "idea | ideas | spec | epic | subtask | dod | claim | release | codebase",
      required: false,
    },
    key: { type: "string" },
    title: { type: "string" },
    idea: { type: "string", description: "Parent idea key" },
    epic: { type: "string", description: "Parent epic key" },
    maturity: { type: "string" },
    status: { type: "string" },
    rank: { type: "string", description: "Board rank (idea)" },
    url: { type: "string" },
    "page-id": { type: "string", description: "Confluence page id (spec)" },
    spec: { type: "string", description: "prd | trd | spec" },
    agent: { type: "string" },
    note: { type: "string", description: "Claim note" },
    text: { type: "string", description: "DoD item" },
    done: { type: "boolean", default: false },
    dod: { type: "string", description: "Comma-separated DoD items" },
    file: { type: "string", description: "JSON file for record ideas" },
    codebase: { type: "string", description: "Codebase id, or comma-separated ids" },
    json: jsonArg,
    yes: yesArg,
  },
  async run({ args }) {
    await withDex(async (dex) => {
      const recordArgs = { ...args, pageId: args["page-id"] };
      const filled = canPrompt(args) ? await fillRecordArgs(recordArgs) : recordArgs;
      const result = await runRecord(dex, filled);
      if (args.json) {
        jsonOut(result);
        return;
      }
      console.log("Recorded.");
      console.log(maybeJoke("record"));
    });
  },
});

const branch = defineCommand({
  meta: {
    name: "branch",
    description: 'Print feat/KEY-slug. Example: dex branch MCP-101 "List profiles API" --json',
  },
  args: {
    key: { type: "positional", required: false },
    title: { type: "positional", required: false },
    json: jsonArg,
    yes: yesArg,
  },
  async run({ args }) {
    await withDex(async (dex) => {
      const key = args.key || (canPrompt(args) ? await askText("Subtask key") : "");
      const title = args.title || (canPrompt(args) ? await askText("Title") : "");
      if (!key || !title) {
        throw new DexError("Pass KEY and TITLE.", {
          hint: 'dex branch MCP-101 "List profiles API" --json',
        });
      }
      const name = await dex.branchName(key, title);
      if (args.json) jsonOut({ branch: name });
      else console.log(name);
    });
  },
});

const forget = defineCommand({
  meta: {
    name: "forget",
    description:
      "Remove a key from the cache. Ideas take their specs, epics, and subtasks. Example: dex forget MCP-101 --yes",
  },
  args: {
    key: { type: "positional", description: "Idea, epic, or subtask key", required: false },
    spec: { type: "string", description: "Only remove this spec on the idea: prd | trd | spec" },
    json: jsonArg,
    yes: yesArg,
  },
  async run({ args }) {
    await withDex(async (dex) => {
      const key = args.key || (canPrompt(args) ? await askText("Key to forget") : "");
      if (!key) throw new DexError("Pass a key.", { hint: "dex forget MCP-101 --yes" });
      const spec = args.spec ? asSpecKind(args.spec) : undefined;
      if (canPrompt(args)) {
        const what = spec
          ? `the ${spec.toUpperCase()} on ${key}`
          : `${key} and everything under it`;
        if (!(await askConfirm(`Forget ${what}?`))) {
          console.log("Kept.");
          return;
        }
      }
      const result = await dex.forget(key, spec);
      if (args.json) jsonOut(result);
      else console.log(describeForgotten(result));
    });
  },
});

const board = defineCommand({
  meta: { name: "board", description: "Print the local Discovery board" },
  args: { json: jsonArg },
  async run({ args }) {
    await withDex(async (dex) => {
      const result = await dex.board();
      if (args.json) jsonOut(result);
      else printBoard(result);
    });
  },
});

const serve = defineCommand({
  meta: { name: "serve", description: "Localhost Discovery board" },
  args: {
    port: { type: "string", description: "Port", default: "8787" },
  },
  async run({ args }) {
    const dex = await Dex.open();
    let started: Awaited<ReturnType<typeof serveBoard>>;
    try {
      started = await serveBoard(dex, Number(args.port) || 8787);
    } catch (error) {
      dex.close();
      throw error;
    }
    console.log(`Dex board  ${started.url}`);
    console.log("Ctrl-C to stop.");
    await new Promise<void>((resolve) => {
      const stop = async () => {
        await started.stop();
        dex.close();
        resolve();
      };
      process.once("SIGINT", stop);
      process.once("SIGTERM", stop);
    });
  },
});

const mcp = defineCommand({
  meta: { name: "mcp", description: "MCP stdio server for local agents" },
  async run() {
    await withDex((dex) => runMcp(dex));
  },
});

const interactive = defineCommand({
  meta: { name: "interactive", description: "Interactive menu", hidden: true },
  async run() {
    await withDex((dex) => runInteractive(dex));
  },
});

const configCmd = defineCommand({
  meta: { name: "config", description: "Show resolved Dex config and paths" },
  args: { json: jsonArg },
  async run({ args }) {
    await withDex(async (dex) => {
      const project = await dex.resolveProject().catch((error) => {
        if (error instanceof DexError) return undefined;
        throw error;
      });
      if (args.json) {
        jsonOut({ paths: dex.paths, root: project?.root, config: project?.config });
        return;
      }
      console.log(`home      ${dex.paths.configDir}`);
      console.log(`db        ${dex.paths.dbFile}`);
      if (!project) {
        console.log("No project resolved from this directory. Run dex setup.");
        return;
      }
      console.log(`board     ${project.config.project.id}`);
      console.log(`codebase  ${project.config.codebase.id}  ${project.root}`);
      for (const entry of project.config.codebases) {
        const values = entry.match.values.join(", ") || "(no field values)";
        const playbook = playbookFor(project.config, entry.id);
        console.log(
          `  ${entry.id}  ${entry.match.field}=${values}  jira ${playbook.delivery.project || "-"}  wiki ${playbook.confluence.space || "-"}`,
        );
      }
    });
  },
});

const helpCmd = defineCommand({
  meta: {
    name: "help",
    description: "Agent-oriented help. Topics: look, record, status, setup, mcp",
  },
  args: {
    topic: {
      type: "positional",
      description: "look | record | status | setup | mcp",
      required: false,
    },
  },
  async run({ args }) {
    console.log(helpText(args.topic));
  },
});

const codebases = defineCommand({
  meta: { name: "codebases", description: "List codebases on the shared board" },
  args: { json: jsonArg },
  async run({ args }) {
    await withDex(async (dex) => {
      const rows = dex.listCodebases();
      if (args.json) jsonOut(rows);
      else if (!rows.length) console.log("No codebases yet. Run dex setup in each repo.");
      else {
        for (const row of rows)
          console.log(`${row.workspaceId}/${row.id}  ${row.name}  ${row.rootPath}`);
      }
    });
  },
});

const subCommands = {
  interactive,
  help: helpCmd,
  setup,
  doctor: doctorCmd,
  codebases,
  projects,
  project,
  ideas,
  idea,
  look,
  status,
  record,
  forget,
  branch,
  board,
  serve,
  mcp,
  config: configCmd,
};

const main = defineCommand({
  meta: {
    name: "dex",
    version: VERSION,
    description:
      "Discovery playbook and local memory. Humans: bare dex is a menu. Agents: prefer MCP (dex mcp). CLI accepts flags + --json. dex help",
  },
  subCommands,
  // Bare `dex` opens the menu. citty would also run a parent `run` after every
  // subcommand, so the menu lives in a hidden subcommand instead.
  default: "interactive",
});

// citty's runMain prints raw errors and exits before any .catch() can format them,
// so drive the command ourselves and own the error output.
const rawArgs = process.argv.slice(2);
try {
  if (rawArgs.includes("--help") || rawArgs.includes("-h")) {
    const sub = subCommands[rawArgs[0] as keyof typeof subCommands] as
      | CommandDef<ArgsDef>
      | undefined;
    await (sub ? showUsage(sub, main) : showUsage(main));
  } else if (rawArgs.length === 1 && (rawArgs[0] === "--version" || rawArgs[0] === "-v")) {
    console.log(VERSION);
  } else {
    await runCommand(main, { rawArgs });
  }
} catch (error) {
  printError(error);
  process.exit(1);
}
