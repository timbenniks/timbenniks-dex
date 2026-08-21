import { DexError } from "./errors";
import { runCommand } from "./process";
import type { GitHostProvider } from "./providers";
import type { CheckResult, PullRequest, Review, ReviewConversation } from "./types";

export class GithubProvider implements GitHostProvider {
  readonly name = "github";

  constructor(private readonly repo?: string) {}

  private repoArgs() {
    return this.repo ? ["-R", this.repo] : [];
  }

  async listPullRequests(): Promise<PullRequest[]> {
    const result = await this.gh([
      "pr",
      "list",
      ...this.repoArgs(),
      "--state",
      "open",
      "--json",
      "number,title,body,url,headRefName,baseRefName,additions,deletions,changedFiles,reviewDecision,state,headRefOid",
    ]);
    const rows = JSON.parse(result) as GhPr[];
    const prs: PullRequest[] = [];
    for (const row of rows) {
      prs.push(await this.hydrate(row));
    }
    return prs;
  }

  async getPullRequest(id: string | number): Promise<PullRequest> {
    const result = await this.gh([
      "pr",
      "view",
      String(id),
      ...this.repoArgs(),
      "--json",
      "number,title,body,url,headRefName,baseRefName,additions,deletions,changedFiles,reviewDecision,state,headRefOid,mergeable,reviews,comments,reviews",
    ]);
    return await this.hydrate(JSON.parse(result) as GhPr);
  }

  async getChecks(pr: number): Promise<CheckResult[]> {
    const result = await runCommand(
      "gh",
      ["pr", "checks", String(pr), ...this.repoArgs(), "--json", "name,state,link,description"],
      {
        reject: false,
      },
    );
    if (result.exitCode !== 0) return [];
    try {
      const rows = JSON.parse(result.stdout) as Array<{
        name: string;
        state: string;
        link?: string;
        description?: string;
      }>;
      return rows.map((row) => ({
        name: row.name,
        status: mapCheck(row.state),
        url: row.link,
        description: row.description,
      }));
    } catch {
      return [];
    }
  }

  async getReviews(pr: number): Promise<Review[]> {
    const prData = await this.getPullRequest(pr);
    return prData.reviews;
  }

  async comment(pr: number, body: string) {
    await this.gh(["pr", "comment", String(pr), ...this.repoArgs(), "--body", body]);
  }

  async createPullRequest(input: {
    title: string;
    body: string;
    head: string;
    base: string;
    workItemId?: string;
  }) {
    const result = await this.gh([
      "pr",
      "create",
      ...this.repoArgs(),
      "--title",
      input.title,
      "--body",
      input.body,
      "--head",
      input.head,
      "--base",
      input.base,
      "--json",
      "number,url,title",
    ]);
    const created = JSON.parse(result) as { number: number };
    return await this.getPullRequest(created.number);
  }

  async mergePullRequest(number: number) {
    await this.gh(["pr", "merge", String(number), ...this.repoArgs(), "--merge"]);
    return await this.getPullRequest(number);
  }

  async diffPullRequest(number: number) {
    const result = await runCommand("gh", ["pr", "diff", String(number), ...this.repoArgs()], {
      reject: false,
      timeoutMs: 8000,
    });
    return result.exitCode === 0 ? result.stdout : "";
  }

  private async hydrate(row: GhPr): Promise<PullRequest> {
    const checks = await this.getChecks(row.number);
    const conversations = await this.conversations(row.number);
    return {
      number: row.number,
      title: row.title,
      body: row.body,
      url: row.url,
      headRef: row.headRefName,
      baseRef: row.baseRefName,
      additions: row.additions ?? 0,
      deletions: row.deletions ?? 0,
      changedFiles: row.changedFiles ?? 0,
      mergeable: row.mergeable === "MERGEABLE" || row.mergeable === true,
      reviewDecision: row.reviewDecision,
      state: row.state === "MERGED" ? "merged" : row.state === "CLOSED" ? "closed" : "open",
      checks,
      reviews: (row.reviews ?? []).map((review) => ({
        id: String(review.id ?? review.author?.login ?? "review"),
        author: review.author?.login ?? "unknown",
        state: review.state ?? "COMMENTED",
        body: review.body,
        submittedAt: review.submittedAt,
      })),
      conversations,
      linkedWorkItemIds: extractWorkItemIds(`${row.title}\n${row.body ?? ""}\n${row.headRefName}`),
      headSha: row.headRefOid,
      files: await this.changedFiles(row.number),
    };
  }

  private async changedFiles(pr: number) {
    const result = await runCommand(
      "gh",
      ["pr", "diff", String(pr), ...this.repoArgs(), "--name-only"],
      { reject: false },
    );
    if (result.exitCode !== 0) return [];
    return result.stdout
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
  }

  private async conversations(pr: number): Promise<ReviewConversation[]> {
    const result = await runCommand(
      "gh",
      ["api", `repos/{owner}/{repo}/pulls/${pr}/comments`, ...this.repoArgs()],
      { reject: false },
    );
    if (result.exitCode !== 0) return [];
    try {
      const rows = JSON.parse(result.stdout) as Array<{
        id: number;
        body: string;
        path?: string;
        line?: number;
        user?: { login: string };
        in_reply_to_id?: number;
      }>;
      return rows.map((row) => ({
        id: String(row.id),
        file: row.path,
        line: row.line,
        body: row.body,
        resolved: false,
        author: row.user?.login,
      }));
    } catch {
      return [];
    }
  }

  private async gh(args: string[]) {
    const result = await runCommand("gh", args, { reject: false });
    if (result.exitCode !== 0) {
      throw new DexError("GitHub CLI request failed.", {
        code: "GITHUB_GH",
        hint: result.stderr || "Run `gh auth login` and `dex doctor`.",
        retryable: true,
      });
    }
    return result.stdout;
  }
}

type GhPr = {
  number: number;
  title: string;
  body?: string;
  url: string;
  headRefName: string;
  baseRefName: string;
  additions?: number;
  deletions?: number;
  changedFiles?: number;
  reviewDecision?: string;
  state?: string;
  headRefOid?: string;
  mergeable?: string | boolean;
  reviews?: Array<{
    id?: number;
    body?: string;
    state?: string;
    submittedAt?: string;
    author?: { login: string };
  }>;
};

function mapCheck(state: string): CheckResult["status"] {
  const value = state.toLowerCase();
  if (value.includes("pass") || value === "success") return "passed";
  if (value.includes("fail") || value === "failure" || value === "error") return "failed";
  if (value.includes("pend") || value.includes("progress") || value === "queued") return "queued";
  if (value.includes("cancel")) return "cancelled";
  return "unknown";
}

export function extractWorkItemIds(text: string) {
  return [...new Set(text.match(/[A-Z][A-Z0-9]+-\d+/g) ?? [])];
}
