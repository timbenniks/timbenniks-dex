import { expect, test } from "bun:test";
import { Dex } from "../src/dex";
import { extractAcceptanceCriteria, proposeEnrichment, verifyAcceptance } from "../src/enrich";
import { createFixtureRepo } from "./helpers";

test("verifyAcceptance scores implementation evidence, not ticket text", () => {
  const item = {
    id: "MCP-503",
    provider: "demo",
    title: "Audit log redaction",
    description: `Acceptance criteria
- Secrets are redacted from MCP audit logs
- Existing log volume remains unchanged
`,
    status: "To Do",
    statusGroup: "ready" as const,
    labels: [],
  };
  const fromTicket = verifyAcceptance({ item, testsPassed: false });
  expect(fromTicket.every((check) => check.state === "fail")).toBe(true);

  const fromImpl = verifyAcceptance({
    item,
    testsPassed: true,
    prBody: "Secrets are redacted from MCP audit logs.",
    implementationText: "Existing log volume remains unchanged in src/logging.",
  });
  expect(fromImpl.every((check) => check.state === "pass")).toBe(true);
});

test("extractAcceptanceCriteria reads body bullets after prefix stripping", () => {
  expect(
    extractAcceptanceCriteria({
      id: "MCP-491",
      provider: "demo",
      title: "OAuth errors",
      description: `Surface OAuth error states.

- Invalid tokens return a structured error
- Refresh failures stay backwards compatible
`,
      status: "In Progress",
      statusGroup: "active",
      labels: [],
    }),
  ).toEqual([
    "Invalid tokens return a structured error",
    "Refresh failures stay backwards compatible",
  ]);
});

test("applied enrichment headings round-trip relevant areas", () => {
  const first = proposeEnrichment({
    id: "MCP-503",
    provider: "demo",
    title: "Audit log redaction",
    description: "Redact secrets from MCP audit logs.",
    status: "To Do",
    statusGroup: "ready",
    labels: [],
  });
  expect(first.description).toContain("Relevant repository areas");
  const second = proposeEnrichment({
    id: "MCP-503",
    provider: "demo",
    title: "Audit log redaction",
    description: first.description,
    status: "To Do",
    statusGroup: "ready",
    labels: [],
  });
  expect(second.relevantAreas).toEqual(first.relevantAreas);
  expect(second.technicalContext).not.toContain("src/logging");
});

test("enrichment fills missing acceptance criteria", () => {
  const proposal = proposeEnrichment({
    id: "MCP-503",
    provider: "demo",
    title: "Audit log redaction",
    description: "Redact secrets from MCP audit logs.",
    status: "To Do",
    statusGroup: "ready",
    labels: [],
  });
  expect(proposal.acceptanceCriteria.length).toBeGreaterThan(1);
  expect(proposal.description).toContain("Acceptance criteria");
  expect(
    extractAcceptanceCriteria({
      id: "MCP-503",
      provider: "demo",
      title: "Audit log redaction",
      description: proposal.description,
      status: "To Do",
      statusGroup: "ready",
      labels: [],
    }).length,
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
    expect(result.proposal.acceptanceCriteria.length).toBeGreaterThan(0);
    expect(result.after?.score ?? 0).toBeGreaterThan(before.score);
    const item = await (await dex.work(result.project)).getWorkItem("MCP-503");
    expect(item.description).toContain("Acceptance criteria");
  } finally {
    dex.close();
  }
});

test("approve moves a green PR into READY_TO_MERGE", async () => {
  const { root, home } = await createFixtureRepo();
  const dex = await Dex.open({ cwd: root, home, yes: true });
  try {
    await dex.init({ demo: true, name: "MCP Profile Hub" });
    await dex.fix("MCP-469", { runtime: "stub", yes: true });
    const waiting = await dex.task("MCP-469");
    expect(waiting.state).toBe("HUMAN_REVIEW");
    const approved = await dex.approve("MCP-469");
    expect(approved.evidence.humanApproved).toBe(true);
    expect(approved.state).toBe("READY_TO_MERGE");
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

test("re-running review resolves prior acceptance findings", async () => {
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
});
