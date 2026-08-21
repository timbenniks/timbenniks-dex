const enabled = process.env.NO_COLOR == null && process.stdout.isTTY;

function wrap(code: string) {
  return (value: string) => (enabled ? `\u001b[${code}m${value}\u001b[0m` : value);
}

export const ansi = {
  bold: wrap("1"),
  dim: wrap("2"),
  italic: wrap("3"),
  underline: wrap("4"),
  red: wrap("31"),
  green: wrap("32"),
  yellow: wrap("33"),
  blue: wrap("34"),
  magenta: wrap("35"),
  cyan: wrap("36"),
  white: wrap("37"),
  gray: wrap("90"),
};

export function symbol(kind: "ok" | "warn" | "fail" | "info" | "skip" | "active" | "wait") {
  switch (kind) {
    case "ok":
      return ansi.green("✓");
    case "warn":
      return ansi.yellow("⚠");
    case "fail":
      return ansi.red("✗");
    case "active":
      return ansi.cyan("●");
    case "wait":
      return ansi.yellow("◐");
    case "skip":
      return ansi.dim("○");
    default:
      return ansi.blue("•");
  }
}

export function pad(value: string, width: number) {
  if (value.length >= width) return value.slice(0, width);
  return value + " ".repeat(width - value.length);
}
