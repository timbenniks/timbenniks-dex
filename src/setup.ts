import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { slugId } from "./codebase.ts";
import {
  type CodebaseEntry,
  defaultProjectYaml,
  loadProject,
  loadProjectsFile,
  loadWorkspace,
  playbookFor,
  saveGlobalConfig,
  saveWorkspace,
  specTemplates,
  writeYaml,
} from "./config.ts";
import { seedDemo } from "./demo.ts";
import type { Dex } from "./dex.ts";
import { DexError } from "./errors.ts";
import { findGitRoot } from "./git.ts";
import { askSelect, askText } from "./prompt.ts";

export type SetupInput = {
  name?: string;
  workspace?: string;
  join?: boolean;
  codebase?: string;
  codebaseName?: string;
  matchField?: string;
  matchValues?: string[];
  jql?: string;
  discoveryProject?: string;
  deliveryProject?: string;
  confluenceSpace?: string;
  parentPage?: string;
  baseBranch?: string;
  branchPrefix?: string;
  remote?: string;
  demo?: boolean;
};

const REPO_README =
  "# Dex\n\nThis repo is one codebase on a shared Discovery board. Run `dex setup` to edit.\n";

export async function listWorkspaces(dex: Dex) {
  const file = await loadProjectsFile(dex.paths);
  const fromFile = file.projects.map((item) => item.workspace ?? item.id).filter(Boolean);
  const fromDb = dex.db.listProjects().map((item) => item.id);
  return [...new Set([...fromFile, ...fromDb])];
}

/**
 * Write `.dex/` in this repo, the shared workspace playbook under Dex home, and register
 * the codebase. This is the only bootstrap path; `--demo` seeds the sample board.
 */
export async function applySetup(dex: Dex, input: SetupInput) {
  const root = findGitRoot(dex.cwd) ?? resolve(dex.cwd);
  const existing = await loadExisting(root, dex);
  const demo = Boolean(input.demo);

  const workspaceId =
    input.workspace || existing?.config.project.id || slugId(input.name || guessName(root));
  const joining = Boolean(
    input.join || (input.workspace && input.workspace !== existing?.config.project.id),
  );
  const board =
    joining || !existing
      ? ((await loadWorkspace(dex.paths, workspaceId)) ?? existing?.config)
      : existing.config;

  const name = input.name || board?.project.name || guessName(root);
  const codebaseId =
    input.codebase || existing?.config.codebase.id || (demo ? "api" : slugId(guessName(root)));
  const prior =
    existing?.config.codebases.find((item) => item.id === codebaseId) ??
    board?.codebases.find((item) => item.id === codebaseId);

  const thisEntry: CodebaseEntry = {
    id: codebaseId,
    name: input.codebaseName || prior?.name || guessName(root),
    root,
    match: {
      field: input.matchField || prior?.match.field || "labels",
      values: input.matchValues?.length ? input.matchValues : (prior?.match.values ?? [codebaseId]),
    },
    delivery: {
      ...prior?.delivery,
      ...(input.deliveryProject ? { project: input.deliveryProject } : {}),
    },
    confluence: {
      ...prior?.confluence,
      ...(input.confluenceSpace ? { space: input.confluenceSpace } : {}),
      ...(input.parentPage ? { parent_page: input.parentPage } : {}),
    },
  };

  const others = (board?.codebases ?? []).filter((item) => item.id !== codebaseId);
  const useDemoMap = demo && !input.codebase && !others.length;
  const yaml = defaultProjectYaml({
    name,
    id: workspaceId,
    root,
    demo,
    discoveryProject: input.discoveryProject ?? board?.discovery.project,
    jql: input.jql ?? board?.discovery.jql,
    deliveryProject: board?.delivery.project ?? input.deliveryProject,
    confluenceSpace: board?.confluence.space ?? input.confluenceSpace,
    parentPage: board?.confluence.parent_page ?? input.parentPage,
    baseBranch: input.baseBranch ?? existing?.config.git.base_branch ?? board?.git.base_branch,
    branchPrefix: input.branchPrefix ?? existing?.config.git.branch_prefix,
    remote: input.remote ?? existing?.config.git.remote,
    codebaseId,
    codebaseName: thisEntry.name,
    matchField: thisEntry.match.field,
    matchValues: thisEntry.match.values,
    codebases: useDemoMap ? undefined : [...others, thisEntry],
  });
  if (useDemoMap) {
    yaml.codebases = yaml.codebases.map((entry) =>
      entry.id === codebaseId ? { ...entry, root } : entry,
    );
  }

  const dexDir = join(root, ".dex");
  const configPath = join(dexDir, "project.yaml");
  const playbook = playbookFor(yaml, codebaseId);
  await mkdir(join(dexDir, "templates"), { recursive: true });
  await writeYaml(configPath, {
    version: 2,
    workspace: workspaceId,
    project: { name: yaml.project.name, id: yaml.project.id, root: "." },
    codebase: yaml.codebase,
    delivery: { project: playbook.delivery.project },
    confluence: { space: playbook.confluence.space, parent_page: playbook.confluence.parent_page },
    git: yaml.git,
  });
  await writeFile(join(dexDir, "README.md"), REPO_README, "utf8");
  for (const [file, body] of Object.entries(specTemplates)) {
    const target = join(dexDir, "templates", file);
    if (!existsSync(target)) await writeFile(target, body, "utf8");
  }
  await dex.installSkill(root);
  await saveWorkspace(dex.paths, yaml);
  await dex.registerProject({
    name,
    root,
    config: configPath,
    workspace: workspaceId,
    codebase: codebaseId,
  });
  dex.global.last_project_id = workspaceId;
  await saveGlobalConfig(dex.paths, dex.global);
  if (demo) seedDemo(dex.db, workspaceId);
  return loadProject(root, dex.paths);
}

export async function runSetupWizard(dex: Dex) {
  const prompts = await import("@clack/prompts");
  prompts.intro("Dex setup");
  const root = findGitRoot(dex.cwd) ?? resolve(dex.cwd);
  const existing = await loadExisting(root, dex);
  const cfg = existing?.config;
  const workspaces = await listWorkspaces(dex);

  const name = await askText("Board name", cfg?.project.name || guessName(root));
  const mode = workspaces.length
    ? await askSelect("This repo", [
        { value: "new", label: "Start a new Discovery board" },
        { value: "join", label: "Join an existing board (same tickets, this git repo)" },
      ])
    : "new";
  const workspace =
    mode === "join"
      ? await askSelect(
          "Board to join",
          workspaces.map((id) => ({ value: id, label: id })),
        )
      : cfg?.project.id || slugId(name);

  const discoveryProject = await askText("Discovery project key", cfg?.discovery.project || "PD");
  const jql = await askText(
    "Discovery JQL",
    cfg?.discovery.jql || `project = ${discoveryProject} AND issuetype = Idea ORDER BY Rank ASC`,
  );
  const codebase = await askText("This codebase id", cfg?.codebase.id || slugId(guessName(root)));
  const codebaseName = await askText("This codebase name", guessName(root));
  const here = cfg?.codebases.find((item) => item.id === codebase);
  const deliveryProject = await askText(
    "Jira project for epics and subtasks in THIS repo",
    here?.delivery?.project || cfg?.delivery.project || "",
  );
  const confluenceSpace = await askText(
    "Confluence space for PRDs and TRDs in THIS repo",
    here?.confluence?.space || cfg?.confluence.space || "",
  );
  const parentPage = await askText(
    "Confluence parent page in that space",
    here?.confluence?.parent_page || cfg?.confluence.parent_page || "Product specs",
  );
  const matchField = await askSelect("Jira field that marks tickets for a repo", [
    { value: "labels", label: "labels" },
    { value: "components", label: "components" },
    { value: "custom", label: "Custom field name" },
  ]);
  const fieldName =
    matchField === "custom" ? await askText("Custom field name", "Codebase") : matchField;
  const matchValues = await askText(
    "Values on that field for THIS repo (comma-separated)",
    here?.match.values.join(", ") || codebase,
  );
  const baseBranch = await askText("Git base branch", cfg?.git.base_branch || "main");
  const branchPrefix = await askText("Branch prefix", cfg?.git.branch_prefix || "feat");
  const remote = await askText("Git remote", cfg?.git.remote || "origin");

  prompts.outro("Writing .dex/ and the shared workspace playbook");
  return applySetup(dex, {
    name,
    workspace,
    join: mode === "join",
    codebase,
    codebaseName,
    matchField: fieldName,
    matchValues: matchValues
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean),
    jql,
    discoveryProject,
    deliveryProject,
    confluenceSpace,
    parentPage,
    baseBranch,
    branchPrefix,
    remote,
  });
}

async function loadExisting(root: string, dex: Dex) {
  if (!existsSync(join(root, ".dex", "project.yaml"))) return undefined;
  try {
    return await loadProject(root, dex.paths);
  } catch (error) {
    if (error instanceof DexError && error.code === "CONFIG_INVALID") throw error;
    return undefined;
  }
}

export function guessName(root: string) {
  return basename(root) || "project";
}
