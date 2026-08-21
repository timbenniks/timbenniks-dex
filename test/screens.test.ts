import { expect, test } from "bun:test";
import { demoPr469 } from "../src/demo";
import { compactDetail, homeCopy, prDetail, reviewTargets, workDetail } from "../src/screens";
import { buildChangeStack } from "../src/stack";
import type { TaskSnapshot } from "../src/types";

function snapshot(): TaskSnapshot {
  const pr = demoPr469();
  return {
    evidence: {
      workItem: {
        id: "MCP-469",
        provider: "demo",
        title: "Profile metadata endpoint",
        description: "Expose profile metadata for connected clients.",
        status: "In Review",
        statusGroup: "review",
        labels: ["mcp"],
      },
      readiness: {
        score: 82,
        checks: [
          { id: "title", label: "Title", state: "pass" },
          { id: "ac", label: "Acceptance criteria", state: "pass" },
        ],
        suggestions: [],
      },
      worktree: {
        id: "wt",
        projectId: "p",
        workItemId: "MCP-469",
        path: "/tmp/dex/MCP-469",
        branch: "dex/MCP-469-profile-metadata-endpoint",
        baseBranch: "main",
        status: "active",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
      tests: [],
      pr,
      findings: [
        {
          id: "f1",
          severity: "medium",
          title: "Empty catalogs throw",
          explanation: "Guard the discovery path.",
          file: "src/profile/discovery.ts",
          startLine: 82,
          source: "github-review",
          status: "open",
          createdAt: "2026-01-01T00:00:00.000Z",
        },
      ],
      changeStack: buildChangeStack(pr.files ?? [], pr.number),
      humanApproved: false,
      humanReviewRequired: true,
    },
    state: "FIXING",
    recommendation: {
      taskId: "MCP-469",
      title: "Profile metadata endpoint",
      action: "fix",
      reason: "E2E failed and review comments remain.",
      priority: 30,
    },
  };
}

test("work detail includes readiness, branch, and objective", () => {
  const text = workDetail(snapshot());
  expect(text).toContain("MCP-469");
  expect(text).toContain("Readiness");
  expect(text).toContain("dex/MCP-469-profile-metadata-endpoint");
  expect(text).toContain("Expose profile metadata");
  expect(text).toContain("fix —");
});

test("PR detail shows stack, failing checks, and review comments", () => {
  const text = prDetail(snapshot());
  expect(text).toContain("PR #1942");
  expect(text).toContain("Change stack");
  expect(text).toContain("Needs attention");
  expect(text).toContain("e2e-profile-hub");
  expect(text).toContain("src/profile/discovery.ts:82");
  expect(text).toContain("D Diff");
});

test("home copy lists attention items and the next action", () => {
  const a = snapshot();
  const b = {
    ...snapshot(),
    evidence: {
      ...a.evidence,
      workItem: { ...a.evidence.workItem, id: "MCP-470", title: "Other" },
    },
    recommendation: { ...a.recommendation, taskId: "MCP-470", title: "Other", priority: 40 },
  };
  const home = homeCopy([a, b], [], 1);
  expect(home.list).toContain("▸ MCP-470");
  expect(home.list).toContain("  MCP-469");
  expect(home.detail).toContain("Next");
  expect(home.detail).toContain("fix");
});

test("compact detail stays shorter than work detail", () => {
  const item = snapshot();
  expect(compactDetail(item).length).toBeLessThan(workDetail(item).length);
});

test("review targets include findings and unresolved comments", () => {
  const targets = reviewTargets(snapshot());
  expect(
    targets.some((target) => target.file === "src/profile/discovery.ts" && target.line === 82),
  ).toBe(true);
  expect(targets.length).toBeGreaterThan(1);
});
