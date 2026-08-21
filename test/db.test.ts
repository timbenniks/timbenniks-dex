import { expect, test } from "bun:test";
import { join } from "node:path";
import { openDb } from "../src/db";
import { tempDir } from "./helpers";

test("migrations create the core tables", async () => {
  const home = await tempDir("dex-db");
  const db = await openDb(join(home, "dex.db"));
  try {
    const tables = db.sqlite
      .query<{ name: string }, []>(
        "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
      )
      .all()
      .map((row) => row.name);
    for (const name of [
      "projects",
      "work_items",
      "worktrees",
      "agent_runs",
      "pull_requests",
      "review_findings",
      "test_runs",
      "events",
      "schema_migrations",
    ]) {
      expect(tables).toContain(name);
    }
    const version = db.sqlite
      .query<{ version: number }, []>("SELECT MAX(version) as version FROM schema_migrations")
      .get();
    expect(version?.version).toBeGreaterThan(0);
  } finally {
    db.close();
  }
});
