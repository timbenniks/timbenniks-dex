/**
 * Core domain model for dex: orchestration "runs" that move an AI engineering
 * task through a fixed lifecycle handled by a named agent role.
 */

export const AGENT_ROLES = ["planner", "coder", "reviewer", "tester"] as const;
export type AgentRole = (typeof AGENT_ROLES)[number];

/** Statuses a run can be advanced through, in order. `failed` is set explicitly. */
export const STATUS_ORDER = ["queued", "running", "done"] as const;
export type RunStatus = (typeof STATUS_ORDER)[number] | "failed";

export interface Run {
  id: string;
  title: string;
  agent: AgentRole;
  status: RunStatus;
  steps: string[];
  createdAt: string;
  updatedAt: string;
}

export function isAgentRole(value: string): value is AgentRole {
  return (AGENT_ROLES as readonly string[]).includes(value);
}

/** Returns the next status in the lifecycle, or the same status when terminal. */
export function nextStatus(status: RunStatus): RunStatus {
  const index = (STATUS_ORDER as readonly string[]).indexOf(status);
  if (index === -1 || index === STATUS_ORDER.length - 1) {
    return status;
  }
  return STATUS_ORDER[index + 1];
}
