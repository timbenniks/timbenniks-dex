import { expect, test } from "bun:test";
import { Dex } from "../src/dex";
import { extractAcceptanceCriteria, proposeEnrichment } from "../src/enrich";
import { createFixtureRepo } from "./helpers";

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
