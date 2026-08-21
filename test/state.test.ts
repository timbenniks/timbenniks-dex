import { expect, test } from "bun:test";
import { demoPr469 } from "../src/demo";
import { assessReadiness } from "../src/readiness";
import { deriveState, latestTestsByName, recommend } from "../src/state";
import type { TaskEvidence, TestRunRecord, WorkItem } from "../src/types";

function item(partial: Partial<WorkItem> = {}): WorkItem {
  return {
    id: "MCP-482",
    provider: "demo",
    title: "Profile discovery",
    status: "To Do",
    statusGroup: "ready",
    labels: [],
    ...partial,
  };
}

function evidence(partial: Partial<TaskEvidence> = {}): TaskEvidence {
  return {
    workItem: item(),
    tests: [],
    findings: [],
    humanApproved: false,
    humanReviewRequired: true,
    ...partial,
  };
}

test("ready tickets without work become AGENT_READY", () => {
  expect(deriveState(evidence({ readiness: { score: 80, checks: [], suggestions: [] } }))).toBe(
    "AGENT_READY",
  );
});

test("an active agent is IMPLEMENTING", () => {
  expect(
    deriveState(
      evidence({
        agent: {
          id: "1",
          projectId: "p",
          workItemId: "MCP-482",
          runtime: "stub",
          agent: "claude",
          role: "implementation",
          status: "running",
          startedAt: new Date().toISOString(),
        },
      }),
    ),
  ).toBe("IMPLEMENTING");
});

test("failing CI and review comments derive FIXING", () => {
  expect(deriveState(evidence({ pr: demoPr469() }))).toBe("FIXING");
  expect(recommend(evidence({ pr: demoPr469() }), "FIXING").action).toBe("fix");
});

test("green PR with human review required derives HUMAN_REVIEW", () => {
  const pr = demoPr469();
  for (const check of pr.checks) check.status = "passed";
  for (const conversation of pr.conversations) conversation.resolved = true;
  expect(deriveState(evidence({ pr }))).toBe("HUMAN_REVIEW");
});

test("approved green PR derives READY_TO_MERGE", () => {
  const pr = demoPr469();
  for (const check of pr.checks) check.status = "passed";
  for (const conversation of pr.conversations) conversation.resolved = true;
  pr.reviewDecision = "APPROVED";
  expect(deriveState(evidence({ pr, humanApproved: true }))).toBe("READY_TO_MERGE");
});

test("readiness scores structured tickets higher", () => {
  const thin = assessReadiness(item({ description: "do the thing" }));
  const rich = assessReadiness(
    item({
      description: `Goal
Ship discovery.

Expected behavior
Clients can list profiles.

Acceptance criteria
- enumerate profiles
- invalid profiles error

Technical context
src/profile

Required tests
unit
`,
    }),
  );
  expect(rich.score).toBeGreaterThan(thin.score);
  expect(rich.score).toBeGreaterThanOrEqual(70);
});

test("latestTestsByName keeps the newest run per name regardless of array order", () => {
  const run = (
    name: string,
    status: TestRunRecord["status"],
    startedAt: string,
  ): TestRunRecord => ({
    id: `${name}-${startedAt}`,
    projectId: "p",
    name,
    command: name,
    status,
    startedAt,
  });
  const older = run("unit", "failed", "2026-01-01T00:00:00.000Z");
  const newer = run("unit", "passed", "2026-01-02T00:00:00.000Z");
  expect(latestTestsByName([newer, older])[0]?.status).toBe("passed");
  expect(latestTestsByName([older, newer])[0]?.status).toBe("passed");
});
