export type StatusGroup = "backlog" | "ready" | "active" | "review" | "done" | "unknown";

export type DexTaskState =
  | "BACKLOG"
  | "AGENT_READY"
  | "IMPLEMENTING"
  | "VALIDATING"
  | "PR_OPEN"
  | "AI_REVIEW"
  | "FIXING"
  | "HUMAN_REVIEW"
  | "READY_TO_MERGE"
  | "DONE"
  | "BLOCKED"
  | "FAILED";

export type PermissionValue = "automatic" | "ask" | "human" | "disabled";

export type AgentRole = "implementation" | "review" | "fix" | "ticket" | "test";

export type RuntimeKind = "acp" | "terminal" | "stub";

export type WorkItem = {
  id: string;
  provider: string;
  title: string;
  description?: string;
  status: string;
  statusGroup: StatusGroup;
  priority?: string;
  assignee?: { id: string; name: string };
  labels: string[];
  url?: string;
  updatedAt?: string;
  createdAt?: string;
  raw?: unknown;
};

export type WorkItemPatch = {
  title?: string;
  description?: string;
  labels?: string[];
};

export type ReadinessCheck = {
  id: string;
  label: string;
  state: "pass" | "warn" | "fail";
  reason?: string;
};

export type ReadinessAssessment = {
  score: number;
  checks: ReadinessCheck[];
  suggestions: string[];
};

export type AcceptanceCheck = {
  id: string;
  criterion: string;
  state: "pass" | "warn" | "fail";
  reason: string;
};

export type CheckResult = {
  name: string;
  status: "queued" | "running" | "passed" | "failed" | "cancelled" | "unknown";
  url?: string;
  description?: string;
};

export type Review = {
  id: string;
  author: string;
  state: string;
  body?: string;
  submittedAt?: string;
};

export type ReviewConversation = {
  id: string;
  file?: string;
  line?: number;
  body: string;
  resolved: boolean;
  author?: string;
};

export type PullRequest = {
  number: number;
  title: string;
  body?: string;
  url: string;
  headRef: string;
  baseRef: string;
  additions: number;
  deletions: number;
  changedFiles: number;
  mergeable?: boolean;
  reviewDecision?: string;
  state: "open" | "merged" | "closed";
  checks: CheckResult[];
  reviews: Review[];
  conversations: ReviewConversation[];
  linkedWorkItemIds: string[];
  headSha?: string;
  files?: string[];
};

export type ChangeLayer = {
  id: string;
  name: string;
  summary: string;
  files: string[];
  dependsOn: string[];
};

export type ChangeCohort = {
  id: string;
  name: string;
  reason: string;
  layers: ChangeLayer[];
};

export type ChangeStack = {
  prNumber?: number;
  cohorts: ChangeCohort[];
};

export type ReviewFinding = {
  id: string;
  severity: "info" | "low" | "medium" | "high" | "critical";
  title: string;
  explanation: string;
  file?: string;
  startLine?: number;
  endLine?: number;
  source: "dex-agent" | "github-review" | "copilot" | "human" | "ci";
  status: "open" | "resolved" | "dismissed";
  createdAt: string;
};

export type DexEvent = {
  id: string;
  projectId: string;
  taskId?: string;
  sessionId?: string;
  prNumber?: number;
  type: string;
  timestamp: string;
  summary: string;
  metadata?: unknown;
};

export type Recommendation = {
  taskId?: string;
  action:
    | "start"
    | "enrich"
    | "review"
    | "fix"
    | "test"
    | "attach"
    | "open-pr"
    | "wait"
    | "request-review"
    | "merge"
    | "idle";
  reason: string;
  priority: number;
  title?: string;
};

export type AgentRunInput = {
  projectId: string;
  workItemId: string;
  role: AgentRole;
  agent: string;
  runtime: RuntimeKind;
  worktreePath: string;
  branch: string;
  prompt: string;
  command?: string;
  yes?: boolean;
  autoAllow?: boolean;
};

export type AgentSession = {
  id: string;
  projectId: string;
  workItemId: string;
  runtime: RuntimeKind;
  agent: string;
  role: AgentRole;
  status: "running" | "completed" | "failed" | "stopped";
  worktreeId?: string;
  tmuxSession?: string;
  pid?: number;
  startedAt: string;
  completedAt?: string;
  metadata?: Record<string, unknown>;
};

export type WorktreeRecord = {
  id: string;
  projectId: string;
  workItemId: string;
  path: string;
  branch: string;
  baseBranch: string;
  status: "active" | "removed";
  createdAt: string;
};

export type TestRunRecord = {
  id: string;
  projectId: string;
  workItemId?: string;
  name: string;
  command: string;
  status: "queued" | "running" | "passed" | "failed" | "cancelled";
  exitCode?: number;
  durationMs?: number;
  startedAt: string;
  outputPath?: string;
};

export type TaskEvidence = {
  workItem: WorkItem;
  readiness?: ReadinessAssessment;
  worktree?: WorktreeRecord;
  agent?: AgentSession;
  tests: TestRunRecord[];
  pr?: PullRequest;
  findings: ReviewFinding[];
  acceptance?: AcceptanceCheck[];
  changeStack?: ChangeStack;
  blocked?: boolean;
  blockReason?: string;
  humanApproved: boolean;
  humanReviewRequired: boolean;
  cached?: boolean;
};

export type TaskSnapshot = {
  evidence: TaskEvidence;
  state: DexTaskState;
  recommendation: Recommendation;
};

export type ProjectRecord = {
  id: string;
  name: string;
  rootPath: string;
  configPath: string;
  createdAt: string;
  updatedAt: string;
};
