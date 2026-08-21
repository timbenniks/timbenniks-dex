import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { Dex } from "../src/dex";
import { createFixtureRepo } from "./helpers";

test(
  "vertical workflow: Jira → worktree → agent → tests → PR → fix → human review",
  async () => {
    const { root, home } = await createFixtureRepo();
    const dex = await Dex.open({ cwd: root, home, yes: true });

    try {
      await dex.init({ demo: true, name: "MCP Profile Hub" });

      const queued = await dex.tasks();
      expect(queued.items.map((item) => item.id)).toContain("MCP-482");
      expect(queued.items.map((item) => item.id)).toContain("MCP-469");

      const next = await dex.next();
      expect(["fix", "start", "request-review"]).toContain(next.recommendation.action);

      const before = await dex.task("MCP-482");
      expect(before.state).toBe("AGENT_READY");

      const started = await dex.start("MCP-482", { runtime: "stub", yes: true });
      expect(started.worktree.branch.startsWith("dex/MCP-482-")).toBe(true);
      expect(existsSync(started.worktree.path)).toBe(true);
      expect(existsSync(join(started.worktree.path, "dex-mcp-482.md"))).toBe(true);
      expect(started.session.status).toBe("completed");

      const sessions = await dex.sessions();
      expect(sessions.some((session) => session.workItemId === "MCP-482")).toBe(true);

      const tested = await dex.test("MCP-482");
      expect(tested.runs.length).toBeGreaterThan(0);
      expect(tested.runs.every((run) => run.status === "passed")).toBe(true);

      const afterStart = await dex.task("MCP-482");
      expect(afterStart.evidence.pr).toBeTruthy();
      expect(afterStart.evidence.pr?.linkedWorkItemIds).toContain("MCP-482");
      expect(["PR_OPEN", "HUMAN_REVIEW", "READY_TO_MERGE", "FIXING"]).toContain(afterStart.state);

      const prs = await dex.prs();
      expect(prs.prs.some((pr) => pr.linkedWorkItemIds.includes("MCP-482"))).toBe(true);

      const broken = await dex.task("MCP-469");
      expect(broken.state).toBe("FIXING");
      expect(broken.recommendation.action).toBe("fix");

      const fixed = await dex.fix("MCP-469", { runtime: "stub", yes: true });
      expect(fixed.session.status).toBe("completed");
      expect(fixed.snapshot.state).toBe("HUMAN_REVIEW");
      expect(fixed.snapshot.evidence.pr?.conversations.every((item) => item.resolved)).toBe(true);

      const afterFix = await dex.task("MCP-469");
      expect(afterFix.evidence.pr?.conversations.every((item) => item.resolved)).toBe(true);
      expect(afterFix.evidence.pr?.checks.every((check) => check.status === "passed")).toBe(true);
      expect(afterFix.state).toBe("HUMAN_REVIEW");
      expect(afterFix.recommendation.action).toBe("request-review");

      const history = await dex.history("MCP-482");
      expect(history.some((event) => event.type === "worktree.created")).toBe(true);
      expect(history.some((event) => event.type === "agent.started")).toBe(true);

      const doctor = await import("../src/doctor").then((mod) => mod.doctor(dex, root));
      expect(doctor.find((check) => check.id === "version")?.ok).toBe(true);
      expect(doctor.find((check) => check.id === "git")?.ok).toBe(true);
    } finally {
      dex.close();
    }
  },
  { timeout: 30_000 },
);

test("merged pull requests refresh into DONE", async () => {
  const { root, home } = await createFixtureRepo();
  const dex = await Dex.open({ cwd: root, home, yes: true });
  try {
    const project = await dex.init({ demo: true, name: "MCP Profile Hub" });
    const before = await dex.task("MCP-469", project);
    expect(before.evidence.pr?.state).toBe("open");
    const host = await dex.gitHost(project);
    const pr = await host.getPullRequest(before.evidence.pr!.number);
    pr.state = "merged";
    const after = await dex.task("MCP-469", project);
    expect(after.evidence.pr?.state).toBe("merged");
    expect(after.state).toBe("DONE");
  } finally {
    dex.close();
  }
});

test("terminal sessions complete when the process is gone", async () => {
  const { root, home } = await createFixtureRepo();
  const dex = await Dex.open({ cwd: root, home, yes: true });
  try {
    const project = await dex.init({ demo: true, name: "MCP Profile Hub" });
    dex.db.insertAgentRun({
      id: "dead-session",
      projectId: project.config.project.id,
      workItemId: "MCP-482",
      runtime: "terminal",
      agent: "claude",
      role: "implementation",
      status: "running",
      pid: 999_999_999,
      startedAt: new Date().toISOString(),
    });
    const snapshot = await dex.task("MCP-482", project);
    expect(snapshot.evidence.agent?.status).toBe("completed");
    expect(snapshot.state).not.toBe("IMPLEMENTING");
  } finally {
    dex.close();
  }
});

test("human merge permission is not automatic", async () => {
  const { root, home } = await createFixtureRepo();
  const dex = await Dex.open({ cwd: root, home, yes: true });
  try {
    const project = await dex.init({ demo: true });
    expect(project.workflow.permissions.merge_pr).toBe("human");
    expect(project.workflow.workflow.human_review_required).toBe(true);
  } finally {
    dex.close();
  }
});
