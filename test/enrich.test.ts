import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { markdownSection } from "../src/brief";
import { Dex } from "../src/dex";
import {
  extractAcceptanceCriteria,
  loadAgentProposal,
  proposeEnrichment,
  verifyAcceptance,
} from "../src/enrich";
import type { WorkItem } from "../src/types";
import { createFixtureRepo } from "./helpers";

function item(partial: Partial<WorkItem> = {}): WorkItem {
  return {
    id: "MCP-503",
    provider: "demo",
    title: "Audit log redaction",
    description: "Redact secrets from MCP audit logs.",
    status: "To Do",
    statusGroup: "ready",
    labels: [],
    ...partial,
  };
}

test("markdownSection keeps nested ticket headings inside Objective", () => {
  const objective = markdownSection(
    `# Task

MCP-503

## Title

Audit log redaction

## Objective

Redact secrets from MCP audit logs.

## Acceptance criteria
- Secrets never appear in persisted MCP audit logs
- Existing log volume remains unchanged

## Project

MCP Profile Hub

## Delivery requirements

- do not merge
`,
    "Objective",
  );
  expect(objective).toContain("## Acceptance criteria");
  expect(objective).toContain("Secrets never appear in persisted MCP audit logs");
  expect(objective).not.toContain("MCP Profile Hub");
  expect(objective).not.toContain("do not merge");
});

test("verifyAcceptance scores implementation evidence, not ticket text", () => {
  const ticket = item({
    description: `Acceptance criteria
- Secrets are redacted from MCP audit logs
- Existing log volume remains unchanged
`,
  });
  const fromTicket = verifyAcceptance({ item: ticket, testsPassed: false });
  expect(fromTicket.every((check) => check.state === "fail")).toBe(true);

  const fromImpl = verifyAcceptance({
    item: ticket,
    testsPassed: true,
    prBody: "Secrets are redacted from MCP audit logs.",
    implementationText: "Existing log volume remains unchanged in src/logging.",
  });
  expect(fromImpl.every((check) => check.state === "pass")).toBe(true);
});

test("acceptance coverage ignores ticket text and does not pass on tests alone", () => {
  const ticket = item({
    description: `Acceptance criteria
- Redact secrets from MCP audit logs before persistence
- Invalid payloads return a structured error`,
  });
  const checks = verifyAcceptance({
    item: ticket,
    testsPassed: true,
    prBody: "Fixes the reporter.",
    implementationText: "console.log('hello')",
  });
  expect(checks.length).toBe(2);
  expect(checks.every((check) => check.state === "pass")).toBe(false);
  expect(checks.every((check) => check.state === "warn" || check.state === "fail")).toBe(true);
});

test("extractAcceptanceCriteria reads body bullets after prefix stripping", () => {
  expect(
    extractAcceptanceCriteria(
      item({
        id: "MCP-491",
        title: "OAuth errors",
        description: `Surface OAuth error states.

- Invalid tokens return a structured error
- Refresh failures stay backwards compatible
`,
        status: "In Progress",
        statusGroup: "active",
      }),
    ),
  ).toEqual([
    "Invalid tokens return a structured error",
    "Refresh failures stay backwards compatible",
  ]);
});

test("bullet lists without a heading still extract as acceptance criteria", () => {
  const criteria = extractAcceptanceCriteria(
    item({
      description:
        "- Profiles can be enumerated without initialization\n- Existing profiles continue working",
    }),
  );
  expect(criteria).toEqual([
    "Profiles can be enumerated without initialization",
    "Existing profiles continue working",
  ]);
});

test("applied enrichment headings round-trip relevant areas", () => {
  const first = proposeEnrichment(item());
  expect(first.description).toContain("Relevant repository areas");
  const second = proposeEnrichment(item({ description: first.description }));
  expect(second.relevantAreas).toEqual(first.relevantAreas);
  expect(second.technicalContext).not.toContain("src/logging");
});

test("enrichment fills missing acceptance criteria", () => {
  const proposal = proposeEnrichment(item());
  expect(proposal.acceptanceCriteria.length).toBeGreaterThan(1);
  expect(proposal.description).toContain("Acceptance criteria");
  expect(
    extractAcceptanceCriteria(item({ description: proposal.description })).length,
  ).toBeGreaterThan(0);
});

test("prepare --enrich apply raises readiness and Dex mutates the work item", async () => {
  const { root, home } = await createFixtureRepo();
  const dex = await Dex.open({ cwd: root, home, yes: true });
  try {
    await dex.init({ demo: true, name: "MCP Profile Hub" });
    const before = await dex.prepare("MCP-503");
    const result = await dex.enrich("MCP-503", { apply: true, yes: true, runtime: "stub" });
    expect(result.applied).toBe(true);
    expect(result.session.status).toBe("completed");
    expect(result.proposal.acceptanceCriteria.length).toBeGreaterThan(0);
    expect(result.proposal.acceptanceCriteria.join("\n")).not.toMatch(
      /create a PR|include test evidence|do not merge|npm run /i,
    );
    expect(result.after?.score ?? 0).toBeGreaterThan(before.score);
    const itemAfter = await (await dex.work(result.project)).getWorkItem("MCP-503");
    expect(itemAfter.description).toContain("Acceptance criteria");
    expect(existsSync(join(root, ".dex", "ticket-proposal.json"))).toBe(true);
    expect(itemAfter.description).toBe(result.proposal.description);
  } finally {
    dex.close();
  }
});

test(
  "stub enrich --apply keeps nested Acceptance criteria from Objective",
  async () => {
    const { root, home } = await createFixtureRepo();
    const dex = await Dex.open({ cwd: root, home, yes: true });
    try {
      const project = await dex.init({ demo: true, name: "MCP Profile Hub" });
      await (await dex.work(project)).update("MCP-503", {
        description: `Redact secrets from MCP audit logs.

## Acceptance criteria
- Secrets never appear in persisted MCP audit logs
- Existing log volume remains unchanged
`,
      });
      const result = await dex.enrich("MCP-503", { apply: true, yes: true, runtime: "stub" });
      expect(result.applied).toBe(true);
      expect(result.proposal.acceptanceCriteria).toContain(
        "Secrets never appear in persisted MCP audit logs",
      );
      expect(result.proposal.acceptanceCriteria).toContain("Existing log volume remains unchanged");
      expect(result.proposal.acceptanceCriteria.join("\n")).not.toMatch(
        /Invalid input returns a structured error|create a PR|do not merge/i,
      );
    } finally {
      dex.close();
    }
  },
  { timeout: 15_000 },
);

test("loadAgentProposal falls back to markdown when JSON is not a proposal", async () => {
  const { root } = await createFixtureRepo();
  await mkdir(join(root, ".dex"), { recursive: true });
  await writeFile(join(root, ".dex", "ticket-proposal.json"), "{}\n", "utf8");
  const markdown = proposeEnrichment(item()).description;
  await writeFile(join(root, ".dex", "ticket-proposal.md"), markdown, "utf8");
  const loaded = await loadAgentProposal(root, item());
  expect(loaded?.description).toBe(markdown);
  expect(loaded?.acceptanceCriteria.length).toBeGreaterThan(1);
});

test("approve is bound to the current PR head and goes stale after a new sha", async () => {
  const { root, home } = await createFixtureRepo();
  const dex = await Dex.open({ cwd: root, home, yes: true });
  try {
    await dex.init({ demo: true, name: "MCP Profile Hub" });
    await dex.fix("MCP-469", { runtime: "stub", yes: true });
    const waiting = await dex.task("MCP-469");
    expect(waiting.state).toBe("HUMAN_REVIEW");
    expect(waiting.evidence.pr?.headSha).toBeTruthy();

    const approved = await dex.approve("MCP-469");
    expect(approved.evidence.humanApproved).toBe(true);
    expect(approved.state).toBe("READY_TO_MERGE");

    const pr = approved.evidence.pr!;
    pr.headSha = "changed-after-approval";
    const stale = await dex.task("MCP-469");
    expect(stale.evidence.humanApproved).toBe(false);
    expect(stale.state).toBe("HUMAN_REVIEW");
  } finally {
    dex.close();
  }
});

test("approve refuses to record success without a bindable PR head SHA", async () => {
  const { root, home } = await createFixtureRepo();
  const dex = await Dex.open({ cwd: root, home, yes: true });
  try {
    await dex.init({ demo: true, name: "MCP Profile Hub" });
    await expect(dex.approve("MCP-503")).rejects.toMatchObject({ code: "APPROVAL_UNBOUND" });
  } finally {
    dex.close();
  }
});

test("re-review replaces prior acceptance findings instead of stacking them", async () => {
  const { root, home } = await createFixtureRepo();
  const dex = await Dex.open({ cwd: root, home, yes: true });
  try {
    await dex.init({ demo: true, name: "MCP Profile Hub" });
    await dex.start("MCP-482", { runtime: "stub", yes: true });
    await dex.review("MCP-482", { runtime: "stub" });
    const first = await dex.task("MCP-482");
    const firstAcceptance = first.evidence.findings.filter((finding) =>
      finding.title.startsWith("Acceptance:"),
    );
    expect(firstAcceptance.length).toBeGreaterThan(0);

    await dex.review("MCP-482", { runtime: "stub" });
    const second = await dex.task("MCP-482");
    const secondAcceptance = second.evidence.findings.filter((finding) =>
      finding.title.startsWith("Acceptance:"),
    );
    const open = secondAcceptance.filter((finding) => finding.status === "open");
    const fails = (second.evidence.acceptance ?? []).filter((check) => check.state === "fail");
    expect(open.length).toBe(fails.length);
    expect(
      secondAcceptance.filter((finding) => finding.status === "resolved").length,
    ).toBeGreaterThanOrEqual(firstAcceptance.length);
  } finally {
    dex.close();
  }
});

test("acceptance uses the latest test run per name", async () => {
  const { root, home } = await createFixtureRepo();
  const dex = await Dex.open({ cwd: root, home, yes: true });
  try {
    const project = await dex.init({ demo: true, name: "MCP Profile Hub" });
    const projectId = project.config.project.id;
    dex.db.insertTestRun({
      id: "run-old",
      projectId,
      workItemId: "MCP-482",
      name: "unit",
      command: "npm test",
      status: "failed",
      startedAt: "2026-01-01T00:00:00.000Z",
    });
    dex.db.insertTestRun({
      id: "run-new",
      projectId,
      workItemId: "MCP-482",
      name: "unit",
      command: "npm test",
      status: "passed",
      startedAt: "2026-01-02T00:00:00.000Z",
    });
    const snapshot = await dex.task("MCP-482");
    expect(snapshot.evidence.acceptance?.some((check) => check.state === "fail")).toBe(false);
  } finally {
    dex.close();
  }
});

test(
  "re-running review resolves prior acceptance findings",
  async () => {
    const { root, home } = await createFixtureRepo();
    const dex = await Dex.open({ cwd: root, home, yes: true });
    try {
      await dex.init({ demo: true, name: "MCP Profile Hub" });
      await dex.review("MCP-503", { runtime: "stub" });
      const missing = await dex.task("MCP-503");
      expect(
        missing.evidence.findings.some(
          (finding) =>
            finding.status === "open" && finding.title.includes("Ticket has explicit acceptance"),
        ),
      ).toBe(true);

      await dex.enrich("MCP-503", { apply: true, yes: true, runtime: "stub" });
      await dex.review("MCP-503", { runtime: "stub" });
      const after = await dex.task("MCP-503");
      expect(
        after.evidence.findings.some(
          (finding) =>
            finding.status === "open" && finding.title.includes("Ticket has explicit acceptance"),
        ),
      ).toBe(false);
    } finally {
      dex.close();
    }
  },
  { timeout: 20_000 },
);
