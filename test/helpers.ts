import { execFileSync, spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach } from "vitest";
import { Dex } from "../src/dex.ts";
import { applySetup, type SetupInput } from "../src/setup.ts";

const fixtures: string[] = [];

afterEach(async () => {
  for (const dir of fixtures.splice(0)) await rm(dir, { recursive: true, force: true });
});

export async function tempDir(prefix = "dex") {
  const dir = await mkdtemp(join(tmpdir(), `${prefix}-`));
  fixtures.push(dir);
  return dir;
}

/** An empty git repo plus an isolated DEX_HOME. */
export async function createFixtureRepo() {
  const root = await tempDir("dex-repo");
  const home = await tempDir("dex-home");
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: root });
  return { root, home };
}

/** A repo with the demo board already set up. Caller closes `dex`. */
export async function demoProject(input: Partial<SetupInput> = {}) {
  const { root, home } = await createFixtureRepo();
  const dex = await Dex.open({ cwd: root, home });
  const project = await applySetup(dex, { name: "MCP Profile Hub", demo: true, ...input });
  return { root, home, dex, project };
}

export const CLI = join(import.meta.dirname, "../src/cli.ts");

/** Run the CLI as a child process, the way users and agents do. */
export function runCli(home: string, cwd: string, args: string[]) {
  const result = spawnSync(process.execPath, [CLI, ...args], {
    cwd,
    env: { ...process.env, DEX_HOME: home, NO_COLOR: "1", CI: "true" },
    encoding: "utf8",
  });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}
