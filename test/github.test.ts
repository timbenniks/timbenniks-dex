import { expect, test } from "bun:test";
import { chmod, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DexError } from "../src/errors";
import { GithubProvider } from "../src/github";
import { tempDir } from "./helpers";

test("GithubProvider.diffPullRequest surfaces gh failures", async () => {
  const bin = await tempDir("dex-gh");
  await writeFile(join(bin, "gh"), "#!/bin/sh\necho 'auth required' >&2\nexit 1\n");
  await chmod(join(bin, "gh"), 0o755);
  const previous = process.env.PATH;
  process.env.PATH = `${bin}:${previous ?? ""}`;
  try {
    const provider = new GithubProvider("owner/repo");
    let caught: unknown;
    try {
      await provider.diffPullRequest(42);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(DexError);
    expect((caught as DexError).code).toBe("GITHUB_GH");
  } finally {
    process.env.PATH = previous;
  }
});
