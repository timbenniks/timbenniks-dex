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
  let inHunk = false;
  for (const text of raw.split(/\r?\n/)) {
    if (text.startsWith("@@")) {
      const match = text.match(/@@ -(\d+)(?:,\d+)? \+(\d+)/);
      oldNo = match ? Number(match[1]) : 0;
      newNo = match ? Number(match[2]) : 0;
      inHunk = true;
      lines.push({ kind: "hunk", text });
      continue;
    }
    if (
      text.startsWith("diff ") ||
      text.startsWith("index ") ||
      (!inHunk && (text.startsWith("---") || text.startsWith("+++")))
    ) {
      inHunk = false;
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

export function formatDiff(raw: string, maxLines = 200) {
  const parsed = parseUnifiedDiff(raw).slice(0, maxLines);
  return parsed
    .map((line) => {
      const nums =
        line.kind === "add" || line.kind === "del" || line.kind === "ctx"
          ? `${String(line.oldNo ?? "").padStart(4)} ${String(line.newNo ?? "").padStart(4)} `
          : "          ";
      if (line.kind === "add") return ansi.green(`${nums}${line.text}`);
      if (line.kind === "del") return ansi.red(`${nums}${line.text}`);
      if (line.kind === "hunk") return ansi.cyan(line.text);
      if (line.kind === "meta") return ansi.dim(line.text);
      return `${nums}${line.text}`;
    })
    .join("\n");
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
