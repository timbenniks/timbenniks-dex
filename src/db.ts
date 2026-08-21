import { Database } from "bun:sqlite";
import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import type {
  AgentSession,
  ChangeStack,
  DexEvent,
  ProjectRecord,
  PullRequest,
  ReviewFinding,
  TestRunRecord,
  WorkItem,
  WorktreeRecord,
} from "./types";

const MIGRATIONS = [
  `-- projects
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  root_path TEXT NOT NULL,
  config_path TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS work_items (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  external_id TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL,
  status_group TEXT NOT NULL,
  data_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (project_id, external_id)
);

CREATE TABLE IF NOT EXISTS task_links (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  work_item_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  target TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS worktrees (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  work_item_id TEXT NOT NULL,
  path TEXT NOT NULL,
  branch TEXT NOT NULL,
  base_branch TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agent_runs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  work_item_id TEXT NOT NULL,
  runtime TEXT NOT NULL,
  agent TEXT NOT NULL,
  role TEXT NOT NULL,
  status TEXT NOT NULL,
  worktree_id TEXT,
  tmux_session TEXT,
  pid INTEGER,
  started_at TEXT NOT NULL,
  completed_at TEXT,
  metadata_json TEXT
);

CREATE TABLE IF NOT EXISTS agent_events (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  type TEXT NOT NULL,
  summary TEXT NOT NULL,
  metadata_json TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS pull_requests (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  work_item_id TEXT,
  number INTEGER NOT NULL,
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  state TEXT NOT NULL,
  head_sha TEXT,
  data_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (project_id, number)
);

CREATE TABLE IF NOT EXISTS reviews (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  pr_number INTEGER NOT NULL,
  data_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS review_findings (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  work_item_id TEXT,
  pr_number INTEGER,
  severity TEXT NOT NULL,
  source TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  file TEXT,
  start_line INTEGER,
  end_line INTEGER,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  resolved_at TEXT
);

CREATE TABLE IF NOT EXISTS test_runs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  work_item_id TEXT,
  name TEXT NOT NULL,
  command TEXT NOT NULL,
  status TEXT NOT NULL,
  exit_code INTEGER,
  duration_ms INTEGER,
  started_at TEXT NOT NULL,
  output_path TEXT
);

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  work_item_id TEXT,
  session_id TEXT,
  pr_number INTEGER,
  type TEXT NOT NULL,
  summary TEXT NOT NULL,
  metadata_json TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS config_state (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_work_items_project ON work_items(project_id);
CREATE INDEX IF NOT EXISTS idx_events_project ON events(project_id, created_at);
CREATE INDEX IF NOT EXISTS idx_agent_runs_item ON agent_runs(work_item_id, started_at);
CREATE INDEX IF NOT EXISTS idx_test_runs_item ON test_runs(work_item_id, started_at);
`,
  `-- change stacks
CREATE TABLE IF NOT EXISTS change_stacks (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  pr_number INTEGER NOT NULL,
  data_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (project_id, pr_number)
);
`,
];

export class DexDb {
  readonly sqlite: Database;

  constructor(path: string) {
    this.sqlite = new Database(path);
    this.sqlite.exec("PRAGMA journal_mode = WAL;");
    this.sqlite.exec("PRAGMA foreign_keys = ON;");
    this.migrate();
  }

  private migrate() {
    this.sqlite.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        applied_at TEXT NOT NULL
      );
    `);
    const applied = new Set(
      this.sqlite
        .query<{ version: number }, []>("SELECT version FROM schema_migrations")
        .all()
        .map((row) => row.version),
    );
    for (const [index, sql] of MIGRATIONS.entries()) {
      if (applied.has(index + 1)) continue;
      this.sqlite.exec(sql);
      this.sqlite.run("INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)", [
        index + 1,
        now(),
      ]);
    }
  }

  close() {
    this.sqlite.close();
  }

  upsertProject(project: ProjectRecord) {
    this.sqlite.run(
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

  listProjects(): ProjectRecord[] {
    return this.sqlite
      .query<
        {
          id: string;
          name: string;
          root_path: string;
          config_path: string;
          created_at: string;
          updated_at: string;
        },
        []
      >("SELECT * FROM projects ORDER BY name")
      .all()
      .map((row) => ({
        id: row.id,
        name: row.name,
        rootPath: row.root_path,
        configPath: row.config_path,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }));
  }

  getProject(id: string) {
    return this.listProjects().find((project) => project.id === id);
  }

  upsertWorkItem(projectId: string, item: WorkItem) {
    this.sqlite.run(
      `INSERT INTO work_items (id, project_id, provider, external_id, title, status, status_group, data_json, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(project_id, external_id) DO UPDATE SET
         title = excluded.title,
         status = excluded.status,
         status_group = excluded.status_group,
         data_json = excluded.data_json,
         updated_at = excluded.updated_at`,
      [
        `${projectId}:${item.id}`,
        projectId,
        item.provider,
        item.id,
        item.title,
        item.status,
        item.statusGroup,
        JSON.stringify(item),
        item.updatedAt ?? now(),
      ],
    );
  }

  listWorkItems(projectId: string): WorkItem[] {
    return this.sqlite
      .query<{ data_json: string }, [string]>(
        "SELECT data_json FROM work_items WHERE project_id = ? ORDER BY updated_at DESC",
      )
      .all(projectId)
      .map((row) => JSON.parse(row.data_json) as WorkItem);
  }

  getWorkItem(projectId: string, externalId: string) {
    const row = this.sqlite
      .query<{ data_json: string }, [string, string]>(
        "SELECT data_json FROM work_items WHERE project_id = ? AND external_id = ?",
      )
      .get(projectId, externalId);
    return row ? (JSON.parse(row.data_json) as WorkItem) : undefined;
  }

  insertWorktree(record: WorktreeRecord) {
    this.sqlite.run(
      `INSERT INTO worktrees (id, project_id, work_item_id, path, branch, base_branch, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        record.id,
        record.projectId,
        record.workItemId,
        record.path,
        record.branch,
        record.baseBranch,
        record.status,
        record.createdAt,
      ],
    );
  }

  listWorktrees(projectId: string, workItemId?: string): WorktreeRecord[] {
    const rows = workItemId
      ? this.sqlite
          .query<WorktreeRow, [string, string]>(
            "SELECT * FROM worktrees WHERE project_id = ? AND work_item_id = ? ORDER BY created_at DESC",
          )
          .all(projectId, workItemId)
      : this.sqlite
          .query<WorktreeRow, [string]>(
            "SELECT * FROM worktrees WHERE project_id = ? ORDER BY created_at DESC",
          )
          .all(projectId);
    return rows.map(mapWorktree);
  }

  activeWorktree(projectId: string, workItemId: string) {
    return this.listWorktrees(projectId, workItemId).find((tree) => tree.status === "active");
  }

  markWorktreeRemoved(id: string) {
    this.sqlite.run("UPDATE worktrees SET status = 'removed' WHERE id = ?", [id]);
  }

  insertAgentRun(session: AgentSession) {
    this.sqlite.run(
      `INSERT INTO agent_runs (id, project_id, work_item_id, runtime, agent, role, status, worktree_id, tmux_session, pid, started_at, completed_at, metadata_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        session.id,
        session.projectId,
        session.workItemId,
        session.runtime,
        session.agent,
        session.role,
        session.status,
        session.worktreeId ?? null,
        session.tmuxSession ?? null,
        session.pid ?? null,
        session.startedAt,
        session.completedAt ?? null,
        session.metadata ? JSON.stringify(session.metadata) : null,
      ],
    );
  }

  updateAgentRun(session: AgentSession) {
    this.sqlite.run(
      `UPDATE agent_runs SET status = ?, completed_at = ?, pid = ?, tmux_session = ?, metadata_json = ?, runtime = ? WHERE id = ?`,
      [
        session.status,
        session.completedAt ?? null,
        session.pid ?? null,
        session.tmuxSession ?? null,
        session.metadata ? JSON.stringify(session.metadata) : null,
        session.runtime,
        session.id,
      ],
    );
  }

  listAgentRuns(projectId: string, workItemId?: string): AgentSession[] {
    const rows = workItemId
      ? this.sqlite
          .query<AgentRow, [string, string]>(
            "SELECT * FROM agent_runs WHERE project_id = ? AND work_item_id = ? ORDER BY started_at DESC",
          )
          .all(projectId, workItemId)
      : this.sqlite
          .query<AgentRow, [string]>(
            "SELECT * FROM agent_runs WHERE project_id = ? ORDER BY started_at DESC",
          )
          .all(projectId);
    return rows.map(mapAgent);
  }

  getAgentRun(id: string) {
    const row = this.sqlite
      .query<AgentRow, [string]>("SELECT * FROM agent_runs WHERE id = ?")
      .get(id);
    return row ? mapAgent(row) : undefined;
  }

  latestAgentRun(projectId: string, workItemId: string) {
    return this.listAgentRuns(projectId, workItemId)[0];
  }

  upsertPullRequest(projectId: string, workItemId: string | undefined, pr: PullRequest) {
    this.sqlite.run(
      `INSERT INTO pull_requests (id, project_id, work_item_id, number, url, title, state, head_sha, data_json, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(project_id, number) DO UPDATE SET
         work_item_id = excluded.work_item_id,
         url = excluded.url,
         title = excluded.title,
         state = excluded.state,
         head_sha = excluded.head_sha,
         data_json = excluded.data_json,
         updated_at = excluded.updated_at`,
      [
        `${projectId}:${pr.number}`,
        projectId,
        workItemId ?? null,
        pr.number,
        pr.url,
        pr.title,
        pr.state,
        pr.headSha ?? null,
        JSON.stringify(pr),
        now(),
      ],
    );
  }

  listPullRequests(projectId: string): PullRequest[] {
    return this.sqlite
      .query<{ data_json: string }, [string]>(
        "SELECT data_json FROM pull_requests WHERE project_id = ? ORDER BY number DESC",
      )
      .all(projectId)
      .map((row) => JSON.parse(row.data_json) as PullRequest);
  }

  getPullRequest(projectId: string, number: number) {
    const row = this.sqlite
      .query<{ data_json: string }, [string, number]>(
        "SELECT data_json FROM pull_requests WHERE project_id = ? AND number = ?",
      )
      .get(projectId, number);
    return row ? (JSON.parse(row.data_json) as PullRequest) : undefined;
  }

  upsertChangeStack(projectId: string, prNumber: number, stack: ChangeStack) {
    this.sqlite.run(
      `INSERT INTO change_stacks (id, project_id, pr_number, data_json, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(project_id, pr_number) DO UPDATE SET
         data_json = excluded.data_json,
         updated_at = excluded.updated_at`,
      [`${projectId}:${prNumber}`, projectId, prNumber, JSON.stringify(stack), now()],
    );
  }

  getChangeStack(projectId: string, prNumber: number) {
    const row = this.sqlite
      .query<{ data_json: string }, [string, number]>(
        "SELECT data_json FROM change_stacks WHERE project_id = ? AND pr_number = ?",
      )
      .get(projectId, prNumber);
    return row ? (JSON.parse(row.data_json) as ChangeStack) : undefined;
  }

  prForWorkItem(projectId: string, workItemId: string) {
    const row = this.sqlite
      .query<{ data_json: string }, [string, string]>(
        "SELECT data_json FROM pull_requests WHERE project_id = ? AND work_item_id = ? ORDER BY number DESC LIMIT 1",
      )
      .get(projectId, workItemId);
    return row ? (JSON.parse(row.data_json) as PullRequest) : undefined;
  }

  insertTestRun(run: TestRunRecord) {
    this.sqlite.run(
      `INSERT INTO test_runs (id, project_id, work_item_id, name, command, status, exit_code, duration_ms, started_at, output_path)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        run.id,
        run.projectId,
        run.workItemId ?? null,
        run.name,
        run.command,
        run.status,
        run.exitCode ?? null,
        run.durationMs ?? null,
        run.startedAt,
        run.outputPath ?? null,
      ],
    );
  }

  listTestRuns(projectId: string, workItemId?: string): TestRunRecord[] {
    const rows = workItemId
      ? this.sqlite
          .query<TestRow, [string, string]>(
            "SELECT * FROM test_runs WHERE project_id = ? AND work_item_id = ? ORDER BY started_at DESC",
          )
          .all(projectId, workItemId)
      : this.sqlite
          .query<TestRow, [string]>(
            "SELECT * FROM test_runs WHERE project_id = ? ORDER BY started_at DESC",
          )
          .all(projectId);
    return rows.map(mapTest);
  }

  resolveOpenFindings(projectId: string, workItemId: string, titlePrefix: string) {
    this.sqlite.run(
      `UPDATE review_findings SET status = 'resolved', resolved_at = ?
       WHERE project_id = ? AND work_item_id = ? AND status = 'open' AND title LIKE ?`,
      [now(), projectId, workItemId, `${titlePrefix}%`],
    );
  }

  insertFinding(
    projectId: string,
    workItemId: string | undefined,
    prNumber: number | undefined,
    finding: ReviewFinding,
  ) {
    this.sqlite.run(
      `INSERT INTO review_findings (id, project_id, work_item_id, pr_number, severity, source, title, body, file, start_line, end_line, status, created_at, resolved_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        finding.id,
        projectId,
        workItemId ?? null,
        prNumber ?? null,
        finding.severity,
        finding.source,
        finding.title,
        finding.explanation,
        finding.file ?? null,
        finding.startLine ?? null,
        finding.endLine ?? null,
        finding.status,
        finding.createdAt,
        finding.status === "resolved" ? now() : null,
      ],
    );
  }

  listFindings(projectId: string, workItemId?: string): ReviewFinding[] {
    const rows = workItemId
      ? this.sqlite
          .query<FindingRow, [string, string]>(
            "SELECT * FROM review_findings WHERE project_id = ? AND work_item_id = ? ORDER BY created_at DESC",
          )
          .all(projectId, workItemId)
      : this.sqlite
          .query<FindingRow, [string]>(
            "SELECT * FROM review_findings WHERE project_id = ? ORDER BY created_at DESC",
          )
          .all(projectId);
    return rows.map(mapFinding);
  }

  insertEvent(event: DexEvent) {
    this.sqlite.run(
      `INSERT INTO events (id, project_id, work_item_id, session_id, pr_number, type, summary, metadata_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        event.id,
        event.projectId,
        event.taskId ?? null,
        event.sessionId ?? null,
        event.prNumber ?? null,
        event.type,
        event.summary,
        event.metadata ? JSON.stringify(event.metadata) : null,
        event.timestamp,
      ],
    );
  }

  listEvents(projectId: string, workItemId?: string): DexEvent[] {
    const rows = workItemId
      ? this.sqlite
          .query<EventRow, [string, string]>(
            "SELECT * FROM events WHERE project_id = ? AND work_item_id = ? ORDER BY created_at DESC",
          )
          .all(projectId, workItemId)
      : this.sqlite
          .query<EventRow, [string]>(
            "SELECT * FROM events WHERE project_id = ? ORDER BY created_at DESC",
          )
          .all(projectId);
    return rows.map(mapEvent);
  }

  setState(key: string, value: unknown) {
    this.sqlite.run(
      `INSERT INTO config_state (key, value_json, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      [key, JSON.stringify(value), now()],
    );
  }

  getState<T>(key: string): T | undefined {
    const row = this.sqlite
      .query<{ value_json: string }, [string]>("SELECT value_json FROM config_state WHERE key = ?")
      .get(key);
    return row ? (JSON.parse(row.value_json) as T) : undefined;
  }
}

export async function openDb(path: string) {
  await mkdir(dirname(path), { recursive: true });
  return new DexDb(path);
}

export function now() {
  return new Date().toISOString();
}

export function id() {
  return crypto.randomUUID();
}

type WorktreeRow = {
  id: string;
  project_id: string;
  work_item_id: string;
  path: string;
  branch: string;
  base_branch: string;
  status: "active" | "removed";
  created_at: string;
};

type AgentRow = {
  id: string;
  project_id: string;
  work_item_id: string;
  runtime: AgentSession["runtime"];
  agent: string;
  role: AgentSession["role"];
  status: AgentSession["status"];
  worktree_id: string | null;
  tmux_session: string | null;
  pid: number | null;
  started_at: string;
  completed_at: string | null;
  metadata_json: string | null;
};

type TestRow = {
  id: string;
  project_id: string;
  work_item_id: string | null;
  name: string;
  command: string;
  status: TestRunRecord["status"];
  exit_code: number | null;
  duration_ms: number | null;
  started_at: string;
  output_path: string | null;
};

type FindingRow = {
  id: string;
  project_id: string;
  work_item_id: string | null;
  pr_number: number | null;
  severity: ReviewFinding["severity"];
  source: ReviewFinding["source"];
  title: string;
  body: string;
  file: string | null;
  start_line: number | null;
  end_line: number | null;
  status: ReviewFinding["status"];
  created_at: string;
  resolved_at: string | null;
};

type EventRow = {
  id: string;
  project_id: string;
  work_item_id: string | null;
  session_id: string | null;
  pr_number: number | null;
  type: string;
  summary: string;
  metadata_json: string | null;
  created_at: string;
};

function mapWorktree(row: WorktreeRow): WorktreeRecord {
  return {
    id: row.id,
    projectId: row.project_id,
    workItemId: row.work_item_id,
    path: row.path,
    branch: row.branch,
    baseBranch: row.base_branch,
    status: row.status,
    createdAt: row.created_at,
  };
}

function mapAgent(row: AgentRow): AgentSession {
  return {
    id: row.id,
    projectId: row.project_id,
    workItemId: row.work_item_id,
    runtime: row.runtime,
    agent: row.agent,
    role: row.role,
    status: row.status,
    worktreeId: row.worktree_id ?? undefined,
    tmuxSession: row.tmux_session ?? undefined,
    pid: row.pid ?? undefined,
    startedAt: row.started_at,
    completedAt: row.completed_at ?? undefined,
    metadata: row.metadata_json ? JSON.parse(row.metadata_json) : undefined,
  };
}

function mapTest(row: TestRow): TestRunRecord {
  return {
    id: row.id,
    projectId: row.project_id,
    workItemId: row.work_item_id ?? undefined,
    name: row.name,
    command: row.command,
    status: row.status,
    exitCode: row.exit_code ?? undefined,
    durationMs: row.duration_ms ?? undefined,
    startedAt: row.started_at,
    outputPath: row.output_path ?? undefined,
  };
}

function mapFinding(row: FindingRow): ReviewFinding {
  return {
    id: row.id,
    severity: row.severity,
    title: row.title,
    explanation: row.body,
    file: row.file ?? undefined,
    startLine: row.start_line ?? undefined,
    endLine: row.end_line ?? undefined,
    source: row.source,
    status: row.status,
    createdAt: row.created_at,
  };
}

function mapEvent(row: EventRow): DexEvent {
  return {
    id: row.id,
    projectId: row.project_id,
    taskId: row.work_item_id ?? undefined,
    sessionId: row.session_id ?? undefined,
    prNumber: row.pr_number ?? undefined,
    type: row.type,
    timestamp: row.created_at,
    summary: row.summary,
    metadata: row.metadata_json ? JSON.parse(row.metadata_json) : undefined,
  };
}
