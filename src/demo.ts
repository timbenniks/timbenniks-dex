import { extractWorkItemIds } from "./github";
import { groupStatus } from "./jira";
import type { GitHostProvider, WorkProvider } from "./providers";
import type { PullRequest, Review, ReviewConversation, WorkItem, WorkItemPatch } from "./types";

const GROUPS = {
  ready: ["To Do", "Ready for Development"],
  active: ["In Progress"],
  review: ["In Review"],
  done: ["Done"],
};

export function demoWorkItems(): WorkItem[] {
  return [
    item("MCP-482", "Profile discovery", "To Do", {
      description: `Goal
Add profile discovery support so MCP clients can enumerate profiles without initialization.

Expected behavior
Profiles can be listed through the public API and invalid profiles return structured errors.

Acceptance criteria
- Profiles can be enumerated without initialization
- Existing profiles continue working
- API remains backwards compatible

Required tests
- unit
- typecheck

Technical context
Relevant repository area: src/profile
`,
    }),
    item("MCP-491", "OAuth errors", "In Progress", {
      description: "Surface OAuth error states in the MCP transport.",
    }),
    item("MCP-469", "Profile metadata endpoint", "In Review", {
      description: `Goal
Expose profile metadata for connected clients.

Acceptance criteria
- Metadata endpoint returns name, version, capabilities
- Invalid profile ids return 404
- Unit coverage added
`,
    }),
    item("MCP-497", "Session keepalive", "Ready for Development", {
      description: "Keep long-lived MCP sessions alive with a heartbeat.",
    }),
    item("MCP-503", "Audit log redaction", "To Do", {
      description: "Redact secrets from MCP audit logs.",
    }),
  ];
}

function item(id: string, title: string, status: string, extra: Partial<WorkItem> = {}): WorkItem {
  return {
    id,
    provider: "demo",
    title,
    status,
    statusGroup: groupStatus(status, GROUPS),
    labels: ["mcp"],
    priority: id === "MCP-469" ? "High" : "Medium",
    url: `https://contentstack.atlassian.net/browse/${id}`,
    updatedAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
    ...extra,
  };
}

export class DemoWorkProvider implements WorkProvider {
  readonly name = "demo";
  private items: WorkItem[];

  constructor(seed?: WorkItem[]) {
    this.items = (seed?.length ? seed : demoWorkItems()).map((item) => ({ ...item }));
  }

  async listWorkItems() {
    return this.items.filter((item) => item.statusGroup !== "done");
  }

  async getWorkItem(id: string) {
    const found = this.items.find((item) => item.id === id);
    if (!found) throw new Error(`Unknown work item ${id}`);
    return found;
  }

  async comment(_id: string, _body: string) {}

  async update(id: string, patch: WorkItemPatch) {
    const found = await this.getWorkItem(id);
    Object.assign(found, patch);
  }

  async transition(id: string, state: string) {
    const found = await this.getWorkItem(id);
    found.status = state;
    found.statusGroup = groupStatus(state, GROUPS);
  }
}

export class DemoGithubProvider implements GitHostProvider {
  readonly name = "demo";
  private prs: PullRequest[];
  private nextNumber: number;

  constructor(seed?: PullRequest[]) {
    this.prs = (seed?.length ? seed : [demoPr469()]).map((pr) => ({
      ...pr,
      checks: [...pr.checks],
      reviews: [...pr.reviews],
      conversations: pr.conversations.map((item) => ({ ...item })),
    }));
    this.nextNumber = Math.max(0, ...this.prs.map((pr) => pr.number)) + 1;
  }

  async listPullRequests() {
    return this.prs.filter((pr) => pr.state === "open");
  }

  async getPullRequest(id: string | number) {
    const number = Number(id);
    const found = this.prs.find((pr) => pr.number === number);
    if (!found) throw new Error(`Unknown PR ${id}`);
    return found;
  }

  async getChecks(pr: number) {
    return (await this.getPullRequest(pr)).checks;
  }

  async getReviews(pr: number) {
    return (await this.getPullRequest(pr)).reviews;
  }

  async comment(pr: number, body: string) {
    const found = await this.getPullRequest(pr);
    found.conversations.push({
      id: `c-${found.conversations.length + 1}`,
      body,
      resolved: false,
      author: "dex",
    });
  }

  async createPullRequest(input: {
    title: string;
    body: string;
    head: string;
    base: string;
    workItemId?: string;
  }) {
    const pr: PullRequest = {
      number: this.nextNumber++,
      title: input.title,
      body: input.body,
      url: `https://github.com/contentstack/mcp-profile-hub/pull/${this.nextNumber - 1}`,
      headRef: input.head,
      baseRef: input.base,
      additions: 12,
      deletions: 2,
      changedFiles: 3,
      mergeable: true,
      reviewDecision: "REVIEW_REQUIRED",
      state: "open",
      checks: [
        { name: "lint", status: "passed" },
        { name: "typecheck", status: "passed" },
        { name: "unit", status: "passed" },
        { name: "e2e-profile-hub", status: "passed" },
      ],
      reviews: [],
      conversations: [],
      linkedWorkItemIds: input.workItemId
        ? [input.workItemId]
        : extractWorkItemIds(`${input.title}\n${input.body}\n${input.head}`),
    };
    this.prs.push(pr);
    return pr;
  }

  async mergePullRequest(number: number) {
    const found = await this.getPullRequest(number);
    found.state = "merged";
    return found;
  }

  async diffPullRequest(number: number) {
    const found = await this.getPullRequest(number);
    const { demoDiff } = await import("./diff");
    return demoDiff(found.files?.length ? found.files : ["src/profile/discovery.ts"], found.title);
  }

  failCheck(pr: number, name: string, description: string) {
    const found = this.prs.find((item) => item.number === pr);
    if (!found) return;
    const check = found.checks.find((item) => item.name === name);
    if (check) {
      check.status = "failed";
      check.description = description;
    } else {
      found.checks.push({ name, status: "failed", description });
    }
  }

  passChecks(pr: number) {
    const found = this.prs.find((item) => item.number === pr);
    if (!found) return;
    for (const check of found.checks) check.status = "passed";
  }

  addConversation(pr: number, conversation: ReviewConversation) {
    const found = this.prs.find((item) => item.number === pr);
    if (!found) return;
    found.conversations.push(conversation);
  }

  resolveConversations(pr: number) {
    const found = this.prs.find((item) => item.number === pr);
    if (!found) return;
    for (const conversation of found.conversations) conversation.resolved = true;
  }

  addReview(pr: number, review: Review) {
    const found = this.prs.find((item) => item.number === pr);
    if (!found) return;
    found.reviews.push(review);
    if (review.state === "APPROVED") found.reviewDecision = "APPROVED";
  }
}

export function demoPr469(): PullRequest {
  return {
    number: 1942,
    title: "Profile metadata endpoint",
    body: "Implements MCP-469.",
    url: "https://github.com/contentstack/mcp-profile-hub/pull/1942",
    headRef: "dex/MCP-469-profile-metadata-endpoint",
    baseRef: "main",
    additions: 1284,
    deletions: 392,
    changedFiles: 18,
    mergeable: true,
    reviewDecision: "CHANGES_REQUESTED",
    state: "open",
    checks: [
      { name: "lint", status: "passed" },
      { name: "typecheck", status: "passed" },
      { name: "unit", status: "passed" },
      { name: "e2e-profile-hub", status: "failed", description: "malformed profile fixture" },
    ],
    reviews: [{ id: "r1", author: "copilot", state: "COMMENTED" }],
    conversations: [
      {
        id: "c1",
        file: "src/profile/discovery.ts",
        line: 82,
        body: "This will throw on empty catalogs.",
        resolved: false,
        author: "human",
      },
      {
        id: "c2",
        file: "src/profile/types.ts",
        line: 31,
        body: "Metadata should be optional for legacy profiles.",
        resolved: false,
        author: "human",
      },
    ],
    linkedWorkItemIds: ["MCP-469"],
    headSha: "demo-seed-mcp-469",
    files: ["src/profile/discovery.ts", "src/profile/types.ts", "test/profile.test.ts"],
  };
}
