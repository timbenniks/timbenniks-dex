import { expect, test } from "bun:test";
import { runCommand } from "../src/process";

test("runCommand rejects on timeout by default", async () => {
  await expect(runCommand("sleep", ["2"], { timeoutMs: 50 })).rejects.toMatchObject({
    result: { exitCode: 124 },
  });
});

test("runCommand resolves timeout when reject is false", async () => {
  const result = await runCommand("sleep", ["2"], { timeoutMs: 50, reject: false });
  expect(result.exitCode).toBe(124);
});
