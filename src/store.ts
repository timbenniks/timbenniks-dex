import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

import type { Run } from "./domain";

export interface StoreData {
  version: number;
  runs: Run[];
}

const EMPTY: StoreData = { version: 1, runs: [] };

/**
 * Resolves the local-first store location. Honors `DEX_HOME` (used by tests and
 * for portable, project-scoped state) and otherwise follows the XDG data dir.
 */
export function storePath(): string {
  const override = process.env.DEX_HOME;
  const base =
    override ??
    join(
      process.env.XDG_DATA_HOME ?? join(homedir(), ".local", "share"),
      "timbenniks-dex",
    );
  return join(base, "store.json");
}

/** Tiny JSON-backed store. Local-first: all state lives in a single file. */
export class Store {
  constructor(private readonly path: string = storePath()) {}

  read(): StoreData {
    if (!existsSync(this.path)) {
      return structuredClone(EMPTY);
    }
    let parsed: StoreData;
    try {
      parsed = JSON.parse(readFileSync(this.path, "utf8")) as StoreData;
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`Corrupt store at ${this.path}: ${detail}`);
    }
    return { version: parsed.version ?? 1, runs: parsed.runs ?? [] };
  }

  write(data: StoreData): void {
    mkdirSync(dirname(this.path), { recursive: true });
    const payload = `${JSON.stringify(data, null, 2)}\n`;
    const tmp = `${this.path}.${process.pid}.tmp`;
    writeFileSync(tmp, payload, "utf8");
    renameSync(tmp, this.path);
  }
}
