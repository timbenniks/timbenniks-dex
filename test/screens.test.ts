import { expect, test } from "bun:test";
import { demoPr469 } from "../src/demo";
import {
  agentDetail,
  compactDetail,
  externalOpenTarget,
  homeCopy,
  permissionPrompt,
  prDetail,
  reviewTargets,
  workDetail,
} from "../src/screens";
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

test("home copy lists attention items and follows selection", () => {
  const first = snapshot();
  const second = snapshot();
  second.evidence.workItem = {
    ...second.evidence.workItem,
    id: "MCP-482",
    title: "Profile discovery",
  };
  const home = homeCopy([first, second], [], 1);
  expect(home.list).toContain("▸ MCP-482");
  expect(home.list).toContain("  MCP-469");
  expect(home.detail).toContain("MCP-482");
  expect(home.detail).toContain("Suggested");
  expect(home.current?.evidence.workItem.id).toBe("MCP-482");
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

test("agent detail lists session activity", () => {
  const item = snapshot();
  item.evidence.agent = {
    id: "run-1",
    projectId: "p",
    workItemId: "MCP-469",
    runtime: "acp",
    agent: "claude",
    role: "implementation",
    status: "running",
    startedAt: "2026-01-01T00:00:00.000Z",
    metadata: {
      lastActivity: "mock acp complete",
      updates: 2,
      activities: ["tool  Read  completed", "mock acp complete"],
    },
  };
  const text = agentDetail(item);
  expect(text).toContain("claude");
  expect(text).toContain("Activity");
  expect(text).toContain("tool  Read  completed");
  expect(text).toContain("mock acp complete");
  expect(text).toContain("Updates     2");
  expect(text).toContain("A Attach   X Stop   O Worktree");
});

test("agent detail shows a parked permission request", () => {
  const item = snapshot();
  item.evidence.agent = {
    id: "run-1",
    projectId: "p",
    workItemId: "MCP-469",
    runtime: "acp",
    agent: "claude",
    role: "implementation",
    status: "running",
    startedAt: "2026-01-01T00:00:00.000Z",
    metadata: {
      pendingPermission: {
        title: "Read package.json",
        tool: "read",
        options: [{ optionId: "allow-once", name: "Allow once", kind: "allow_once" }],
      },
    },
  };
  const text = agentDetail(item);
  expect(text).toContain("Permission needed");
  expect(text).toContain("Read package.json");
});

test("permissionPrompt lists options and the selected marker", () => {
  const text = permissionPrompt({
    taskId: "MCP-482",
    agent: "claude",
    title: "Read package.json",
    tool: "read",
    selected: 0,
    options: [
      { optionId: "allow-once", name: "Allow once", kind: "allow_once" },
      { optionId: "reject", name: "Reject", kind: "reject_once" },
    ],
  });
  expect(text).toContain("Permission");
  expect(text).toContain("MCP-482 · claude");
  expect(text).toContain("Read package.json");
  expect(text).toContain("▸ Allow once");
  expect(text).toContain("  Reject");
});

test("externalOpenTarget prefers the worktree on the agent screen", () => {
  const item = snapshot();
  expect(externalOpenTarget("agents", item)).toEqual({
    kind: "path",
    target: "/tmp/dex/MCP-469",
  });
  expect(externalOpenTarget("prs", item)?.kind).toBe("url");
});
