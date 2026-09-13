import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { branchName } from "./branch.ts";
import { addCodebase, currentCodebase } from "./codebase.ts";
import {
  type GlobalConfig,
  type LoadedProject,
  loadGlobalConfig,
  loadProject,
  loadProjectsFile,
  saveProjectsFile,
} from "./config.ts";
import { type DexDb, now, openDb, type Removed } from "./db.ts";
import { DexError } from "./errors.ts";
import { findGitRoot } from "./git.ts";
import { lookEpic, lookIdea, lookIdeas, lookSpec, lookSubtask } from "./look.ts";
import { type DexPaths, resolvePaths } from "./paths.ts";
import { boardOf, loadIdeaView, loadIdeaViews, statusOf } from "./status.ts";
import type { Claim, DodItem, Epic, Idea, IdeaView, Spec, SpecKind, Subtask } from "./types.ts";

/** A subtask as callers send it: Dex fills the branch from the repo prefix when omitted. */
export type SubtaskInput = Omit<Subtask, "branch"> & { branch?: string };

export type Forgotten = {
  kind: "idea" | "epic" | "subtask" | "spec";
  key: string;
  spec?: SpecKind;
  removed: Removed;
};

export type DexOptions = {
  cwd?: string;
  home?: string;
};

export const SKILL_NAME = "dex-discovery";

/** The skill shipped with the package. Resolves from both src/ and dist/. */
export function skillSourcePath() {
  return join(import.meta.dirname, "..", "skills", SKILL_NAME, "SKILL.md");
}

export async function readSkill() {
  try {
    return await readFile(skillSourcePath(), "utf8");
  } catch {
    throw new DexError("The bundled Discovery skill is missing.", {
      code: "SKILL_MISSING",
      hint: `Expected ${skillSourcePath()}. Reinstall Dex.`,
    });
  }
}

export class Dex {
  readonly paths: DexPaths;
  readonly db: DexDb;
  readonly cwd: string;
  global: GlobalConfig;

  private constructor(paths: DexPaths, db: DexDb, global: GlobalConfig, cwd: string) {
    this.paths = paths;
    this.db = db;
    this.global = global;
    this.cwd = cwd;
  }

  static async open(options: DexOptions = {}) {
    const cwd = options.cwd ?? process.cwd();
    const env = options.home ? { ...process.env, DEX_HOME: options.home } : process.env;
    const paths = resolvePaths(cwd, env);
    await mkdir(paths.configDir, { recursive: true });
    const db = await openDb(paths.dbFile);
    const global = await loadGlobalConfig(paths);
    return new Dex(paths, db, global, cwd);
  }

  close() {
    this.db.close();
  }

  async installSkill(root: string) {
    const dest = join(root, ".claude", "skills", SKILL_NAME);
    await mkdir(dest, { recursive: true });
    await writeFile(join(dest, "SKILL.md"), await readSkill(), "utf8");
  }

  /** Register a workspace + codebase in the DB and projects.yaml. Called by setup only. */
  async registerProject(project: {
    name: string;
    root: string;
    config: string;
    workspace: string;
    codebase: string;
  }) {
    const stamp = now();
    const { workspace, codebase } = project;
    this.db.upsertProject({
      id: workspace,
      name: project.name,
      rootPath: project.root,
      configPath: project.config,
      createdAt: this.db.getProject(workspace)?.createdAt ?? stamp,
      updatedAt: stamp,
    });
    this.db.upsertCodebase({
      workspaceId: workspace,
      id: codebase,
      name: project.name,
      rootPath: project.root,
      configPath: project.config,
      createdAt: stamp,
      updatedAt: stamp,
    });
    const file = await loadProjectsFile(this.paths);
    file.projects = [
      ...file.projects.filter(
        (item) =>
          (item.workspace ?? item.id) !== workspace || (item.codebase ?? item.id) !== codebase,
      ),
      {
        id: `${workspace}/${codebase}`,
        name: project.name,
        root: project.root,
        config: project.config,
        workspace,
        codebase,
      },
    ];
    await saveProjectsFile(this.paths, file);
  }

  /** Find the project for this call. Read-only: never writes to the DB or config. */
  async resolveProject(explicitId?: string): Promise<LoadedProject> {
    if (explicitId) {
      const file = await loadProjectsFile(this.paths);
      const listed = file.projects.find(
        (item) =>
          item.id === explicitId ||
          item.codebase === explicitId ||
          item.workspace === explicitId ||
          `${item.workspace}/${item.codebase}` === explicitId,
      );
      const root = listed?.root ?? this.db.getProject(explicitId)?.rootPath;
      if (!root) {
        throw new DexError(`Unknown project ${explicitId}.`, {
          code: "PROJECT_UNKNOWN",
          hint: "Run `dex projects` or `dex setup`.",
        });
      }
      return await loadProject(root, this.paths);
    }

    const fromCwd = findGitRoot(this.cwd);
    if (fromCwd && hasProjectFile(fromCwd)) return await loadProject(fromCwd, this.paths);

    if (this.global.last_project_id) {
      const record = this.db.getProject(this.global.last_project_id);
      if (record && hasProjectFile(record.rootPath)) {
        return await loadProject(record.rootPath, this.paths);
      }
    }

    const projects = this.db.listProjects().filter((item) => hasProjectFile(item.rootPath));
    if (projects.length === 1) return await loadProject(projects[0]!.rootPath, this.paths);

    throw new DexError("Could not infer the Dex project.", {
      code: "PROJECT_AMBIGUOUS",
      hint: "Run `dex setup` in a repository, or pass a project id.",
    });
  }

  async lookIdeas() {
    return lookIdeas(await this.resolveProject());
  }

  async lookIdea(key: string) {
    const project = await this.resolveProject();
    return lookIdea(key, loadIdeaView(this.db, project, key));
  }

  async lookSpec(ideaKey: string, kind: SpecKind) {
    const project = await this.resolveProject();
    const idea = this.db.getIdea(project.config.project.id, ideaKey);
    return lookSpec(project, ideaKey, kind, idea?.title ?? ideaKey);
  }

  async lookEpic(ideaKey: string) {
    return lookEpic(await this.resolveProject(), ideaKey);
  }

  async lookSubtask(epicKey: string, title: string, keyHint?: string) {
    return lookSubtask(await this.resolveProject(), epicKey, title, keyHint);
  }

  async branchName(key: string, title: string) {
    const project = await this.resolveProject();
    return branchName(project.config.git.branch_prefix, key, title);
  }

  async recordIdea(idea: Idea) {
    const project = await this.resolveProject();
    const id = project.config.project.id;
    this.db.upsertIdea(id, idea);
    this.touchIngest(id);
    return this.viewOrThrow(project, idea.key);
  }

  async recordIdeas(ideas: Idea[]) {
    const project = await this.resolveProject();
    const id = project.config.project.id;
    this.db.transaction(() => {
      for (const idea of ideas) this.db.upsertIdea(id, idea);
      this.touchIngest(id);
    });
    return loadIdeaViews(this.db, project);
  }

  async recordSpec(spec: Spec) {
    const project = await this.resolveProject();
    const id = project.config.project.id;
    this.requireIdea(id, spec.ideaKey);
    this.db.upsertSpec(id, spec);
    this.touchIngest(id);
    return this.viewOrThrow(project, spec.ideaKey);
  }

  async recordEpic(epic: Epic) {
    const project = await this.resolveProject();
    const id = project.config.project.id;
    this.requireIdea(id, epic.ideaKey);
    this.db.upsertEpic(id, epic);
    this.touchIngest(id);
    return this.viewOrThrow(project, epic.ideaKey);
  }

  async recordSubtask(subtask: SubtaskInput) {
    const project = await this.resolveProject();
    const id = project.config.project.id;
    const epic = this.requireEpic(id, subtask.epicKey);
    this.db.upsertSubtask(id, {
      ...subtask,
      branch:
        subtask.branch || branchName(project.config.git.branch_prefix, subtask.key, subtask.title),
      codebases: subtask.codebases ?? [currentCodebase(project.config)],
    });
    this.touchIngest(id);
    return this.viewOrThrow(project, epic.ideaKey);
  }

  async recordDod(subtaskKey: string, text: string, done: boolean) {
    const project = await this.resolveProject();
    const id = project.config.project.id;
    const subtask = this.requireSubtask(id, subtaskKey);
    const exists = subtask.dod.some((item) => item.text === text);
    const dod: DodItem[] = exists
      ? subtask.dod.map((item) => (item.text === text ? { ...item, done } : item))
      : [...subtask.dod, { text, done }];
    this.db.upsertSubtask(id, { ...subtask, dod });
    return this.requireSubtask(id, subtaskKey);
  }

  async recordClaim(subtaskKey: string, agent: string, note?: string) {
    const project = await this.resolveProject();
    const id = project.config.project.id;
    this.requireSubtask(id, subtaskKey);
    const claim: Claim = { subtaskKey, agent, note, startedAt: now() };
    this.db.setClaim(id, claim);
    return claim;
  }

  async recordRelease(subtaskKey: string) {
    const project = await this.resolveProject();
    this.db.clearClaim(project.config.project.id, subtaskKey);
    return { released: subtaskKey };
  }

  async recordCodebase(key: string, codebaseId: string) {
    const project = await this.resolveProject();
    const id = project.config.project.id;
    if (!project.config.codebases.some((entry) => entry.id === codebaseId)) {
      throw new DexError(`Unknown codebase ${codebaseId}.`, {
        code: "CODEBASE_UNKNOWN",
        hint: "Run `dex setup` in that repo, or check `dex codebases`.",
      });
    }
    const subtask = this.db.getSubtask(id, key);
    if (subtask) {
      this.db.upsertSubtask(id, {
        ...subtask,
        codebases: addCodebase(subtask.codebases, codebaseId),
      });
      return this.db.getSubtask(id, key);
    }
    const epic = this.db.getEpic(id, key);
    if (epic) {
      this.db.upsertEpic(id, { ...epic, codebases: addCodebase(epic.codebases, codebaseId) });
      return this.db.getEpic(id, key);
    }
    const idea = this.db.getIdea(id, key);
    if (idea) {
      this.db.upsertIdea(id, { ...idea, codebases: addCodebase(idea.codebases, codebaseId) });
      return this.db.getIdea(id, key);
    }
    throw new DexError(`Unknown key ${key}.`, {
      code: "KEY_UNKNOWN",
      hint: "Record the idea, epic, or subtask first.",
    });
  }

  listCodebases() {
    return this.db.listCodebases();
  }

  /**
   * Remove a key from the cache. Subtasks take their claim, epics take their subtasks,
   * ideas take everything. With `spec`, only that spec on the idea is removed.
   */
  async forget(key: string, spec?: SpecKind): Promise<Forgotten> {
    const project = await this.resolveProject();
    const id = project.config.project.id;
    if (spec) {
      this.requireIdea(id, key);
      const removed = this.db.deleteSpec(id, key, spec);
      if (!removed.specs) {
        throw new DexError(`No ${spec.toUpperCase()} recorded on ${key}.`, { code: "KEY_UNKNOWN" });
      }
      return { kind: "spec", key, spec, removed };
    }
    if (this.db.getSubtask(id, key)) {
      return { kind: "subtask", key, removed: this.db.deleteSubtask(id, key) };
    }
    if (this.db.getEpic(id, key))
      return { kind: "epic", key, removed: this.db.deleteEpic(id, key) };
    if (this.db.getIdea(id, key))
      return { kind: "idea", key, removed: this.db.deleteIdea(id, key) };
    throw new DexError(`Unknown key ${key}.`, {
      code: "KEY_UNKNOWN",
      hint: "Run `dex ideas` to see what is cached.",
    });
  }

  async ideas() {
    const project = await this.resolveProject();
    return {
      project,
      views: loadIdeaViews(this.db, project),
      lastIngestAt: this.db.getMeta(project.config.project.id, "lastIngestAt"),
    };
  }

  async idea(key: string) {
    const { views } = await this.ideas();
    const view = views.find((item) => item.idea.key === key);
    if (!view) throw unknownIdea(key);
    return statusOf(view, views.length);
  }

  async status(key?: string) {
    const { project, views, lastIngestAt } = await this.ideas();
    if (key) {
      const view = views.find((item) => item.idea.key === key);
      if (!view) throw unknownIdea(key);
      return { project, lastIngestAt, focused: statusOf(view, views.length), views };
    }
    const ranked = [...views].sort(
      (a, b) => maturityScore(project, b.idea.maturity) - maturityScore(project, a.idea.maturity),
    );
    const focused = ranked[0] ? statusOf(ranked[0], views.length) : undefined;
    return { project, lastIngestAt, focused, views };
  }

  async board() {
    const { project, views, lastIngestAt } = await this.ideas();
    return boardOf(project, views, lastIngestAt);
  }

  private touchIngest(projectId: string) {
    this.db.setMeta(projectId, "lastIngestAt", now());
  }

  private requireIdea(projectId: string, key: string) {
    const idea = this.db.getIdea(projectId, key);
    if (!idea) throw unknownIdea(key);
    return idea;
  }

  private requireEpic(projectId: string, key: string) {
    const epic = this.db.getEpic(projectId, key);
    if (!epic) {
      throw new DexError(`Unknown epic ${key}.`, {
        code: "EPIC_UNKNOWN",
        hint: "Record the epic first with record_epic.",
      });
    }
    return epic;
  }

  private requireSubtask(projectId: string, key: string) {
    const subtask = this.db.getSubtask(projectId, key);
    if (!subtask) {
      throw new DexError(`Unknown subtask ${key}.`, {
        code: "SUBTASK_UNKNOWN",
        hint: "Record the subtask first with record_subtask.",
      });
    }
    return subtask;
  }

  private viewOrThrow(project: LoadedProject, ideaKey: string): IdeaView {
    const view = loadIdeaView(this.db, project, ideaKey);
    if (!view) throw unknownIdea(ideaKey);
    return view;
  }
}

function unknownIdea(key: string) {
  return new DexError(`Unknown idea ${key}.`, {
    code: "IDEA_UNKNOWN",
    hint: "Record it first with record_idea, or run `dex ideas` to see what is cached.",
  });
}

function hasProjectFile(root: string) {
  return existsSync(join(root, ".dex", "project.yaml"));
}

function maturityScore(project: LoadedProject, maturity: string) {
  const order = project.config.discovery.maturity_order;
  const index = order.findIndex((name) => name.toLowerCase() === maturity.toLowerCase());
  return index < 0 ? 0 : index;
}
