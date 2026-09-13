const enabled = process.env.NO_COLOR == null && process.stdout.isTTY;

function wrap(code: string) {
  return (value: string) => (enabled ? `\u001b[${code}m${value}\u001b[0m` : value);
}

export const ansi = {
  bold: wrap("1"),
  dim: wrap("2"),
  red: wrap("31"),
  green: wrap("32"),
};

export function symbol(kind: "ok" | "fail" | "skip") {
  switch (kind) {
    case "ok":
      return ansi.green("✓");
    case "fail":
      return ansi.red("✗");
    case "skip":
      return ansi.dim("○");
  }
}
