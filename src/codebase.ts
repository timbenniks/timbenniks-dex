import type { ProjectConfig } from "./config.ts";
import type { Subtask } from "./types.ts";

export function slugId(name: string) {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "project"
  );
}

/** Comma-separated or array input to a unique list. Empty input is `undefined` (not set). */
export function parseCodebases(value?: string | string[]) {
  const items = Array.isArray(value) ? value : (value ?? "").split(",");
  const cleaned = unique(items.map((item) => item.trim()).filter(Boolean));
  return cleaned.length ? cleaned : undefined;
}

export function addCodebase(existing: string[] | undefined, id: string) {
  return unique([...(existing ?? []), id]);
}

export function treeIsScoped(items: Array<{ codebases?: string[] }>) {
  return items.some((item) => (item.codebases?.length ?? 0) > 0);
}

export function subtaskIsHere(subtask: Subtask, codebaseId: string, scoped: boolean) {
  if (!scoped || !codebaseId) return true;
  if (!subtask.codebases?.length) return true;
  return subtask.codebases.includes(codebaseId);
}

export function currentCodebase(config: ProjectConfig) {
  return config.codebase.id || config.project.id;
}

function unique(values: string[]) {
  return [...new Set(values)];
}
