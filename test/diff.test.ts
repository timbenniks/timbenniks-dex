import { expect, test } from "bun:test";
import { Dex } from "../src/dex";
import { parseUnifiedDiff } from "../src/diff";
import { createFixtureRepo } from "./helpers";

test("parseUnifiedDiff assigns line numbers to additions and deletions", () => {
  const parsed = parseUnifiedDiff(`diff --git a/src/a.ts b/src/a.ts
--- a/src/a.ts
+++ b/src/a.ts
@@ -1,3 +1,4 @@
 keep
-old
+new
+also
`);
  expect(parsed.some((line) => line.kind === "del" && line.oldNo === 2)).toBe(true);
  expect(parsed.some((line) => line.kind === "add" && line.newNo === 2)).toBe(true);
});

test("parseUnifiedDiff treats --- and +++ inside hunks as content", () => {
  const parsed = parseUnifiedDiff(`diff --git a/README.md b/README.md
--- a/README.md
+++ b/README.md
@@ -1,4 +1,4 @@
 keep
---rule
+++plus
 ctx
`);
  const del = parsed.find((line) => line.kind === "del");
  const add = parsed.find((line) => line.kind === "add");
  expect(del).toEqual({ kind: "del", text: "---rule", oldNo: 2 });
  expect(add).toEqual({ kind: "add", text: "+++plus", newNo: 2 });
  expect(parsed.find((line) => line.kind === "ctx" && line.text === " ctx")).toMatchObject({
    oldNo: 3,
    newNo: 3,
  });
});

test("dex diff shows a numbered demo patch for MCP-469", async () => {
  const { root, home } = await createFixtureRepo();
  const dex = await Dex.open({ cwd: root, home, yes: true });
  try {
    await dex.init({ demo: true, name: "MCP Profile Hub" });
    const result = await dex.diff("MCP-469");
    expect(result.pr.number).toBe(1942);
    expect(result.raw).toContain("diff --git");
    expect(result.raw).toContain("src/profile");
  } finally {
    dex.close();
  }
});
