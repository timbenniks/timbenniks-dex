import type { WorkItem, WorkItemPatch } from "./types";

export interface WorkProvider {
  readonly name: string;
  listWorkItems(): Promise<WorkItem[]>;
  getWorkItem(id: string): Promise<WorkItem>;
  comment(id: string, body: string): Promise<void>;
  update(id: string, patch: WorkItemPatch): Promise<void>;
  transition(id: string, state: string): Promise<void>;
}

export interface GitHostProvider {
  readonly name: string;
  listPullRequests(): Promise<import("./types").PullRequest[]>;
  getPullRequest(id: string | number): Promise<import("./types").PullRequest>;
  getChecks(pr: number): Promise<import("./types").CheckResult[]>;
  getReviews(pr: number): Promise<import("./types").Review[]>;
  comment(pr: number, body: string): Promise<void>;
  createPullRequest(input: {
    title: string;
    body: string;
    head: string;
    base: string;
    workItemId?: string;
  }): Promise<import("./types").PullRequest>;
  mergePullRequest(number: number): Promise<import("./types").PullRequest>;
  diffPullRequest(number: number): Promise<string>;
}

export type PermissionDecision = "allow" | "deny" | "ask";
