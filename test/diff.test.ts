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
