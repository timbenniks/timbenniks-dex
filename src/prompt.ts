import type { Readable, Writable } from "node:stream";
import { DexError } from "./errors.ts";

/** Streams the prompts read and write. Tests swap these for in-memory streams. */
export type PromptIO = { input?: Readable; output?: Writable };

let io: PromptIO = {};

export function configurePrompts(next: PromptIO) {
  io = next;
}

export function promptIO() {
  return io;
}

/** Prompts are for humans on a TTY. Flags, --json, --yes, DEX_YES=1, and CI all skip them. */
export function canPrompt(flags?: { yes?: boolean; json?: boolean }) {
  if (flags?.yes || flags?.json) return false;
  if (process.env.DEX_YES === "1" || process.env.CI === "true") return false;
  if (io.input && io.output) return true;
  return Boolean(process.stdin.isTTY && process.stdout.isTTY);
}

export async function askText(message: string, initial?: string) {
  const prompts = await import("@clack/prompts");
  const value = await prompts.text({
    ...io,
    message,
    initialValue: initial,
    placeholder: initial,
  });
  if (prompts.isCancel(value)) throw cancelled();
  return String(value).trim();
}

export async function askSelect(message: string, options: Array<{ value: string; label: string }>) {
  const prompts = await import("@clack/prompts");
  const value = await prompts.select({ ...io, message, options });
  if (prompts.isCancel(value)) throw cancelled();
  return String(value);
}

export async function askConfirm(message: string, initial = false) {
  const prompts = await import("@clack/prompts");
  const value = await prompts.confirm({ ...io, message, initialValue: initial });
  if (prompts.isCancel(value)) throw cancelled();
  return Boolean(value);
}

function cancelled() {
  return new DexError("Cancelled.", { hint: "Pass flags to skip prompts. See `dex help`." });
}
