import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { DexError } from "./errors";
import { runCommand } from "./process";

export type GitStatus = {
  root: string;
  branch: string;
  dirty: boolean;
  ahead: number;
  behind: number;
  remotes: string[];
  defaultBranch: string;
};

export class GitCli {
  constructor(private readonly cwd: string) {}

  async root() {
    const result = await runCommand("git", ["rev-parse", "--show-toplevel"], {
      cwd: this.cwd,
      reject: false,
    });
    if (result.exitCode !== 0) {
      throw new DexError("Not a git repository.", {
        code: "GIT_NOT_A_REPO",
        hint: `Run this from a git checkout, or pass a project root. (${this.cwd})`,
      });
    }
    return result.stdout.trim();
  }

  async status(): Promise<GitStatus> {
    const root = await this.root();
    const branch = await this.currentBranch(root);
    const porcelain = await runCommand("git", ["status", "--porcelain"], { cwd: root });
    const remotes = (await runCommand("git", ["remote"], { cwd: root, reject: false })).stdout
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    const defaultBranch = await this.detectDefaultBranch(root);
    const aheadBehind = await this.aheadBehind(root, branch);
    return {
      root,
      branch,
      dirty: porcelain.stdout.trim().length > 0,
      ahead: aheadBehind.ahead,
      behind: aheadBehind.behind,
      remotes,
      defaultBranch,
    };
  }

  async currentBranch(cwd = this.cwd) {
    const result = await runCommand("git", ["rev-parse", "--abbrev-ref", "HEAD"], {
      cwd,
      reject: false,
    });
    return result.stdout.trim() || "HEAD";
  }

  async headSha(cwd = this.cwd) {
    const result = await runCommand("git", ["rev-parse", "HEAD"], { cwd, reject: false });
    if (result.exitCode !== 0) return undefined;
    return result.stdout.trim() || undefined;
  }

  async changedFiles(base = "main", cwd = this.cwd) {
    const result = await runCommand("git", ["--no-pager", "diff", "--name-only", base, "HEAD"], {
      cwd,
      reject: false,
      timeoutMs: 1500,
      env: { ...process.env, GIT_PAGER: "cat", GIT_OPTIONAL_LOCKS: "0" },
    });
    if (result.exitCode !== 0) return [];
    return result.stdout
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
  }

  async detectDefaultBranch(cwd = this.cwd) {
    const symbolic = await runCommand("git", ["symbolic-ref", "refs/remotes/origin/HEAD"], {
      cwd,
      reject: false,
    });
    if (symbolic.exitCode === 0 && symbolic.stdout.includes("/")) {
      return symbolic.stdout.trim().split("/").pop() || "main";
    }
    for (const name of ["main", "master"]) {
      const probe = await runCommand(
        "git",
        ["show-ref", "--verify", "--quiet", `refs/heads/${name}`],
        {
          cwd,
          reject: false,
        },
      );
      if (probe.exitCode === 0) return name;
    }
    return "main";
  }

  async aheadBehind(cwd: string, branch: string) {
    const result = await runCommand(
      "git",
      ["rev-list", "--left-right", "--count", `origin/${branch}...${branch}`],
      { cwd, reject: false },
    );
    if (result.exitCode !== 0) return { ahead: 0, behind: 0 };
    const [behind, ahead] = result.stdout.trim().split(/\s+/).map(Number);
    return { ahead: ahead || 0, behind: behind || 0 };
  }

  async branchExists(name: string, cwd = this.cwd) {
    const result = await runCommand(
      "git",
      ["show-ref", "--verify", "--quiet", `refs/heads/${name}`],
      {
        cwd,
        reject: false,
      },
    );
    return result.exitCode === 0;
  }

  async createBranch(name: string, base: string, cwd = this.cwd) {
    await runCommand("git", ["branch", name, base], { cwd });
  }

  async addWorktree(path: string, branch: string, cwd = this.cwd) {
    await runCommand("git", ["worktree", "add", path, branch], { cwd });
  }

  async removeWorktree(path: string, cwd = this.cwd) {
    await runCommand("git", ["worktree", "remove", "--force", path], { cwd, reject: false });
  }

  async listWorktrees(cwd = this.cwd) {
    const result = await runCommand("git", ["worktree", "list", "--porcelain"], {
      cwd,
      reject: false,
    });
    if (result.exitCode !== 0) return [];
    const trees: Array<{ path: string; branch?: string }> = [];
    let current: { path: string; branch?: string } | undefined;
    for (const line of result.stdout.split("\n")) {
      if (line.startsWith("worktree ")) {
        current = { path: line.slice(9) };
        trees.push(current);
      } else if (line.startsWith("branch ") && current) {
        current.branch = line.slice(7).replace("refs/heads/", "");
      }
    }
    return trees;
  }

  async commitAll(message: string, cwd = this.cwd) {
    await runCommand("git", ["add", "-A"], { cwd });
    const porcelain = await runCommand("git", ["status", "--porcelain"], { cwd });
    if (!porcelain.stdout.trim()) return false;
    await runCommand("git", ["-c", "commit.gpgsign=false", "commit", "-m", message], {
      cwd,
      timeoutMs: 5000,
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: process.env.GIT_AUTHOR_NAME ?? "Dex",
        GIT_AUTHOR_EMAIL: process.env.GIT_AUTHOR_EMAIL ?? "dex@local",
        GIT_COMMITTER_NAME: process.env.GIT_COMMITTER_NAME ?? "Dex",
        GIT_COMMITTER_EMAIL: process.env.GIT_COMMITTER_EMAIL ?? "dex@local",
        GIT_TERMINAL_PROMPT: "0",
        GIT_OPTIONAL_LOCKS: "0",
      },
    });
    return true;
  }

  async push(remote: string, branch: string, cwd = this.cwd) {
    await runCommand("git", ["push", "-u", remote, branch], { cwd });
  }

  async githubRepo(cwd = this.cwd) {
    const result = await runCommand("git", ["remote", "get-url", "origin"], { cwd, reject: false });
    if (result.exitCode !== 0) return undefined;
    return parseGithubRepo(result.stdout.trim());
  }
}

export function parseGithubRepo(url: string) {
  const ssh = url.match(/github\.com[:/](.+?)(?:\.git)?$/);
  return ssh?.[1]?.replace(/\.git$/, "");
}

export function slug(value: string) {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "task"
  );
}

export function branchName(taskId: string, title: string) {
  return `dex/${taskId}-${slug(title)}`;
}

export function findGitRoot(start: string) {
  let current = resolve(start);
  while (true) {
    if (existsSync(resolve(current, ".git")) || existsSync(resolve(current, ".dex"))) {
      return current;
    }
    const parent = resolve(current, "..");
    if (parent === current) return undefined;
    current = parent;
  }
}
