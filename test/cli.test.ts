import { expect, test } from "bun:test";
import { join } from "node:path";
import { createFixtureRepo } from "./helpers";

const cli = join(import.meta.dir, "../src/cli.ts");

async function dex(home: string, cwd: string, args: string[]) {
  const result = Bun.spawnSync(["bun", cli, ...args], {
    cwd,
    env: { ...process.env, DEX_HOME: home, DEX_NO_TUI: "1", DEX_YES: "1" },
    stdout: "pipe",
    stderr: "pipe",
  });
  return {
    code: result.exitCode,
    stdout: result.stdout.toString(),
    stderr: result.stderr.toString(),
  };
}

test("dex --version and doctor run", async () => {
  const { root, home } = await createFixtureRepo();
  const version = await dex(home, root, ["--version"]);
  expect(version.code).toBe(0);
  expect(version.stdout).toContain("0.1.0");

  const doctor = await dex(home, root, ["doctor"]);
  expect(doctor.code).toBe(0);
  expect(doctor.stdout).toContain("Dex doctor");
  expect(doctor.stdout).toContain("git");
});

test(
  "dex init --demo then tasks/status/next",
  async () => {
    const { root, home } = await createFixtureRepo();
    const init = await dex(home, root, ["init", "--demo", "--name", "MCP Profile Hub"]);
    expect(init.code).toBe(0);
    expect(init.stdout).toContain("Dex is ready");

    const tasks = await dex(home, root, ["tasks"]);
    expect(tasks.code).toBe(0);
    expect(tasks.stdout).toContain("MCP-482");
    expect(tasks.stdout).toContain("MCP-469");

    const start = await dex(home, root, ["start", "MCP-482", "--runtime", "stub", "--yes"]);
    expect(start.code).toBe(0);
    expect(start.stdout).toContain("worktree");

    const status = await dex(home, root, ["status", "MCP-482"]);
    expect(status.code).toBe(0);
    expect(status.stdout).toContain("MCP-482");
    expect(status.stdout.toLowerCase()).toContain("pr");

    const next = await dex(home, root, ["next"]);
    expect(next.code).toBe(0);
    expect(next.stdout).toContain("Best next action");
  },
  { timeout: 20_000 },
);
