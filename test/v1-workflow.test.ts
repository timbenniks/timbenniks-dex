import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { writeYaml } from "../src/config";
import { Dex } from "../src/dex";
import { buildChangeStack } from "../src/stack";
import { createFixtureRepo } from "./helpers";

test("change stack groups files into reviewable layers", () => {
  const stack = buildChangeStack(
    [
      "src/profile/types.ts",
      "src/profile/discovery.ts",
      "src/cli.ts",
      "test/profile.test.ts",
      ".dex/project.yaml",
      "README.md",
    ],
    1942,
  );
  expect(stack.prNumber).toBe(1942);
  const names = stack.cohorts.flatMap((cohort) => cohort.layers.map((layer) => layer.name));
  expect(names).toContain("Contracts and types");
  expect(names).toContain("Implementation");
  expect(names).toContain("Tests");
});

test("ACP stub runtime records a completed session", async () => {
  const { root, home } = await createFixtureRepo();
  const dex = await Dex.open({ cwd: root, home, yes: true });
  try {
    await dex.init({ demo: true, name: "MCP Profile Hub" });
    const previous = process.env.DEX_ACP_STUB;
    process.env.DEX_ACP_STUB = "1";
    try {
      const started = await dex.start("MCP-482", { runtime: "acp", yes: true });
      expect(started.session.runtime).toBe("acp");
      expect(started.session.status).toBe("completed");
      expect(existsSync(join(started.worktree.path, ".dex", "acp.json"))).toBe(true);
    } finally {
      if (previous === undefined) delete process.env.DEX_ACP_STUB;
      else process.env.DEX_ACP_STUB = previous;
    }
  } finally {
    dex.close();
  }
});

test("merge after approval closes the PR and the Jira ticket", async () => {
  const { root, home } = await createFixtureRepo();
  const dex = await Dex.open({ cwd: root, home, yes: true });
  try {
    await dex.init({ demo: true, name: "MCP Profile Hub" });
    await dex.fix("MCP-469", { runtime: "stub", yes: true });
    const afterFix = await dex.task("MCP-469");
    expect(afterFix.evidence.pr?.files).toContain("src/profile/discovery.ts");
    await dex.approve("MCP-469");
    const merged = await dex.merge();
    expect(merged.evidence.workItem.id).toBe("MCP-469");
    expect(merged.evidence.pr?.state).toBe("merged");
    expect(merged.state).toBe("DONE");
    expect(merged.evidence.workItem.status).toBe("Done");
    expect(merged.evidence.changeStack?.cohorts.length).toBeGreaterThan(0);
  } finally {
    dex.close();
  }
});

test("merge honors disabled and ask permissions", async () => {
  const { root, home } = await createFixtureRepo();
  const dex = await Dex.open({ cwd: root, home, yes: false });
  try {
    const project = await dex.init({ demo: true, name: "MCP Profile Hub" });
    await dex.fix("MCP-469", { runtime: "stub", yes: true });
    await dex.approve("MCP-469");
    const workflowPath = join(root, ".dex", "workflow.yaml");
    await writeYaml(workflowPath, {
      ...project.workflow,
      permissions: { ...project.workflow.permissions, merge_pr: "disabled" },
    });
    await expect(dex.merge("MCP-469")).rejects.toMatchObject({ code: "PERMISSION_DISABLED" });
    await writeYaml(workflowPath, {
      ...project.workflow,
      permissions: { ...project.workflow.permissions, merge_pr: "ask" },
    });
    await expect(dex.merge("MCP-469")).rejects.toMatchObject({ code: "PERMISSION_ASK" });
    const merged = await dex.merge("MCP-469", { yes: true });
    expect(merged.evidence.pr?.state).toBe("merged");
  } finally {
    dex.close();
  }
});
