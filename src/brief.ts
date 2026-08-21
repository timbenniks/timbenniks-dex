import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { LoadedProject } from "./config";
import type { AgentRole, PullRequest, WorkItem, WorktreeRecord } from "./types";

/** Headings Dex owns in `buildBrief`. Ticket-internal headings must not end a section. */
export const BRIEF_HEADINGS = [
  "Task",
  "Title",
  "Objective",
  "Project",
  "Repository",
  "Branch",
  "Base branch",
  "Project instructions",
  "Required validation",
  "Delivery requirements",
] as const;

const BRIEF_HEADING_NAMES = new Set(BRIEF_HEADINGS.map((name) => name.toLowerCase()));

export function markdownHeadingName(line: string): string | undefined {
  const match = line.trim().match(/^#{1,6}\s+(\S.*)$/);
  return match?.[1]?.trim();
}

export function isBriefHeading(line: string): boolean {
  const name = markdownHeadingName(line);
  return name !== undefined && BRIEF_HEADING_NAMES.has(name.toLowerCase());
}

export function markdownSection(text: string, heading: string): string | undefined {
  const wanted = heading.toLowerCase();
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => markdownHeadingName(line)?.toLowerCase() === wanted);
  if (start < 0) return undefined;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => isBriefHeading(line));
  const body = (end < 0 ? rest : rest.slice(0, end)).join("\n").trim();
  return body || undefined;
}

export async function buildBrief(input: {
  project: LoadedProject;
  item: WorkItem;
  worktree: WorktreeRecord;
  role: AgentRole;
  extra?: string;
}) {
  const instructions = await readInstructions(input.project, input.role);
  const tests = Object.entries(input.project.config.tests.commands)
    .map(([name, command]) => `- ${name}: ${command}`)
    .join("\n");

  return `${heading(1, "Task")}

${input.item.id}

${heading(2, "Title")}

${input.item.title}

${heading(2, "Objective")}

${input.item.description?.trim() || "See the linked work item."}

${heading(2, "Project")}

${input.project.config.project.name}

${heading(2, "Repository")}

${input.worktree.path}

${heading(2, "Branch")}

${input.worktree.branch}

${heading(2, "Base branch")}

${input.worktree.baseBranch}

${heading(2, "Project instructions")}

${instructions}

${heading(2, "Required validation")}

${tests || "- (none configured)"}

${heading(2, "Delivery requirements")}

- create a PR if one does not exist
- include test evidence
- update the task if instructed
- do not merge

${input.extra ?? ""}
`;
}

function heading(level: 1 | 2, title: (typeof BRIEF_HEADINGS)[number]) {
  return `${"#".repeat(level)} ${title}`;
}

export function buildFixBrief(input: { item: WorkItem; pr?: PullRequest; extra?: string }) {
  const pr = input.pr;
  const failing = pr?.checks.filter((check) => check.status === "failed") ?? [];
  const comments = pr?.conversations.filter((item) => !item.resolved) ?? [];

  const lines = [
    `${input.item.id} requires attention.`,
    "",
    "Resolve:",
    ...failing.map(
      (check, index) =>
        `${index + 1}. Failing check\n   ${check.name}\n   ${check.description ?? ""}`,
    ),
    ...comments.map(
      (comment, index) =>
        `${failing.length + index + 1}. Review comment\n   ${comment.file ?? "unknown"}:${comment.line ?? "?"}\n   ${comment.body}`,
    ),
    "",
    "Push fixes to the existing branch.",
    "Do not merge.",
    input.extra ?? "",
  ];
  return lines.join("\n");
}

async function readInstructions(project: LoadedProject, role: AgentRole) {
  const configured = project.config.agents[role]?.instructions;
  if (!configured) return "(none)";
  const path = join(project.root, configured);
  try {
    return await readFile(path, "utf8");
  } catch {
    return configured;
  }
}
