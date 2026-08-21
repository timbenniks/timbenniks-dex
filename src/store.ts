import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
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
    try {
      const parsed = JSON.parse(readFileSync(this.path, "utf8")) as StoreData;
      return { version: parsed.version ?? 1, runs: parsed.runs ?? [] };
    } catch {
      return structuredClone(EMPTY);
    }
  }

  write(data: StoreData): void {
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileSync(this.path, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  }
}
