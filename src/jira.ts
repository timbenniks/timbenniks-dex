import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { LoadedProject } from "./config";
import { DexError } from "./errors";
import { runCommand, runInteractive, which } from "./process";
import type { WorkProvider } from "./providers";
import type { StatusGroup, WorkItem, WorkItemPatch } from "./types";

export const DEFAULT_JIRA_SITE = "https://contentstack.atlassian.net";

export class JiraProvider implements WorkProvider {
  readonly name = "jira";

  constructor(private readonly project: LoadedProject) {}

  async listWorkItems() {
    const jql = this.project.config.jira.queue.jql.trim();
    if (!jql) {
      throw new DexError("No JQL query configured.", {
        code: "JIRA_JQL_MISSING",
        hint: "Set jira.queue.jql in .dex/project.yaml.",
      });
    }
    const fields = ["key", ...this.project.config.jira.fields].join(",");
    const raw = await this.acli([
      "jira",
      "workitem",
      "search",
      "--jql",
      jql,
      "--fields",
      fields,
      "--limit",
      "50",
      "--json",
    ]);
    return parseAcliIssues(raw).map((issue) => this.normalize(issue));
  }

  async getWorkItem(id: string) {
    const raw = await this.acli(["jira", "workitem", "view", id, "--json"]);
    const [issue] = parseAcliIssues(raw);
    if (!issue) {
      throw new DexError(`Could not load Jira issue ${id}.`, {
        code: "JIRA_ACLI",
        hint: "Check the key and `acli jira auth status`.",
      });
    }
    return this.normalize(issue);
  }

  async comment(id: string, body: string) {
    await this.acli(["jira", "workitem", "comment", "create", "--key", id, "--body", body]);
  }

  async update(id: string, patch: WorkItemPatch) {
    const args = ["jira", "workitem", "edit", "--key", id, "--yes"];
    if (patch.title) args.push("--summary", patch.title);
    if (patch.labels) args.push("--labels", patch.labels.join(","));
    let scratch: string | undefined;
    if (patch.description) {
      scratch = await mkdtemp(join(tmpdir(), "dex-jira-"));
      const file = join(scratch, "description.md");
      await writeFile(file, patch.description, "utf8");
      args.push("--description-file", file);
    }
    try {
      await this.acli(args);
    } finally {
      if (scratch) await rm(scratch, { recursive: true, force: true });
    }
  }

  async transition(id: string, state: string) {
    await this.acli(["jira", "workitem", "transition", "--key", id, "--status", state, "--yes"]);
  }

  private site() {
    return (
      this.project.config.jira.site?.trim() ||
      process.env.DEX_JIRA_SITE?.trim() ||
      DEFAULT_JIRA_SITE
    );
  }

  private normalize(issue: AcliIssue): WorkItem {
    const fields = issue.fields ?? {};
    const key = issue.key ?? stringField(fields.key) ?? "UNKNOWN";
    const status = statusName(issue.status ?? fields.status);
    return {
      id: key,
      provider: "jira",
      title: issue.summary ?? stringField(fields.summary) ?? key,
      description: adfToText(issue.description ?? fields.description),
      status,
      statusGroup: groupStatus(status, this.project.config.jira.status_groups),
      priority: named(issue.priority ?? fields.priority),
      assignee: assigneeFrom(issue.assignee ?? fields.assignee),
      labels: labelsFrom(issue.labels ?? fields.labels),
      url: `${jiraBrowseBase(this.site())}/browse/${key}`,
      updatedAt: issue.updated ?? stringField(fields.updated),
      createdAt: issue.created ?? stringField(fields.created),
      raw: issue,
    };
  }

  private async acli(args: string[]) {
    const result = await runCommand("acli", args, { reject: false, timeoutMs: 20_000 });
    if (result.exitCode === 0) return result.stdout;
    const stderr = `${result.stderr}\n${result.stdout}`.toLowerCase();
    const auth = /auth|login|unauthor|401|403|not authenticated/.test(stderr);
    throw new DexError("Jira ACLI request failed.", {
      code: auth ? "JIRA_AUTH" : "JIRA_ACLI",
      hint: auth
        ? "Run `dex auth jira` (or `acli jira auth login --web`) and `dex doctor`."
        : result.stderr || result.stdout || "Check `acli jira auth status` and the JQL.",
      retryable: !auth,
    });
  }
}

export async function requireAcli() {
  if (await which("acli")) return;
  throw new DexError("Atlassian CLI (acli) is not on PATH.", {
    code: "ACLI_MISSING",
    hint: "Install acli, then run `dex auth jira`. See https://developer.atlassian.com/cloud/acli/guides/how-to-get-started/",
  });
}

export async function acliLogin(input: {
  site: string;
  email?: string;
  token?: string;
  web?: boolean;
}) {
  await requireAcli();
  const host = jiraHost(input.site);
  if (input.web || !input.token) {
    const args = ["jira", "auth", "login", "--web"];
    if (host) args.push("--site", host);
    const code = await runInteractive("acli", args);
    if (code !== 0) {
      throw new DexError("Jira ACLI login failed.", {
        code: "JIRA_AUTH",
        hint: "Retry `dex auth jira` or `acli jira auth login --web`.",
      });
    }
    return;
  }
  if (!input.email) {
    throw new DexError("Jira email is required for token login.", {
      code: "JIRA_AUTH",
      hint: "Pass --email or use `dex auth jira --web`.",
    });
  }
  const result = await runCommand(
    "acli",
    ["jira", "auth", "login", "--site", host, "--email", input.email, "--token"],
    { input: `${input.token}\n`, reject: false, timeoutMs: 20_000 },
  );
  if (result.exitCode !== 0) {
    throw new DexError("Jira ACLI token login failed.", {
      code: "JIRA_AUTH",
      hint: result.stderr || "Check the site, email, and API token.",
    });
  }
}

export async function acliAuthStatus() {
  const result = await runCommand("acli", ["jira", "auth", "status"], {
    reject: false,
    timeoutMs: 8_000,
  });
  return {
    ok: result.exitCode === 0,
    detail: result.stdout.trim() || result.stderr.trim() || "acli jira auth status",
    email: extractEmail(result.stdout) ?? extractEmail(result.stderr),
    site: extractSite(result.stdout) ?? extractSite(result.stderr),
  };
}

export function jiraHost(site: string) {
  return site.replace(/^https?:\/\//, "").replace(/\/$/, "");
}

export function jiraBrowseBase(site: string) {
  const host = jiraHost(site);
  return host ? `https://${host}` : DEFAULT_JIRA_SITE;
}

export function parseAcliIssues(raw: string): AcliIssue[] {
  const parsed = parseJsonPayload(raw);
  if (parsed == null) return [];
  if (Array.isArray(parsed)) return parsed as AcliIssue[];
  if (typeof parsed !== "object") return [];
  const record = parsed as { issues?: AcliIssue[]; values?: AcliIssue[] };
  if (Array.isArray(record.issues)) return record.issues;
  if (Array.isArray(record.values)) return record.values;
  if ("key" in parsed || "fields" in parsed || "summary" in parsed) return [parsed as AcliIssue];
  return [];
}

function parseJsonPayload(raw: string): unknown {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.search(/[[{]/);
    if (start < 0) return undefined;
    try {
      return JSON.parse(trimmed.slice(start));
    } catch {
      return undefined;
    }
  }
}

export type AcliIssue = {
  key?: string;
  summary?: string;
  description?: unknown;
  status?: unknown;
  priority?: unknown;
  assignee?: unknown;
  labels?: unknown;
  updated?: string;
  created?: string;
  fields?: Record<string, unknown>;
};

function stringField(value: unknown) {
  return typeof value === "string" ? value : undefined;
}

function named(value: unknown) {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "name" in value) {
    const name = (value as { name?: unknown }).name;
    if (typeof name === "string") return name;
  }
  return undefined;
}

function statusName(value: unknown) {
  return named(value) ?? "Unknown";
}

function assigneeFrom(value: unknown): WorkItem["assignee"] {
  if (!value) return undefined;
  if (typeof value === "string") return { id: value, name: value };
  if (typeof value !== "object") return undefined;
  const row = value as { accountId?: string; displayName?: string; email?: string; name?: string };
  const name = row.displayName ?? row.name ?? row.email;
  if (!name) return undefined;
  return { id: row.accountId ?? name, name };
}

function labelsFrom(value: unknown) {
  if (!value) return [];
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === "string")
    return value
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
  return [];
}

function extractEmail(text: string) {
  return text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0];
}

function extractSite(text: string) {
  return text.match(/[a-z0-9-]+\.atlassian\.net/i)?.[0];
}

export function groupStatus(
  status: string,
  groups: {
    ready: string[];
    active: string[];
    review: string[];
    done?: string[];
    backlog?: string[];
  },
): StatusGroup {
  const match = (list?: string[]) =>
    list?.some((name) => name.toLowerCase() === status.toLowerCase());
  if (match(groups.ready)) return "ready";
  if (match(groups.active)) return "active";
  if (match(groups.review)) return "review";
  if (match(groups.done)) return "done";
  if (match(groups.backlog)) return "backlog";
  const lower = status.toLowerCase();
  if (lower.includes("done") || lower.includes("closed")) return "done";
  if (lower.includes("progress")) return "active";
  if (lower.includes("review")) return "review";
  if (lower.includes("todo") || lower.includes("ready")) return "ready";
  return "unknown";
}

export function adfToText(value: unknown): string | undefined {
  if (value == null) return undefined;
  if (typeof value === "string") return value;
  const chunks: string[] = [];
  walk(value, chunks);
  return chunks.join("").trim() || undefined;
}

function walk(node: unknown, chunks: string[]) {
  if (!node || typeof node !== "object") return;
  const record = node as { type?: string; text?: string; content?: unknown[] };
  if (record.text) chunks.push(record.text);
  if (record.type === "hardBreak" || record.type === "paragraph") chunks.push("\n");
  if (record.type === "listItem") chunks.push("- ");
  for (const child of record.content ?? []) walk(child, chunks);
}
