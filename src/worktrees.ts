import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { LoadedProject } from "./config";
import { type DexDb, id, now } from "./db";
import { DexError } from "./errors";
import { branchName, GitCli } from "./git";
import type { WorkItem, WorktreeRecord } from "./types";

export class WorktreeManager {
  constructor(
    private readonly db: DexDb,
    private readonly worktreesRoot: string,
  ) {}

  async ensure(project: LoadedProject, item: WorkItem): Promise<WorktreeRecord> {
    const existing = this.db.activeWorktree(project.config.project.id, item.id);
    const git = new GitCli(project.root);
    const root = await git.root();

    if (existing) {
      const listed = await git.listWorktrees(root);
      if (listed.some((tree) => tree.path === existing.path)) return existing;
      this.db.markWorktreeRemoved(existing.id);
    }

    const base = project.config.git.base_branch;
    const branch = branchName(item.id, item.title);
    const path = join(this.worktreesRoot, project.config.project.id, item.id);

    if (await git.branchExists(branch, root)) {
      const listed = await git.listWorktrees(root);
      const collision = listed.find((tree) => tree.branch === branch && tree.path !== path);
      if (collision) {
        throw new DexError(`Branch ${branch} is already checked out at ${collision.path}.`, {
          code: "WORKTREE_COLLISION",
          hint: "Remove the existing worktree or attach to that task instead of starting a new one.",
        });
      }
    } else {
      const baseRef = (await git.branchExists(base, root)) ? base : "HEAD";
      await git.createBranch(branch, baseRef, root);
    }

    await mkdir(join(this.worktreesRoot, project.config.project.id), { recursive: true });
    const listed = await git.listWorktrees(root);
    if (!listed.some((tree) => tree.path === path)) {
      await git.addWorktree(path, branch, root);
    }

    const record: WorktreeRecord = {
      id: id(),
      projectId: project.config.project.id,
      workItemId: item.id,
      path,
      branch,
      baseBranch: base,
      status: "active",
      createdAt: now(),
    };
    this.db.insertWorktree(record);
    return record;
  }

  async remove(project: LoadedProject, itemId: string) {
    const existing = this.db.activeWorktree(project.config.project.id, itemId);
    if (!existing) return;
    const git = new GitCli(project.root);
    await git.removeWorktree(existing.path, await git.root());
    this.db.markWorktreeRemoved(existing.id);
  }
}
