import { randomUUID } from "node:crypto";

import type { AgentRole, Run } from "./domain";
import { nextStatus } from "./domain";
import { Store } from "./store";

/**
 * Orchestration operations shared by the CLI and the TUI. Each accepts a Store
 * so callers (and tests) can point them at an isolated data file.
 */

export function listRuns(store: Store = new Store()): Run[] {
  return store.read().runs;
}

export function addRun(
  title: string,
  agent: AgentRole,
  store: Store = new Store(),
): Run {
  const data = store.read();
  const now = new Date().toISOString();
  const run: Run = {
    id: randomUUID().slice(0, 8),
    title,
    agent,
    status: "queued",
    steps: [`queued for ${agent}`],
    createdAt: now,
    updatedAt: now,
  };
  data.runs.push(run);
  store.write(data);
  return run;
}

export function advanceRun(id: string, store: Store = new Store()): Run {
  const data = store.read();
  const run = data.runs.find((r) => r.id === id);
  if (!run) {
    throw new Error(`Run not found: ${id}`);
  }
  const previous = run.status;
  run.status = nextStatus(run.status);
  run.updatedAt = new Date().toISOString();
  if (run.status !== previous) {
    run.steps.push(`${previous} -> ${run.status}`);
  }
  store.write(data);
  return run;
}

export function removeRun(id: string, store: Store = new Store()): void {
  const data = store.read();
  const before = data.runs.length;
  data.runs = data.runs.filter((r) => r.id !== id);
  if (data.runs.length === before) {
    throw new Error(`Run not found: ${id}`);
  }
  store.write(data);
}
