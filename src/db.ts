import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type {
  Claim,
  DodItem,
  Epic,
  Idea,
  ProjectRecord,
  Spec,
  SpecKind,
  Subtask,
} from "./types.ts";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  root_path TEXT NOT NULL,
  config_path TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS codebases (
  workspace_id TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  root_path TEXT NOT NULL,
  config_path TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, id)
);

CREATE TABLE IF NOT EXISTS ideas (
  project_id TEXT NOT NULL,
  key TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  status TEXT NOT NULL,
  maturity TEXT NOT NULL,
  rank INTEGER NOT NULL DEFAULT 0,
  url TEXT,
  updated_at TEXT,
  codebases_json TEXT,
  PRIMARY KEY (project_id, key)
);

CREATE TABLE IF NOT EXISTS specs (
  project_id TEXT NOT NULL,
  idea_key TEXT NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  page_id TEXT,
  url TEXT,
  PRIMARY KEY (project_id, idea_key, kind)
);
CREATE INDEX IF NOT EXISTS specs_by_idea ON specs (project_id, idea_key);

CREATE TABLE IF NOT EXISTS epics (
  project_id TEXT NOT NULL,
  key TEXT NOT NULL,
  idea_key TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL,
  codebases_json TEXT,
  PRIMARY KEY (project_id, key)
);
CREATE INDEX IF NOT EXISTS epics_by_idea ON epics (project_id, idea_key);

CREATE TABLE IF NOT EXISTS subtasks (
  project_id TEXT NOT NULL,
  key TEXT NOT NULL,
  epic_key TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL,
  branch TEXT NOT NULL,
  dod_json TEXT NOT NULL,
  codebases_json TEXT,
  PRIMARY KEY (project_id, key)
);
CREATE INDEX IF NOT EXISTS subtasks_by_epic ON subtasks (project_id, epic_key);

CREATE TABLE IF NOT EXISTS claims (
  project_id TEXT NOT NULL,
  subtask_key TEXT NOT NULL,
  agent TEXT NOT NULL,
  note TEXT,
  started_at TEXT NOT NULL,
  PRIMARY KEY (project_id, subtask_key)
);

CREATE TABLE IF NOT EXISTS meta (
  project_id TEXT NOT NULL,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  PRIMARY KEY (project_id, key)
);
`;

// Columns added after the first release. Kept so an old dex.db keeps working.
const MIGRATIONS: Array<[table: string, column: string, type: string]> = [
  ["ideas", "codebases_json", "TEXT"],
  ["epics", "codebases_json", "TEXT"],
  ["subtasks", "codebases_json", "TEXT"],
];

export function now() {
  return new Date().toISOString();
}

export async function openDb(path: string) {
  await mkdir(dirname(path), { recursive: true });
  const { DatabaseSync } = await loadSqlite();
  const sqlite = new DatabaseSync(path);
  sqlite.exec("PRAGMA journal_mode = WAL;");
  sqlite.exec(SCHEMA);
  for (const [table, column, type] of MIGRATIONS) ensureColumn(sqlite, table, column, type);
  return new DexDb(sqlite);
}

// node:sqlite prints an ExperimentalWarning when the module is linked. Importing it
// lazily lets us silence that one warning without touching any other diagnostics.
async function loadSqlite() {
  const original = process.emitWarning;
  process.emitWarning = ((warning: string | Error, ...rest: unknown[]) => {
    const first = rest[0] as string | { type?: string } | undefined;
    const type = typeof first === "string" ? first : first?.type;
    if (type === "ExperimentalWarning" && String(warning).includes("SQLite")) return;
    return (original as (...args: unknown[]) => void).call(process, warning, ...rest);
  }) as typeof process.emitWarning;
  try {
    return await import("node:sqlite");
  } finally {
    process.emitWarning = original;
  }
}

function ensureColumn(sqlite: DatabaseSync, table: string, column: string, type: string) {
  const cols = sqlite.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((col) => col.name === column)) {
    sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  }
}

export class DexDb {
  readonly sqlite: DatabaseSync;

  constructor(sqlite: DatabaseSync) {
    this.sqlite = sqlite;
  }

  close() {
    this.sqlite.close();
  }

  /** Run `fn` inside a transaction. Rolls back if it throws. Nested calls join the outer one. */
  transaction<T>(fn: () => T): T {
    if (this.inTransaction) return fn();
    this.inTransaction = true;
    this.sqlite.exec("BEGIN");
    try {
      const result = fn();
      this.sqlite.exec("COMMIT");
      return result;
    } catch (error) {
      this.sqlite.exec("ROLLBACK");
      throw error;
    } finally {
      this.inTransaction = false;
    }
  }

  private inTransaction = false;

  /** Returns the number of rows the statement changed. */
  private run(sql: string, params: Array<string | number | null>) {
    return Number(this.sqlite.prepare(sql).run(...params).changes);
  }

  private get<Row>(sql: string, params: Array<string | number>): Row | undefined {
    return this.sqlite.prepare(sql).get(...params) as Row | undefined;
  }

  private all<Row>(sql: string, params: Array<string | number>): Row[] {
    return this.sqlite.prepare(sql).all(...params) as Row[];
  }

  upsertProject(project: ProjectRecord) {
    this.run(
      `INSERT INTO projects (id, name, root_path, config_path, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         root_path = excluded.root_path,
         config_path = excluded.config_path,
         updated_at = excluded.updated_at`,
      [
        project.id,
        project.name,
        project.rootPath,
        project.configPath,
        project.createdAt,
        project.updatedAt,
      ],
    );
  }

  getProject(id: string) {
    const row = this.get<ProjectRow>("SELECT * FROM projects WHERE id = ?", [id]);
    return row ? projectFrom(row) : undefined;
  }

  listProjects() {
    return this.all<ProjectRow>("SELECT * FROM projects ORDER BY updated_at DESC", []).map(
      projectFrom,
    );
  }

  upsertCodebase(row: CodebaseRecord) {
    this.run(
      `INSERT INTO codebases (workspace_id, id, name, root_path, config_path, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(workspace_id, id) DO UPDATE SET
         name = excluded.name,
         root_path = excluded.root_path,
         config_path = excluded.config_path,
         updated_at = excluded.updated_at`,
      [
        row.workspaceId,
        row.id,
        row.name,
        row.rootPath,
        row.configPath,
        row.createdAt,
        row.updatedAt,
      ],
    );
  }

  listCodebases(workspaceId?: string) {
    const rows = workspaceId
      ? this.all<CodebaseRow>("SELECT * FROM codebases WHERE workspace_id = ? ORDER BY id ASC", [
          workspaceId,
        ])
      : this.all<CodebaseRow>("SELECT * FROM codebases ORDER BY workspace_id ASC, id ASC", []);
    return rows.map(codebaseFrom);
  }

  upsertIdea(projectId: string, idea: Idea) {
    const codebases = idea.codebases ?? this.getIdea(projectId, idea.key)?.codebases ?? [];
    this.run(
      `INSERT INTO ideas (project_id, key, title, description, status, maturity, rank, url, updated_at, codebases_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(project_id, key) DO UPDATE SET
         title = excluded.title,
         description = excluded.description,
         status = excluded.status,
         maturity = excluded.maturity,
         rank = excluded.rank,
         url = excluded.url,
         updated_at = excluded.updated_at,
         codebases_json = excluded.codebases_json`,
      [
        projectId,
        idea.key,
        idea.title,
        idea.description ?? null,
        idea.status,
        idea.maturity,
        idea.rank,
        idea.url ?? null,
        idea.updatedAt ?? now(),
        JSON.stringify(codebases),
      ],
    );
  }

  getIdea(projectId: string, key: string) {
    const row = this.get<IdeaRow>("SELECT * FROM ideas WHERE project_id = ? AND key = ?", [
      projectId,
      key,
    ]);
    return row ? ideaFrom(row) : undefined;
  }

  listIdeas(projectId: string) {
    return this.all<IdeaRow>(
      "SELECT * FROM ideas WHERE project_id = ? ORDER BY rank ASC, key ASC",
      [projectId],
    ).map(ideaFrom);
  }

  upsertSpec(projectId: string, spec: Spec) {
    this.run(
      `INSERT INTO specs (project_id, idea_key, kind, title, page_id, url)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(project_id, idea_key, kind) DO UPDATE SET
         title = excluded.title,
         page_id = excluded.page_id,
         url = excluded.url`,
      [projectId, spec.ideaKey, spec.kind, spec.title, spec.pageId ?? null, spec.url ?? null],
    );
  }

  listSpecs(projectId: string, ideaKey?: string) {
    const rows = ideaKey
      ? this.all<SpecRow>("SELECT * FROM specs WHERE project_id = ? AND idea_key = ?", [
          projectId,
          ideaKey,
        ])
      : this.all<SpecRow>("SELECT * FROM specs WHERE project_id = ?", [projectId]);
    return rows.map(specFrom);
  }

  upsertEpic(projectId: string, epic: Epic) {
    const codebases = epic.codebases ?? this.getEpic(projectId, epic.key)?.codebases ?? [];
    this.run(
      `INSERT INTO epics (project_id, key, idea_key, title, status, codebases_json)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(project_id, key) DO UPDATE SET
         idea_key = excluded.idea_key,
         title = excluded.title,
         status = excluded.status,
         codebases_json = excluded.codebases_json`,
      [projectId, epic.key, epic.ideaKey, epic.title, epic.status, JSON.stringify(codebases)],
    );
  }

  getEpic(projectId: string, key: string) {
    const row = this.get<EpicRow>("SELECT * FROM epics WHERE project_id = ? AND key = ?", [
      projectId,
      key,
    ]);
    return row ? epicFrom(row) : undefined;
  }

  listEpics(projectId: string, ideaKey?: string) {
    const rows = ideaKey
      ? this.all<EpicRow>("SELECT * FROM epics WHERE project_id = ? AND idea_key = ?", [
          projectId,
          ideaKey,
        ])
      : this.all<EpicRow>("SELECT * FROM epics WHERE project_id = ?", [projectId]);
    return rows.map(epicFrom);
  }

  upsertSubtask(projectId: string, subtask: Subtask) {
    const codebases = subtask.codebases ?? this.getSubtask(projectId, subtask.key)?.codebases ?? [];
    this.run(
      `INSERT INTO subtasks (project_id, key, epic_key, title, status, branch, dod_json, codebases_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(project_id, key) DO UPDATE SET
         epic_key = excluded.epic_key,
         title = excluded.title,
         status = excluded.status,
         branch = excluded.branch,
         dod_json = excluded.dod_json,
         codebases_json = excluded.codebases_json`,
      [
        projectId,
        subtask.key,
        subtask.epicKey,
        subtask.title,
        subtask.status,
        subtask.branch,
        JSON.stringify(subtask.dod),
        JSON.stringify(codebases),
      ],
    );
  }

  getSubtask(projectId: string, key: string) {
    const row = this.get<SubtaskRow>("SELECT * FROM subtasks WHERE project_id = ? AND key = ?", [
      projectId,
      key,
    ]);
    return row ? subtaskFrom(row) : undefined;
  }

  listSubtasks(projectId: string, epicKey?: string) {
    const rows = epicKey
      ? this.all<SubtaskRow>("SELECT * FROM subtasks WHERE project_id = ? AND epic_key = ?", [
          projectId,
          epicKey,
        ])
      : this.all<SubtaskRow>("SELECT * FROM subtasks WHERE project_id = ?", [projectId]);
    return rows.map(subtaskFrom);
  }

  setClaim(projectId: string, claim: Claim) {
    this.run(
      `INSERT INTO claims (project_id, subtask_key, agent, note, started_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(project_id, subtask_key) DO UPDATE SET
         agent = excluded.agent,
         note = excluded.note,
         started_at = excluded.started_at`,
      [projectId, claim.subtaskKey, claim.agent, claim.note ?? null, claim.startedAt],
    );
  }

  clearClaim(projectId: string, subtaskKey: string) {
    this.run("DELETE FROM claims WHERE project_id = ? AND subtask_key = ?", [
      projectId,
      subtaskKey,
    ]);
  }

  listClaims(projectId: string) {
    return this.all<ClaimRow>("SELECT * FROM claims WHERE project_id = ?", [projectId]).map(
      claimFrom,
    );
  }

  /** Remove a subtask and its claim. */
  deleteSubtask(projectId: string, key: string): Removed {
    return this.transaction(() => ({
      ...NOTHING,
      claims: this.run("DELETE FROM claims WHERE project_id = ? AND subtask_key = ?", [
        projectId,
        key,
      ]),
      subtasks: this.run("DELETE FROM subtasks WHERE project_id = ? AND key = ?", [projectId, key]),
    }));
  }

  /** Remove an epic, its subtasks, and their claims. */
  deleteEpic(projectId: string, key: string): Removed {
    return this.transaction(() => {
      const removed = { ...NOTHING };
      for (const subtask of this.listSubtasks(projectId, key)) {
        add(removed, this.deleteSubtask(projectId, subtask.key));
      }
      removed.epics = this.run("DELETE FROM epics WHERE project_id = ? AND key = ?", [
        projectId,
        key,
      ]);
      return removed;
    });
  }

  /** Remove an idea and everything under it. */
  deleteIdea(projectId: string, key: string): Removed {
    return this.transaction(() => {
      const removed = { ...NOTHING };
      for (const epic of this.listEpics(projectId, key)) {
        add(removed, this.deleteEpic(projectId, epic.key));
      }
      removed.specs = this.run("DELETE FROM specs WHERE project_id = ? AND idea_key = ?", [
        projectId,
        key,
      ]);
      removed.ideas = this.run("DELETE FROM ideas WHERE project_id = ? AND key = ?", [
        projectId,
        key,
      ]);
      return removed;
    });
  }

  deleteSpec(projectId: string, ideaKey: string, kind: SpecKind): Removed {
    return {
      ...NOTHING,
      specs: this.run("DELETE FROM specs WHERE project_id = ? AND idea_key = ? AND kind = ?", [
        projectId,
        ideaKey,
        kind,
      ]),
    };
  }

  setMeta(projectId: string, key: string, value: string) {
    this.run(
      `INSERT INTO meta (project_id, key, value) VALUES (?, ?, ?)
       ON CONFLICT(project_id, key) DO UPDATE SET value = excluded.value`,
      [projectId, key, value],
    );
  }

  getMeta(projectId: string, key: string) {
    return this.get<{ value: string }>("SELECT value FROM meta WHERE project_id = ? AND key = ?", [
      projectId,
      key,
    ])?.value;
  }
}

/** Row counts removed by a delete, per table. */
export type Removed = {
  ideas: number;
  specs: number;
  epics: number;
  subtasks: number;
  claims: number;
};

const NOTHING: Removed = { ideas: 0, specs: 0, epics: 0, subtasks: 0, claims: 0 };

function add(target: Removed, more: Removed) {
  for (const key of Object.keys(NOTHING) as Array<keyof Removed>) target[key] += more[key];
}

export type CodebaseRecord = {
  workspaceId: string;
  id: string;
  name: string;
  rootPath: string;
  configPath: string;
  createdAt: string;
  updatedAt: string;
};

type ProjectRow = {
  id: string;
  name: string;
  root_path: string;
  config_path: string;
  created_at: string;
  updated_at: string;
};

type CodebaseRow = {
  workspace_id: string;
  id: string;
  name: string;
  root_path: string;
  config_path: string;
  created_at: string;
  updated_at: string;
};

type IdeaRow = {
  key: string;
  title: string;
  description: string | null;
  status: string;
  maturity: string;
  rank: number;
  url: string | null;
  updated_at: string | null;
  codebases_json: string | null;
};

type SpecRow = {
  idea_key: string;
  kind: string;
  title: string;
  page_id: string | null;
  url: string | null;
};

type EpicRow = {
  key: string;
  idea_key: string;
  title: string;
  status: string;
  codebases_json: string | null;
};

type SubtaskRow = {
  key: string;
  epic_key: string;
  title: string;
  status: string;
  branch: string;
  dod_json: string;
  codebases_json: string | null;
};

type ClaimRow = {
  subtask_key: string;
  agent: string;
  note: string | null;
  started_at: string;
};

function codebaseFrom(row: CodebaseRow): CodebaseRecord {
  return {
    workspaceId: row.workspace_id,
    id: row.id,
    name: row.name,
    rootPath: row.root_path,
    configPath: row.config_path,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** `null` column means "never set"; a stored `[]` stays an empty array. */
function readCodebases(raw: string | null): string[] | undefined {
  if (raw == null) return undefined;
  const parsed = parseJson(raw);
  if (!Array.isArray(parsed)) return undefined;
  return parsed.map((item) => String(item)).filter(Boolean);
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

function projectFrom(row: ProjectRow): ProjectRecord {
  return {
    id: row.id,
    name: row.name,
    rootPath: row.root_path,
    configPath: row.config_path,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function ideaFrom(row: IdeaRow): Idea {
  return {
    key: row.key,
    title: row.title,
    description: row.description ?? undefined,
    status: row.status,
    maturity: row.maturity,
    rank: row.rank,
    url: row.url ?? undefined,
    updatedAt: row.updated_at ?? undefined,
    codebases: readCodebases(row.codebases_json),
  };
}

function specFrom(row: SpecRow): Spec {
  return {
    ideaKey: row.idea_key,
    kind: row.kind as SpecKind,
    title: row.title,
    pageId: row.page_id ?? undefined,
    url: row.url ?? undefined,
  };
}

function epicFrom(row: EpicRow): Epic {
  return {
    key: row.key,
    ideaKey: row.idea_key,
    title: row.title,
    status: row.status,
    codebases: readCodebases(row.codebases_json),
  };
}

function subtaskFrom(row: SubtaskRow): Subtask {
  const dod = parseJson(row.dod_json);
  return {
    key: row.key,
    epicKey: row.epic_key,
    title: row.title,
    status: row.status,
    branch: row.branch,
    dod: Array.isArray(dod) ? (dod as DodItem[]) : [],
    codebases: readCodebases(row.codebases_json),
  };
}

function claimFrom(row: ClaimRow): Claim {
  return {
    subtaskKey: row.subtask_key,
    agent: row.agent,
    note: row.note ?? undefined,
    startedAt: row.started_at,
  };
}
