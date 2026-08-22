import { spawn } from "node:child_process";

export type CommandResult = {
  command: string;
  args: string[];
  cwd: string;
  stdout: string;
  stderr: string;
  exitCode: number;
  durationMs: number;
};

export type RunOptions = {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  input?: string;
  reject?: boolean;
};

export async function runCommand(
  command: string,
  args: string[] = [],
  options: RunOptions = {},
): Promise<CommandResult> {
  const cwd = options.cwd ?? process.cwd();
  const started = Date.now();

  return await new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      env: { ...process.env, ...options.env },
      stdio: ["pipe", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    let settled = false;

    const timer =
      options.timeoutMs != null
        ? setTimeout(() => {
            child.kill("SIGKILL");
            if (settled) return;
            settled = true;
            const result: CommandResult = {
              command,
              args,
              cwd,
              stdout,
              stderr: stderr || "timed out",
              exitCode: 124,
              durationMs: Date.now() - started,
            };
            if (options.reject === false) {
              resolve(result);
              return;
            }
            const error = new Error(
              `${command} ${args.join(" ")} timed out after ${options.timeoutMs}ms`,
            );
            Object.assign(error, { result });
            reject(error);
          }, options.timeoutMs)
        : undefined;

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });

    if (options.input) {
      child.stdin.write(options.input);
    }
    child.stdin.end();

    child.on("error", (error) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (options.reject === false) {
        resolve({
          command,
          args,
          cwd,
          stdout,
          stderr: stderr || String(error),
          exitCode: 127,
          durationMs: Date.now() - started,
        });
        return;
      }
      reject(error);
    });

    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      const result: CommandResult = {
        command,
        args,
        cwd,
        stdout: stdout.trimEnd(),
        stderr: stderr.trimEnd(),
        exitCode: code ?? 1,
        durationMs: Date.now() - started,
      };
      if (options.reject !== false && result.exitCode !== 0) {
        const error = new Error(
          `${command} ${args.join(" ")} failed (${result.exitCode}): ${result.stderr || result.stdout}`,
        );
        Object.assign(error, { result });
        reject(error);
        return;
      }
      resolve(result);
    });
  });
}

export async function runInteractive(
  command: string,
  args: string[] = [],
  options: { cwd?: string; env?: NodeJS.ProcessEnv } = {},
): Promise<number> {
  const cwd = options.cwd ?? process.cwd();
  return await new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      env: { ...process.env, ...options.env },
      stdio: "inherit",
    });
    child.on("error", reject);
    child.on("close", (code) => resolve(code ?? 1));
  });
}

export async function which(command: string): Promise<string | null> {
  const result = await runCommand("bash", ["-lc", `command -v ${command}`], { reject: false });
  if (result.exitCode !== 0 || !result.stdout.trim()) return null;
  return result.stdout.trim();
}
