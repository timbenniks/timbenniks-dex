import { appendFile, mkdir } from "node:fs/promises";
import { join } from "node:path";

export type LogLevel = "debug" | "info" | "warn" | "error";

export class Logger {
  constructor(
    private readonly dir: string,
    private readonly level: LogLevel = process.env.DEX_DEBUG ? "debug" : "info",
  ) {}

  private rank(level: LogLevel) {
    return { debug: 10, info: 20, warn: 30, error: 40 }[level];
  }

  async write(level: LogLevel, message: string, extra?: unknown) {
    if (this.rank(level) < this.rank(this.level)) return;
    await mkdir(this.dir, { recursive: true });
    const line = JSON.stringify({
      ts: new Date().toISOString(),
      level,
      message: sanitize(message),
      extra: extra ? sanitizeUnknown(extra) : undefined,
    });
    await appendFile(join(this.dir, "dex.log"), `${line}\n`, "utf8");
  }

  debug(message: string, extra?: unknown) {
    return this.write("debug", message, extra);
  }

  info(message: string, extra?: unknown) {
    return this.write("info", message, extra);
  }

  warn(message: string, extra?: unknown) {
    return this.write("warn", message, extra);
  }

  error(message: string, extra?: unknown) {
    return this.write("error", message, extra);
  }
}

const secretPattern = /(token|secret|password|authorization|api[_-]?key)/i;

function sanitize(value: string) {
  return value.replace(/(Bearer\s+)[^\s]+/gi, "$1[redacted]");
}

function sanitizeUnknown(value: unknown): unknown {
  if (typeof value === "string") return sanitize(value);
  if (Array.isArray(value)) return value.map(sanitizeUnknown);
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).map(([key, item]) => [
      key,
      secretPattern.test(key) ? "[redacted]" : sanitizeUnknown(item),
    ]);
    return Object.fromEntries(entries);
  }
  return value;
}
