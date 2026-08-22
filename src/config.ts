import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { z } from "zod";
import { DexError } from "./errors";
import type { DexPaths } from "./paths";
import type { PermissionValue, RuntimeKind } from "./types";

const permissionValue = z.enum(["automatic", "ask", "human", "disabled"]);

export const projectConfigSchema = z.object({
  version: z.literal(1),
  project: z.object({
    name: z.string().min(1),
    id: z.string().min(1),
    root: z.string().min(1),
  }),
  git: z
    .object({
      remote: z.string().default("origin"),
      base_branch: z.string().default("main"),
    })
    .default({ remote: "origin", base_branch: "main" }),
  github: z
    .object({
      repo: z.string().optional(),
      provider: z.enum(["gh", "demo"]).default("gh"),
    })
    .default({ provider: "gh" }),
  work: z
    .object({
      provider: z.enum(["jira", "demo"]).default("jira"),
    })
    .default({ provider: "jira" }),
  jira: z
    .object({
      site: z.string().optional(),
      queue: z
        .object({
          jql: z.string().default(""),
        })
        .default({ jql: "" }),
      fields: z
        .array(z.string())
        .default(["summary", "status", "priority", "assignee", "labels", "description"]),
      status_groups: z
        .object({
          ready: z.array(z.string()).default(["To Do", "Ready for Development"]),
          active: z.array(z.string()).default(["In Progress"]),
          review: z.array(z.string()).default(["In Review"]),
          done: z.array(z.string()).default(["Done"]),
          backlog: z.array(z.string()).default(["Backlog"]),
        })
        .default({
          ready: ["To Do", "Ready for Development"],
          active: ["In Progress"],
          review: ["In Review"],
          done: ["Done"],
          backlog: ["Backlog"],
        }),
    })
    .default({
      queue: { jql: "" },
      fields: ["summary", "status", "priority", "assignee", "labels", "description"],
      status_groups: {
        ready: ["To Do", "Ready for Development"],
        active: ["In Progress"],
        review: ["In Review"],
        done: ["Done"],
        backlog: ["Backlog"],
      },
    }),
  agents: z
    .object({
      default: z.string().default("implementation"),
      implementation: agentRoleSchema(),
      review: agentRoleSchema(),
      fix: agentRoleSchema(),
      ticket: agentRoleSchema(),
      test: agentRoleSchema().optional(),
    })
    .default({
      default: "implementation",
      implementation: defaultAgent("implementation"),
      review: defaultAgent("review"),
      fix: defaultAgent("fix"),
      ticket: defaultAgent("ticket"),
    }),
  tests: z
    .object({
      commands: z.record(z.string(), z.string()).default({}),
    })
    .default({ commands: {} }),
});

function agentRoleSchema() {
  return z
    .object({
      runtime: z.enum(["acp", "terminal", "stub"]).default("terminal"),
      agent: z.string().default("claude"),
      command: z.string().optional(),
      instructions: z.string().default(".dex/agents/implementation.md"),
    })
    .default(defaultAgent("implementation"));
}

function defaultAgent(role: string) {
  return {
    runtime: "terminal" as RuntimeKind,
    agent: "claude",
    instructions: `.dex/agents/${role}.md`,
  };
}

export const workflowConfigSchema = z.object({
  version: z.literal(1),
  permissions: z
    .object({
      create_branch: permissionValue.default("automatic"),
      create_worktree: permissionValue.default("automatic"),
      commit: permissionValue.default("automatic"),
      push: permissionValue.default("automatic"),
      create_pr: permissionValue.default("automatic"),
      jira_comment: permissionValue.default("automatic"),
      jira_transition: permissionValue.default("ask"),
      jira_edit: permissionValue.default("ask"),
      resolve_review_comment: permissionValue.default("ask"),
      merge_pr: permissionValue.default("human"),
      close_ticket: permissionValue.default("human"),
      release: permissionValue.default("human"),
    })
    .default({
      create_branch: "automatic",
      create_worktree: "automatic",
      commit: "automatic",
      push: "automatic",
      create_pr: "automatic",
      jira_comment: "automatic",
      jira_transition: "ask",
      jira_edit: "ask",
      resolve_review_comment: "ask",
      merge_pr: "human",
      close_ticket: "human",
      release: "human",
    }),
  workflow: z
    .object({
      human_review_required: z.boolean().default(true),
      require: z
        .object({
          local_tests: z.boolean().default(true),
          ci_green: z.boolean().default(true),
          unresolved_reviews: z.number().default(0),
          human_approval: z.boolean().default(true),
        })
        .default({
          local_tests: true,
          ci_green: true,
          unresolved_reviews: 0,
          human_approval: true,
        }),
      transitions: z
        .object({
          on_start: z
            .object({ jira_status: z.string().optional() })
            .default({ jira_status: "In Progress" }),
          on_pr_created: z
            .object({ jira_status: z.string().optional() })
            .default({ jira_status: "In Review" }),
          on_merge: z
            .object({ jira_status: z.string().optional() })
            .default({ jira_status: "Done" }),
        })
        .default({
          on_start: { jira_status: "In Progress" },
          on_pr_created: { jira_status: "In Review" },
          on_merge: { jira_status: "Done" },
        }),
    })
    .default({
      human_review_required: true,
      require: {
        local_tests: true,
        ci_green: true,
        unresolved_reviews: 0,
        human_approval: true,
      },
      transitions: {
        on_start: { jira_status: "In Progress" },
        on_pr_created: { jira_status: "In Review" },
        on_merge: { jira_status: "Done" },
      },
    }),
});

export const globalConfigSchema = z.object({
  appearance: z
    .object({
      theme: z.enum(["auto", "dark", "light", "midnight", "high-contrast"]).default("auto"),
      reduced_motion: z.boolean().default(false),
    })
    .default({ theme: "auto", reduced_motion: false }),
  defaults: z
    .object({
      agent: z.string().default("claude"),
      runtime: z.enum(["acp", "terminal", "stub"]).default("terminal"),
    })
    .default({ agent: "claude", runtime: "terminal" }),
  last_project_id: z.string().optional(),
  jira: z
    .object({
      site: z.string().optional(),
      email: z.string().optional(),
    })
    .optional(),
});

export const projectsFileSchema = z.object({
  projects: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        root: z.string(),
        config: z.string(),
      }),
    )
    .default([]),
});

export type ProjectConfig = z.infer<typeof projectConfigSchema>;
export type WorkflowConfig = z.infer<typeof workflowConfigSchema>;
export type GlobalConfig = z.infer<typeof globalConfigSchema>;
export type ProjectsFile = z.infer<typeof projectsFileSchema>;

export type LoadedProject = {
  config: ProjectConfig;
  workflow: WorkflowConfig;
  root: string;
  dexDir: string;
};

export async function loadYaml<T>(path: string, schema: z.ZodType<T>): Promise<T> {
  try {
    const raw = await readFile(path, "utf8");
    const parsed = parseYaml(raw) ?? {};
    return schema.parse(parsed);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new DexError(`Missing config file: ${path}`, {
        code: "CONFIG_MISSING",
        hint: "Run `dex init` in the project, or `dex doctor` to see what Dex expected.",
      });
    }
    if (error instanceof z.ZodError) {
      throw new DexError(`Invalid config: ${path}`, {
        code: "CONFIG_INVALID",
        hint: error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; "),
      });
    }
    throw error;
  }
}

export async function writeYaml(path: string, value: unknown) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, stringifyYaml(value, { lineWidth: 88 }), "utf8");
}

export async function loadGlobalConfig(paths: DexPaths): Promise<GlobalConfig> {
  try {
    return await loadYaml(paths.configFile, globalConfigSchema);
  } catch (error) {
    if (error instanceof DexError && error.code === "CONFIG_MISSING") {
      return globalConfigSchema.parse({});
    }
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
    if (error instanceof DexError && error.code === "CONFIG_MISSING") {
      return { projects: [] };
    }
    throw error;
  }
}

export async function saveProjectsFile(paths: DexPaths, file: ProjectsFile) {
  await writeYaml(paths.projectsFile, file);
}

export async function loadProject(root: string): Promise<LoadedProject> {
  const dexDir = join(root, ".dex");
  const config = await loadYaml(join(dexDir, "project.yaml"), projectConfigSchema);
  const workflow = await loadYaml(join(dexDir, "workflow.yaml"), workflowConfigSchema);
  return {
    config: {
      ...config,
      project: { ...config.project, root: resolve(root, config.project.root) },
    },
    workflow,
    root,
    dexDir,
  };
}

export function permission(
  workflow: WorkflowConfig,
  key: keyof WorkflowConfig["permissions"],
): PermissionValue {
  return workflow.permissions[key];
}

export const agentTemplates: Record<string, string> = {
  "implementation.md": `# Implementation agent

You are implementing a task managed by Dex.

Before coding:

1. read the task
2. inspect linked technical context
3. inspect relevant existing code
4. identify established patterns
5. confirm the requested change fits the architecture

During implementation:

1. prefer existing patterns
2. keep scope limited to the task
3. add or update tests
4. run required validation
5. do not skip failing checks

Before completion:

1. ensure required validation passes
2. create or update the PR if instructed
3. include useful test evidence
4. update the task if instructed
5. do not merge unless explicitly permitted
`,
  "review.md": `# Review agent

Review the selected work as if you are a senior engineer responsible for correctness.

Prioritize:

1. correctness
2. regressions
3. contract/API behavior
4. security
5. error handling
6. concurrency/state issues
7. test coverage
8. maintainability

Use the linked work item and its acceptance criteria.

Do not produce style-only noise.

Return structured findings with:

- severity
- file
- line range where applicable
- explanation
- suggested resolution
`,
  "fix.md": `# Fix agent

Resolve the specific failures or review findings supplied by Dex.

Stay within scope.

Inspect the surrounding code before changing it.

Run the required validation.

Do not mark findings resolved unless the underlying issue is actually resolved.

Push to the existing task branch if instructed.

Do not merge.
`,
  "ticket.md": `# Ticket enrichment agent

Improve the task so an implementation agent can work independently.

Find relevant context using the tools available to you.

Produce:

- clarified goal
- expected behavior
- technical context
- likely affected areas
- acceptance criteria
- test expectations
- non-goals
- constraints
- open questions

Do not mutate Jira directly unless Dex explicitly instructs you to.
Return a structured proposal to Dex.
`,
};

export function defaultProjectYaml(input: {
  name: string;
  id: string;
  root: string;
  githubRepo?: string;
  jiraSite?: string;
  jql?: string;
  demo?: boolean;
  tests?: Record<string, string>;
}) {
  return {
    version: 1 as const,
    project: {
      name: input.name,
      id: input.id,
      root: input.root,
    },
    git: {
      remote: "origin",
      base_branch: "main",
    },
    github: {
      repo: input.githubRepo,
      provider: input.demo ? "demo" : "gh",
    },
    work: {
      provider: input.demo ? "demo" : "jira",
    },
    jira: {
      site: input.jiraSite ?? (input.demo ? undefined : "https://contentstack.atlassian.net"),
      queue: {
        jql:
          input.jql ??
          "assignee = currentUser() AND statusCategory != Done ORDER BY priority DESC, updated DESC",
      },
      fields: ["summary", "status", "priority", "assignee", "labels", "description"],
      status_groups: {
        ready: ["To Do", "Ready for Development"],
        active: ["In Progress"],
        review: ["In Review"],
      },
    },
    agents: {
      default: "implementation",
      implementation: {
        runtime: input.demo ? "stub" : "terminal",
        agent: "claude",
        instructions: ".dex/agents/implementation.md",
      },
      review: {
        runtime: input.demo ? "stub" : "terminal",
        agent: "claude",
        instructions: ".dex/agents/review.md",
      },
      fix: {
        runtime: input.demo ? "stub" : "terminal",
        agent: "claude",
        instructions: ".dex/agents/fix.md",
      },
      ticket: {
        runtime: input.demo ? "stub" : "terminal",
        agent: "claude",
        instructions: ".dex/agents/ticket.md",
      },
    },
    tests: {
      commands: input.tests ?? {},
    },
  };
}

export function defaultWorkflowYaml() {
  return {
    version: 1 as const,
    permissions: {
      create_branch: "automatic",
      create_worktree: "automatic",
      commit: "automatic",
      push: "automatic",
      create_pr: "automatic",
      jira_comment: "automatic",
      jira_transition: "ask",
      jira_edit: "ask",
      resolve_review_comment: "ask",
      merge_pr: "human",
      close_ticket: "human",
      release: "human",
    },
    workflow: {
      human_review_required: true,
      require: {
        local_tests: true,
        ci_green: true,
        unresolved_reviews: 0,
        human_approval: true,
      },
      transitions: {
        on_start: { jira_status: "In Progress" },
        on_pr_created: { jira_status: "In Review" },
        on_merge: { jira_status: "Done" },
      },
    },
  };
}
