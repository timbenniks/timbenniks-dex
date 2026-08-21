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
    ]);
    const url = result.match(/https?:\/\/\S+\/pull\/\d+/);
    if (!url) {
      throw new DexError("GitHub CLI created a pull request but returned no URL.", {
        code: "GITHUB_GH",
        hint: result || "Run `gh pr list` to find the new PR.",
      });
    }
    return await this.getPullRequest(url[0]);
  }

  private async hydrate(row: GhPr): Promise<PullRequest> {
    const checks = await this.getChecks(row.number);
    const conversations = await this.conversations(row.number, row.url);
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
    };
  }

  private async conversations(pr: number, url?: string): Promise<ReviewConversation[]> {
    const threads = url ? await this.reviewThreads(url) : undefined;
    if (threads) return threads;
    return await this.reviewComments(pr);
  }

  private async reviewThreads(url: string): Promise<ReviewConversation[] | undefined> {
    const query = `query($url: URI!) {
      resource(url: $url) {
        ... on PullRequest {
          reviewThreads(first: 100) {
            nodes {
              isResolved
              comments(first: 1) {
                nodes { databaseId body path line author { login } }
              }
            }
          }
        }
      }
    }`;
    const result = await runCommand(
      "gh",
      ["api", "graphql", ...this.repoArgs(), "-f", `query=${query}`, "-f", `url=${url}`],
      { reject: false },
    );
    if (result.exitCode !== 0) return undefined;
    try {
      const parsed = JSON.parse(result.stdout) as {
        data?: {
          resource?: {
            reviewThreads?: {
              nodes?: Array<{
                isResolved?: boolean;
                comments?: {
                  nodes?: Array<{
                    databaseId?: number;
                    body?: string;
                    path?: string;
                    line?: number;
                    author?: { login?: string };
                  }>;
                };
              }>;
            };
          };
        };
      };
      const nodes = parsed.data?.resource?.reviewThreads?.nodes;
      if (!nodes) return undefined;
      return nodes.map((thread, index) => {
        const comment = thread.comments?.nodes?.[0];
        return {
          id: String(comment?.databaseId ?? index),
          file: comment?.path,
          line: comment?.line,
          body: comment?.body ?? "",
          resolved: Boolean(thread.isResolved),
          author: comment?.author?.login,
        };
      });
    } catch {
      return undefined;
    }
  }

  private async reviewComments(pr: number): Promise<ReviewConversation[]> {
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
