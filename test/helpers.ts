import { afterEach } from "bun:test";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { runCommand } from "../src/process";

const fixtures: string[] = [];

afterEach(async () => {
  for (const dir of fixtures.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

export async function tempDir(prefix = "dex") {
  const dir = join("/tmp", `${prefix}-${crypto.randomUUID()}`);
  await mkdir(dir, { recursive: true });
  fixtures.push(dir);
  return dir;
}

export async function createFixtureRepo() {
  const root = await tempDir("dex-repo");
  const home = await tempDir("dex-home");
  await writeFile(
    join(root, "package.json"),
    JSON.stringify(
      {
        name: "mcp-profile-hub",
        private: true,
        scripts: {
          lint: "echo lint ok",
          typecheck: "echo types ok",
          test: "echo 184/184",
          "test:e2e": "echo e2e 17/17",
        },
      },
      null,
      2,
    ),
  );
  await writeFile(join(root, "README.md"), "# fixture\n");
  await runCommand("git", ["init", "-b", "main"], { cwd: root, timeoutMs: 10_000 });
  await runCommand("git", ["config", "user.email", "dex@test"], { cwd: root, timeoutMs: 5_000 });
  await runCommand("git", ["config", "user.name", "Dex Test"], { cwd: root, timeoutMs: 5_000 });
  await runCommand("git", ["config", "commit.gpgsign", "false"], { cwd: root, timeoutMs: 5_000 });
  await runCommand("git", ["add", "-A"], { cwd: root, timeoutMs: 5_000 });
  await runCommand("git", ["-c", "commit.gpgsign=false", "commit", "-m", "init"], {
    cwd: root,
    env: { GIT_TERMINAL_PROMPT: "0" },
    timeoutMs: 10_000,
  });
  return { root, home };
}
