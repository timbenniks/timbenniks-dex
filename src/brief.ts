import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { LoadedProject } from "./config";
import type { AgentRole, PullRequest, WorkItem, WorktreeRecord } from "./types";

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

  return `# Task

${input.item.id}

## Title

${input.item.title}

## Objective

${input.item.description?.trim() || "See the linked work item."}

## Project

${input.project.config.project.name}

## Repository

${input.worktree.path}

## Branch

${input.worktree.branch}

## Base branch

${input.worktree.baseBranch}

## Project instructions

${instructions}

## Required validation

${tests || "- (none configured)"}

## Delivery requirements

- create a PR if one does not exist
- include test evidence
- update the task if instructed
- do not merge

${input.extra ?? ""}
`;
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
