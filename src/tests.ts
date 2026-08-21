import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { LoadedProject } from "./config";
import { type DexDb, id, now } from "./db";
import { runCommand } from "./process";
import type { TestRunRecord } from "./types";

export class TestRunner {
  constructor(
    private readonly db: DexDb,
    private readonly logsDir: string,
  ) {}

  async run(project: LoadedProject, workItemId: string | undefined, cwd: string, names?: string[]) {
    const commands = project.config.tests.commands;
    const selected = names?.length ? names : Object.keys(commands);
    const runs: TestRunRecord[] = [];
    for (const name of selected) {
      const command = commands[name];
      if (!command) continue;
      runs.push(await this.execute(project.config.project.id, workItemId, cwd, name, command));
    }
    return runs;
  }

  private async execute(
    projectId: string,
    workItemId: string | undefined,
    cwd: string,
    name: string,
    command: string,
  ): Promise<TestRunRecord> {
    const startedAt = now();
    const result = await runCommand("bash", ["-lc", command], {
      cwd,
      reject: false,
      timeoutMs: 10 * 60_000,
    });
    const outputPath = join(this.logsDir, "tests", `${projectId}-${name}-${Date.now()}.log`);
    await mkdir(join(this.logsDir, "tests"), { recursive: true });
    await writeFile(outputPath, `${result.stdout}\n${result.stderr}\n`, "utf8");
    const run: TestRunRecord = {
      id: id(),
      projectId,
      workItemId,
      name,
      command,
      status: result.exitCode === 0 ? "passed" : "failed",
      exitCode: result.exitCode,
      durationMs: result.durationMs,
      startedAt,
      outputPath,
    };
    this.db.insertTestRun(run);
    return run;
  }
}
