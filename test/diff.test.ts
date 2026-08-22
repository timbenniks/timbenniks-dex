import { expect, test } from "bun:test";
import { Dex } from "../src/dex";
import { demoDiff, diffLineIndex, formatDiff, parseUnifiedDiff, splitDiffFiles } from "../src/diff";
import { createFixtureRepo } from "./helpers";

test("demoDiff hunk counts match the patch body", () => {
  const raw = demoDiff(["src/profile/discovery.ts"], "Profile metadata endpoint");
  expect(raw).toContain("@@ -1,3 +1,4 @@");
  expect(parseUnifiedDiff(raw).filter((line) => line.kind === "add")).toHaveLength(2);
});

test("splitDiffFiles and finding jump stay bound to a file line", () => {
  const raw = `diff --git a/src/a.ts b/src/a.ts
--- a/src/a.ts
+++ b/src/a.ts
@@ -1,3 +1,4 @@
 keep
-old
+new
+also
diff --git a/src/b.ts b/src/b.ts
--- a/src/b.ts
+++ b/src/b.ts
@@ -10,1 +10,2 @@
 context
+added
`;
  const files = splitDiffFiles(raw);
  expect(files.map((file) => file.path)).toEqual(["src/a.ts", "src/b.ts"]);
  expect(diffLineIndex(raw, "src/a.ts", 2)).toBeGreaterThan(0);
  expect(formatDiff(raw, 50, diffLineIndex(raw, "src/a.ts", 2))).toContain("▶");
  expect(parseUnifiedDiff(files[1]!.raw).some((line) => line.kind === "add")).toBe(true);
});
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

test("parseUnifiedDiff keeps ---/+++ hunk content as del/add", () => {
  const parsed = parseUnifiedDiff(`diff --git a/README.md b/README.md
--- a/README.md
+++ b/README.md
@@ -1,3 +1,3 @@
 keep
--- markdown rule
+++ sql comment
 context
diff --git a/new.ts b/new.ts
--- /dev/null
+++ b/new.ts
@@ -0,0 +1 @@
+ok
`);
  expect(parsed.filter((line) => line.kind === "meta").map((line) => line.text)).toEqual([
    "diff --git a/README.md b/README.md",
    "--- a/README.md",
    "+++ b/README.md",
    "diff --git a/new.ts b/new.ts",
    "--- /dev/null",
    "+++ b/new.ts",
  ]);
  expect(
    parsed.some(
      (line) => line.kind === "del" && line.text === "--- markdown rule" && line.oldNo === 2,
    ),
  ).toBe(true);
  expect(
    parsed.some(
      (line) => line.kind === "add" && line.text === "+++ sql comment" && line.newNo === 2,
    ),
  ).toBe(true);
  expect(
    parsed.some(
      (line) =>
        line.kind === "ctx" && line.text === " context" && line.oldNo === 3 && line.newNo === 3,
    ),
  ).toBe(true);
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
