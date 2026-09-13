import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { z } from "zod";
import { slugId } from "./codebase.ts";
import { DexError } from "./errors.ts";
import type { DexPaths } from "./paths.ts";

export const codebaseMatchSchema = z.object({
  field: z.string().default("labels"),
  values: z.array(z.string()).default([]),
});

export const deliverySchema = z.object({
  project: z.string().default(""),
  epic_type: z.string().default("Epic"),
  subtask_type: z.string().default("Sub-task"),
  link_type: z.string().default("Implements"),
});

export const confluenceSchema = z.object({
  space: z.string().default(""),
  parent_page: z.string().default("Product specs"),
});

export const codebaseEntrySchema = z.object({
  id: z.string().min(1),
  name: z.string().default(""),
  root: z.string().optional(),
  match: codebaseMatchSchema.default({ field: "labels", values: [] }),
  delivery: deliverySchema.partial().optional(),
  confluence: confluenceSchema.partial().optional(),
});

export const projectConfigSchema = z.object({
  version: z.literal(2),
  workspace: z.string().optional(),
  project: z.object({
    name: z.string().min(1),
    id: z.string().min(1),
    root: z.string().min(1),
  }),
  codebase: z
    .object({
      id: z.string().default(""),
    })
    .default({ id: "" }),
  codebases: z.array(codebaseEntrySchema).default([]),
  discovery: z
    .object({
      project: z.string().default(""),
      jql: z.string().default(""),
      maturity_field: z.string().default("Roadmap"),
      maturity_order: z.array(z.string()).default(["Later", "Next", "Now"]),
    })
    .default({
      project: "",
      jql: "",
      maturity_field: "Roadmap",
      maturity_order: ["Later", "Next", "Now"],
    }),
  delivery: deliverySchema.default({
    project: "",
    epic_type: "Epic",
    subtask_type: "Sub-task",
    link_type: "Implements",
  }),
  confluence: confluenceSchema.default({ space: "", parent_page: "Product specs" }),
  git: z
    .object({
      remote: z.string().default("origin"),
      base_branch: z.string().default("main"),
      branch_prefix: z.string().default("feat"),
    })
    .default({ remote: "origin", base_branch: "main", branch_prefix: "feat" }),
  serve: z
    .object({
      claim_stale_after_hours: z.number().default(8),
      ingest_stale_after_hours: z.number().default(24),
    })
    .default({ claim_stale_after_hours: 8, ingest_stale_after_hours: 24 }),
});

export const globalConfigSchema = z.object({
  last_project_id: z.string().optional(),
});

export const projectsFileSchema = z.object({
  projects: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        root: z.string(),
        config: z.string(),
        workspace: z.string().optional(),
        codebase: z.string().optional(),
      }),
    )
    .default([]),
});

export type ProjectConfig = z.infer<typeof projectConfigSchema>;
export type GlobalConfig = z.infer<typeof globalConfigSchema>;
export type ProjectsFile = z.infer<typeof projectsFileSchema>;

export type CodebaseEntry = z.infer<typeof codebaseEntrySchema>;

export type LoadedProject = {
  config: ProjectConfig;
  root: string;
  dexDir: string;
};

export async function loadYaml<T>(path: string, schema: z.ZodType<T>): Promise<T> {
  return parseConfig(schema, await readRawYaml(path), path);
}

/** Validate a config object, turning zod issues into a CONFIG_INVALID error the user can act on. */
function parseConfig<T>(schema: z.ZodType<T>, value: unknown, path: string): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  throw new DexError(`Invalid config: ${path}`, {
    code: "CONFIG_INVALID",
    hint: result.error.issues
      .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("; "),
  });
}

export async function writeYaml(path: string, value: unknown) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, stringifyYaml(value, { lineWidth: 88 }), "utf8");
}

export async function loadGlobalConfig(paths: DexPaths): Promise<GlobalConfig> {
  try {
    return await loadYaml(paths.configFile, globalConfigSchema);
  } catch (error) {
    if (error instanceof DexError && error.code === "CONFIG_MISSING") return {};
    throw error;
  }
}

export async function saveGlobalConfig(paths: DexPaths, config: GlobalConfig) {
  await writeYaml(paths.configFile, config);
}

export async function loadProjectsFile(paths: DexPaths): Promise<ProjectsFile> {
  try {
    return await loadYaml(paths.projectsFile, projectsFileSchema);
  } catch (error) {
    if (error instanceof DexError && error.code === "CONFIG_MISSING") return { projects: [] };
    throw error;
  }
}

export async function saveProjectsFile(paths: DexPaths, file: ProjectsFile) {
  await writeYaml(paths.projectsFile, file);
}

export function workspaceFile(paths: DexPaths, id: string) {
  return join(paths.workspacesDir, `${id}.yaml`);
}

export async function loadProject(root: string, paths?: DexPaths): Promise<LoadedProject> {
  const dexDir = join(root, ".dex");
  const raw = coerceRepoYaml(await readRawYaml(join(dexDir, "project.yaml")));
  const workspaceId = String(raw.workspace ?? asRecord(raw.project).id ?? "");
  const workspace = paths && workspaceId ? await readWorkspace(paths, workspaceId) : {};
  const usedWorkspace = Boolean(
    workspace.discovery || workspace.delivery || workspace.confluence || workspace.codebases,
  );
  const rawProject = asRecord(raw.project);
  const workspaceProject = asRecord(workspace.project);
  const merged = {
    version: 2,
    ...workspace,
    ...raw,
    project: {
      ...workspaceProject,
      ...rawProject,
      root: resolve(root, String(rawProject.root ?? workspaceProject.root ?? ".")),
    },
    discovery: { ...asRecord(raw.discovery), ...asRecord(workspace.discovery) },
    delivery: usedWorkspace
      ? asRecord(workspace.delivery)
      : { ...asRecord(workspace.delivery), ...asRecord(raw.delivery) },
    confluence: usedWorkspace
      ? asRecord(workspace.confluence)
      : { ...asRecord(workspace.confluence), ...asRecord(raw.confluence) },
    git: { ...asRecord(workspace.git), ...asRecord(raw.git) },
    serve: { ...asRecord(workspace.serve), ...asRecord(raw.serve) },
    codebases: Array.isArray(raw.codebases) ? raw.codebases : (workspace.codebases ?? []),
    codebase: raw.codebase ?? workspace.codebase ?? { id: "" },
  };
  const parsed = parseConfig(projectConfigSchema, merged, join(dexDir, "project.yaml"));
  return {
    config: applyRepoPlaybook(normalizeConfig(parsed), raw),
    root,
    dexDir,
  };
}

export async function saveWorkspace(paths: DexPaths, config: ProjectConfig) {
  await mkdir(paths.workspacesDir, { recursive: true });
  const id = config.project.id;
  await writeYaml(workspaceFile(paths, id), {
    version: 2,
    project: { name: config.project.name, id, root: "." },
    discovery: config.discovery,
    delivery: config.delivery,
    confluence: config.confluence,
    serve: config.serve,
    codebases: config.codebases,
  });
}

async function readWorkspace(paths: DexPaths, id: string) {
  const file = workspaceFile(paths, id);
  if (!existsSync(file)) return {};
  return coerceRepoYaml(await readRawYaml(file));
}

/**
 * Load a shared board by id: the workspace file under Dex home, or, if that is missing,
 * the project.yaml of a repo already registered on that board.
 */
export async function loadWorkspace(
  paths: DexPaths,
  id: string,
): Promise<ProjectConfig | undefined> {
  const raw = await readWorkspace(paths, id);
  if (Object.keys(raw).length) {
    const project = asRecord(raw.project);
    return normalizeConfig(
      parseConfig(
        projectConfigSchema,
        {
          ...raw,
          version: 2,
          project: {
            name: String(project.name || id),
            id: String(project.id || id),
            root: String(project.root || "."),
          },
        },
        workspaceFile(paths, id),
      ),
    );
  }
  const listed = (await loadProjectsFile(paths)).projects.find(
    (item) => (item.workspace ?? item.id) === id,
  );
  if (listed?.root && existsSync(join(listed.root, ".dex", "project.yaml"))) {
    return (await loadProject(listed.root, paths)).config;
  }
  return undefined;
}

async function readRawYaml(path: string): Promise<Record<string, unknown>> {
  try {
    const parsed = parseYaml(await readFile(path, "utf8")) ?? {};
    if (typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new DexError(`Invalid config: ${path}`, { code: "CONFIG_INVALID" });
    }
    return parsed as Record<string, unknown>;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new DexError(`Missing config file: ${path}`, {
        code: "CONFIG_MISSING",
        hint: "Run `dex setup` in a repository.",
      });
    }
    throw error;
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function coerceRepoYaml(raw: Record<string, unknown>) {
  const next = { ...raw };
  if (typeof next.codebase === "string") next.codebase = { id: next.codebase };
  return next;
}

function applyRepoPlaybook(config: ProjectConfig, raw: Record<string, unknown>): ProjectConfig {
  const delivery = pickStrings(asRecord(raw.delivery), [
    "project",
    "epic_type",
    "subtask_type",
    "link_type",
  ]);
  const confluence = pickStrings(asRecord(raw.confluence), ["space", "parent_page"]);
  if (!Object.keys(delivery).length && !Object.keys(confluence).length) return config;
  const id = config.codebase.id;
  return {
    ...config,
    codebases: config.codebases.map((entry) =>
      entry.id === id
        ? {
            ...entry,
            delivery: { ...entry.delivery, ...delivery },
            confluence: { ...entry.confluence, ...confluence },
          }
        : entry,
    ),
  };
}

function pickStrings(record: Record<string, unknown>, keys: string[]) {
  const next: Record<string, string> = {};
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) next[key] = value;
  }
  return next;
}

export function playbookFor(config: ProjectConfig, codebaseId = config.codebase.id) {
  const entry = config.codebases.find((item) => item.id === codebaseId);
  return {
    codebase: codebaseId,
    delivery: {
      project: entry?.delivery?.project || config.delivery.project,
      epic_type: entry?.delivery?.epic_type || config.delivery.epic_type,
      subtask_type: entry?.delivery?.subtask_type || config.delivery.subtask_type,
      link_type: entry?.delivery?.link_type || config.delivery.link_type,
    },
    confluence: {
      space: entry?.confluence?.space || config.confluence.space,
      parent_page: entry?.confluence?.parent_page || config.confluence.parent_page,
    },
  };
}

export function normalizeConfig(config: ProjectConfig): ProjectConfig {
  const codebaseId = config.codebase.id || config.project.id;
  const codebases = config.codebases.length
    ? config.codebases
    : [{ id: codebaseId, name: config.project.name, match: { field: "labels", values: [] } }];
  return {
    ...config,
    workspace: config.workspace ?? config.project.id,
    codebase: { id: codebaseId },
    codebases,
  };
}

export function defaultProjectYaml(input: {
  name: string;
  id: string;
  root: string;
  demo?: boolean;
  discoveryProject?: string;
  jql?: string;
  deliveryProject?: string;
  confluenceSpace?: string;
  parentPage?: string;
  baseBranch?: string;
  branchPrefix?: string;
  remote?: string;
  codebaseId?: string;
  codebaseName?: string;
  matchField?: string;
  matchValues?: string[];
  codebases?: CodebaseEntry[];
}): ProjectConfig {
  const codebaseId = input.codebaseId ?? (input.demo ? "api" : slugId(input.name));
  const demoCodebases = [
    {
      id: "api",
      name: "API",
      match: { field: "labels", values: ["api"] },
      delivery: { project: "MCP" },
      confluence: { space: "PROD", parent_page: "Product specs" },
    },
    {
      id: "website",
      name: "Website",
      match: { field: "labels", values: ["website"] },
      delivery: { project: "WEB" },
      confluence: { space: "WEB", parent_page: "Website specs" },
    },
  ];
  return normalizeConfig(
    projectConfigSchema.parse({
      version: 2,
      workspace: input.id,
      project: { name: input.name, id: input.id, root: input.root },
      codebase: { id: codebaseId },
      codebases:
        input.codebases ??
        (input.demo
          ? demoCodebases
          : [
              {
                id: codebaseId,
                name: input.codebaseName ?? input.name,
                match: {
                  field: input.matchField ?? "labels",
                  values: input.matchValues ?? [],
                },
              },
            ]),
      discovery: {
        project: input.discoveryProject ?? (input.demo ? "PD" : ""),
        jql: input.jql ?? (input.demo ? "project = PD AND issuetype = Idea ORDER BY Rank ASC" : ""),
        maturity_field: "Roadmap",
        maturity_order: ["Later", "Next", "Now"],
      },
      delivery: {
        project: input.deliveryProject ?? (input.demo ? "MCP" : ""),
        epic_type: "Epic",
        subtask_type: "Sub-task",
        link_type: "Implements",
      },
      confluence: {
        space: input.confluenceSpace ?? (input.demo ? "PROD" : ""),
        parent_page: input.parentPage ?? "Product specs",
      },
      git: {
        remote: input.remote ?? "origin",
        base_branch: input.baseBranch ?? "main",
        branch_prefix: input.branchPrefix ?? "feat",
      },
    }),
  );
}

export const specTemplates: Record<string, string> = {
  "prd.md": `# PRD: {{title}}

Idea: {{key}}

## Problem

## Users

## Goals

## Non-goals

## Success
`,
  "trd.md": `# TRD: {{title}}

Idea: {{key}}

## Approach

## Systems

## Risks

## Rollout
`,
};
