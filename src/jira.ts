import type { LoadedProject } from "./config";
import { DexError } from "./errors";
import type { WorkProvider } from "./providers";
import type { StatusGroup, WorkItem, WorkItemPatch } from "./types";

export class JiraProvider implements WorkProvider {
  readonly name = "jira";

  constructor(
    private readonly project: LoadedProject,
    private readonly email: string,
    private readonly token: string,
  ) {}

  private site() {
    const site = this.project.config.jira.site?.replace(/\/$/, "") || process.env.DEX_JIRA_SITE;
    if (!site) {
      throw new DexError("Jira site is not configured.", {
        code: "JIRA_SITE_MISSING",
        hint: "Set jira.site in .dex/project.yaml or run `dex auth jira`.",
      });
    }
    return site.replace(/\/$/, "");
  }

  private headers() {
    const auth = Buffer.from(`${this.email}:${this.token}`).toString("base64");
    return {
      Authorization: `Basic ${auth}`,
      Accept: "application/json",
      "Content-Type": "application/json",
    };
  }

  async listWorkItems() {
    const jql = this.project.config.jira.queue.jql.trim();
    if (!jql) {
      throw new DexError("No JQL query configured.", {
        code: "JIRA_JQL_MISSING",
        hint: "Set jira.queue.jql in .dex/project.yaml.",
      });
    }
    const fields = this.project.config.jira.fields.join(",");
    const issues = await this.search(jql, fields);
    return issues.map((issue) => this.normalize(issue));
  }

  async getWorkItem(id: string) {
    const site = this.site();
    const response = await fetch(`${site}/rest/api/3/issue/${encodeURIComponent(id)}`, {
      headers: this.headers(),
    });
    if (!response.ok) {
      throw this.httpError("Could not load Jira issue.", response.status);
    }
    return this.normalize((await response.json()) as JiraIssue);
  }

  async comment(id: string, body: string) {
    const site = this.site();
    const response = await fetch(`${site}/rest/api/3/issue/${encodeURIComponent(id)}/comment`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({
        body: {
          type: "doc",
          version: 1,
          content: [{ type: "paragraph", content: [{ type: "text", text: body }] }],
        },
      }),
    });
    if (!response.ok) throw this.httpError("Could not comment on Jira issue.", response.status);
  }

  async update(id: string, patch: WorkItemPatch) {
    const fields: Record<string, unknown> = {};
    if (patch.title) fields.summary = patch.title;
    if (patch.description) {
      fields.description = {
        type: "doc",
        version: 1,
        content: [{ type: "paragraph", content: [{ type: "text", text: patch.description }] }],
      };
    }
    const site = this.site();
    const response = await fetch(`${site}/rest/api/3/issue/${encodeURIComponent(id)}`, {
      method: "PUT",
      headers: this.headers(),
      body: JSON.stringify({ fields }),
    });
    if (!response.ok) throw this.httpError("Could not update Jira issue.", response.status);
  }

  async transition(id: string, state: string) {
    const site = this.site();
    const transitions = await fetch(
      `${site}/rest/api/3/issue/${encodeURIComponent(id)}/transitions`,
      {
        headers: this.headers(),
      },
    );
    if (!transitions.ok)
      throw this.httpError("Could not list Jira transitions.", transitions.status);
    const payload = (await transitions.json()) as {
      transitions: Array<{ id: string; name: string }>;
    };
    const match = payload.transitions.find(
      (item) => item.name.toLowerCase() === state.toLowerCase(),
    );
    if (!match) {
      throw new DexError(`Jira transition "${state}" is not available for ${id}.`, {
        code: "JIRA_TRANSITION_UNAVAILABLE",
        hint: `Available: ${payload.transitions.map((item) => item.name).join(", ") || "none"}`,
      });
    }
    const response = await fetch(`${site}/rest/api/3/issue/${encodeURIComponent(id)}/transitions`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({ transition: { id: match.id } }),
    });
    if (!response.ok) throw this.httpError("Could not transition Jira issue.", response.status);
  }

  private async search(jql: string, fields: string) {
    const site = this.site();
    const newest = await fetch(
      `${site}/rest/api/3/search/jql?jql=${encodeURIComponent(jql)}&fields=${encodeURIComponent(fields)}&maxResults=50`,
      { headers: this.headers() },
    );
    if (newest.ok) {
      const payload = (await newest.json()) as { issues: JiraIssue[] };
      return payload.issues ?? [];
    }
    const legacy = await fetch(`${site}/rest/api/3/search`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({ jql, fields: fields.split(","), maxResults: 50 }),
    });
    if (!legacy.ok)
      throw this.httpError("Jira search failed. Check the JQL and credentials.", legacy.status);
    const payload = (await legacy.json()) as { issues: JiraIssue[] };
    return payload.issues ?? [];
  }

  private normalize(issue: JiraIssue): WorkItem {
    const status = issue.fields.status?.name ?? "Unknown";
    return {
      id: issue.key,
      provider: "jira",
      title: issue.fields.summary ?? issue.key,
      description: adfToText(issue.fields.description),
      status,
      statusGroup: groupStatus(status, this.project.config.jira.status_groups),
      priority: issue.fields.priority?.name,
      assignee: issue.fields.assignee
        ? {
            id: issue.fields.assignee.accountId ?? issue.fields.assignee.displayName,
            name: issue.fields.assignee.displayName,
          }
        : undefined,
      labels: issue.fields.labels ?? [],
      url: `${this.site()}/browse/${issue.key}`,
      updatedAt: issue.fields.updated,
      createdAt: issue.fields.created,
      raw: issue,
    };
  }

  private httpError(message: string, status: number) {
    return new DexError(message, {
      code: status === 401 || status === 403 ? "JIRA_AUTH" : "JIRA_HTTP",
      hint:
        status === 401 || status === 403
          ? "Run `dex auth jira` and confirm the API token still works."
          : "Check the Jira site, JQL, and network, then retry with `dex sync`.",
      retryable: status >= 500,
    });
  }
}

type JiraIssue = {
  key: string;
  fields: {
    summary?: string;
    description?: unknown;
    status?: { name: string };
    priority?: { name: string };
    assignee?: { accountId?: string; displayName: string };
    labels?: string[];
    updated?: string;
    created?: string;
  };
};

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
