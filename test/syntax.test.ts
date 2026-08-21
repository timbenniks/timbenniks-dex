import { expect, test } from "bun:test";
import { filetypeFromPath, syntaxStylesForTheme } from "../src/syntax";

const palette = {
  fg: "#e7ecf3",
  muted: "#8b98a5",
  accent: "#7aa2f7",
  warn: "#e0af68",
  ok: "#9ece6a",
  fail: "#f7768e",
};

test("filetypeFromPath uses OpenTUI language ids", () => {
  expect(filetypeFromPath("src/a.ts")).toBe("typescript");
  expect(filetypeFromPath("src/Button.tsx")).toBe("typescriptreact");
  expect(filetypeFromPath("src/app.js")).toBe("javascript");
  expect(filetypeFromPath("src/app.jsx")).toBe("javascriptreact");
  expect(filetypeFromPath("README.md")).toBe("markdown");
  expect(filetypeFromPath("main.zig")).toBe("zig");
});

test("syntaxStylesForTheme covers tree-sitter capture bases", () => {
  const styles = syntaxStylesForTheme(palette);
  expect(styles.default.fg).toBe(palette.fg);
  expect(styles.keyword.fg).toBe(palette.accent);
  expect(styles.keyword.bold).toBe(true);
  expect(styles.comment.italic).toBe(true);
  expect(styles.string.fg).toBe(palette.ok);
  expect(Object.keys(styles)).toEqual(
    expect.arrayContaining(["keyword", "string", "comment", "function", "type", "default"]),
  );
});
