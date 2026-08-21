import { ansi } from "./ansi";

export type DiffLine = {
  kind: "meta" | "hunk" | "add" | "del" | "ctx";
  text: string;
  oldNo?: number;
  newNo?: number;
};

export function parseUnifiedDiff(raw: string): DiffLine[] {
  const lines: DiffLine[] = [];
  let oldNo = 0;
  let newNo = 0;
  for (const text of raw.split(/\r?\n/)) {
    if (text.startsWith("@@")) {
      const match = text.match(/@@ -(\d+)(?:,\d+)? \+(\d+)/);
      oldNo = match ? Number(match[1]) : 0;
      newNo = match ? Number(match[2]) : 0;
      lines.push({ kind: "hunk", text });
      continue;
    }
    if (isGitDiffMeta(text)) {
      lines.push({ kind: "meta", text });
      continue;
    }
    if (text.startsWith("+")) {
      lines.push({ kind: "add", text, newNo });
      newNo += 1;
      continue;
    }
    if (text.startsWith("-")) {
      lines.push({ kind: "del", text, oldNo });
      oldNo += 1;
      continue;
    }
    if (text.startsWith("\\")) {
      lines.push({ kind: "meta", text });
      continue;
    }
    lines.push({ kind: "ctx", text, oldNo, newNo });
    oldNo += 1;
    newNo += 1;
  }
  return lines;
}

function isGitDiffMeta(text: string) {
  return (
    text.startsWith("diff ") ||
    text.startsWith("index ") ||
    text.startsWith("--- a/") ||
    text.startsWith("+++ b/") ||
    text.startsWith("--- /dev/null") ||
    text.startsWith("+++ /dev/null")
  );
}

export type DiffFile = { path: string; raw: string };

export function splitDiffFiles(raw: string): DiffFile[] {
  const files: DiffFile[] = [];
  let current: string[] = [];
  let path = "diff";
  for (const line of raw.split(/\r?\n/)) {
    if (line.startsWith("diff --git ")) {
      if (current.length) files.push({ path, raw: current.join("\n") });
      current = [line];
      const match = line.match(/ b\/(.+)$/);
      path = match?.[1] ?? "diff";
      continue;
    }
    if (line.startsWith("+++ b/")) path = line.slice(6).trim() || path;
    current.push(line);
  }
  if (current.length) files.push({ path, raw: current.join("\n") });
  return files;
}

export function diffLineIndex(raw: string, file?: string, line?: number) {
  if (line == null) return -1;
  const parsed = parseUnifiedDiff(raw);
  let currentFile = "";
  for (let index = 0; index < parsed.length; index++) {
    const row = parsed[index]!;
    if (row.kind === "meta" && row.text.startsWith("+++ b/"))
      currentFile = row.text.slice(6).trim();
    if (file && currentFile && currentFile !== file && !currentFile.endsWith(file)) continue;
    if ((row.kind === "add" || row.kind === "ctx") && row.newNo === line) return index;
    if (row.kind === "del" && row.oldNo === line) return index;
  }
  return -1;
}

export function formatDiff(raw: string, maxLines = 200, highlightIndex?: number) {
  const parsed = parseUnifiedDiff(raw).slice(0, maxLines);
  return parsed
    .map((line, index) => {
      const marker = highlightIndex === index ? "▶" : " ";
      const nums =
        line.kind === "add" || line.kind === "del" || line.kind === "ctx"
          ? `${String(line.oldNo ?? "").padStart(4)} ${String(line.newNo ?? "").padStart(4)} `
          : "          ";
      const body = `${marker}${nums}${line.text}`;
      if (line.kind === "add") return ansi.green(body);
      if (line.kind === "del") return ansi.red(body);
      if (line.kind === "hunk") return ansi.cyan(`${marker}${line.text}`);
      if (line.kind === "meta") return ansi.dim(`${marker}${line.text}`);
      return body;
    })
    .join("\n");
}

export function filetypeFromPath(path: string) {
  if (/\.tsx?$/.test(path)) return "typescript";
  if (/\.jsx?$/.test(path)) return "javascript";
  if (/\.md$/.test(path)) return "markdown";
  if (/\.json$/.test(path)) return "json";
  if (/\.ya?ml$/.test(path)) return "yaml";
  return undefined;
}

export function demoDiff(files: string[], title: string) {
  const chunks = files.map((file) => {
    return [
      `diff --git a/${file} b/${file}`,
      `--- a/${file}`,
      `+++ b/${file}`,
      "@@ -1,3 +1,6 @@",
      ` export function handle() {`,
      `-  return null`,
      `+  // ${title}`,
      `+  return { ok: true }`,
      ` }`,
    ].join("\n");
  });
  return chunks.join("\n");
}
