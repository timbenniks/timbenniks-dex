import type {
  DexTaskState,
  PullRequest,
  Recommendation,
  TaskEvidence,
  TestRunRecord,
} from "./types";

export function deriveState(evidence: TaskEvidence): DexTaskState {
  const { workItem, pr, agent, tests, findings, blocked, humanApproved, humanReviewRequired } =
    evidence;
  if (blocked) return "BLOCKED";
  if (pr?.state === "merged") return "DONE";
  if (workItem.statusGroup === "done") return "DONE";
  if (agent?.status === "failed") return "FAILED";

  if (agent?.status === "running") {
    if (agent.role === "review") return "AI_REVIEW";
    if (agent.role === "fix" || agent.role === "test") return "FIXING";
    if (tests.some((run) => run.status === "running")) return "VALIDATING";
    return "IMPLEMENTING";
  }

  if (latestFailed(tests) && !pr) return "VALIDATING";

  if (pr) {
    if (needsFix(pr, tests, findings)) return "FIXING";
    if (allAutomatedGreen(evidence)) {
      if (humanReviewRequired && !humanApproved) return "HUMAN_REVIEW";
      return "READY_TO_MERGE";
    }
    return "PR_OPEN";
  }

  if (agent?.status === "completed" && agent.role === "implementation") return "VALIDATING";
  if ((evidence.readiness?.score ?? 0) >= 70 || workItem.statusGroup === "ready")
    return "AGENT_READY";
  if (workItem.statusGroup === "active") return "IMPLEMENTING";
  return "BACKLOG";
}

export function recommend(evidence: TaskEvidence, state: DexTaskState): Recommendation {
  const taskId = evidence.workItem.id;
  const title = evidence.workItem.title;

  if (state === "FAILED") {
    return { taskId, title, action: "fix", reason: "The last agent run failed.", priority: 10 };
  }
  if (state === "BLOCKED") {
    return {
      taskId,
      title,
      action: "wait",
      reason: evidence.blockReason ?? "This task is blocked.",
      priority: 20,
    };
  }
  if (state === "FIXING") {
    return {
      taskId,
      title,
      action: "fix",
      reason: fixReason(evidence),
      priority: 30,
    };
  }
  if (state === "VALIDATING") {
    return {
      taskId,
      title,
      action: "test",
      reason: "Local validation still needs to pass.",
      priority: 40,
    };
  }
  if (state === "IMPLEMENTING") {
    return {
      taskId,
      title,
      action: "attach",
      reason: "An agent is already implementing this.",
      priority: 50,
    };
  }
  if (state === "AI_REVIEW") {
    return { taskId, title, action: "review", reason: "Review is in progress.", priority: 55 };
  }
  if (state === "PR_OPEN") {
    return {
      taskId,
      title,
      action: "review",
      reason: "A PR exists and still needs Dex review.",
      priority: 60,
    };
  }
  if (state === "HUMAN_REVIEW") {
    return {
      taskId,
      title,
      action: "request-review",
      reason: "Automated gates are green. Human approval is still required.",
      priority: 70,
    };
  }
  if (state === "READY_TO_MERGE") {
    return {
      taskId,
      title,
      action: "merge",
      reason: "All configured gates are green.",
      priority: 80,
    };
  }
  if (state === "AGENT_READY") {
    return {
      taskId,
      title,
      action: "start",
      reason: "This task is ready for an implementation agent.",
      priority: 90,
    };
  }
  if ((evidence.readiness?.score ?? 0) < 70) {
    return {
      taskId,
      title,
      action: "enrich",
      reason: "The ticket is not agent-ready yet.",
      priority: 100,
    };
  }
  return {
    taskId,
    title,
    action: "idle",
    reason: "Nothing obvious. Suspicious. I'll allow it.",
    priority: 1000,
  };
}

export function allAutomatedGreen(evidence: TaskEvidence) {
  const pr = evidence.pr;
  if (!pr) return false;
  const checksGreen =
    pr.checks.length === 0 || pr.checks.every((check) => check.status === "passed");
  const conversationsGreen = pr.conversations.every((item) => item.resolved);
  const findingsGreen = evidence.findings.every(
    (item) => item.status !== "open" || item.severity === "info",
  );
  const testsGreen =
    evidence.tests.length === 0 ||
    latestTestsByName(evidence.tests).every((run) => run.status === "passed");
  return checksGreen && conversationsGreen && findingsGreen && testsGreen && pr.state === "open";
}

function needsFix(pr: PullRequest, tests: TestRunRecord[], findings: TaskEvidence["findings"]) {
  if (pr.checks.some((check) => check.status === "failed")) return true;
  if (pr.conversations.some((item) => !item.resolved)) return true;
  if (findings.some((item) => item.status === "open" && item.severity !== "info")) return true;
  if (latestFailed(tests)) return true;
  return false;
}

function latestFailed(tests: TestRunRecord[]) {
  return latestTestsByName(tests).some((run) => run.status === "failed");
}

export function latestTestsByName(tests: TestRunRecord[]): TestRunRecord[] {
  const map = new Map<string, TestRunRecord>();
  for (const run of [...tests].sort((a, b) => b.startedAt.localeCompare(a.startedAt))) {
    if (!map.has(run.name)) map.set(run.name, run);
  }
  return [...map.values()];
}

function fixReason(evidence: TaskEvidence) {
  const bits: string[] = [];
  const unresolved = evidence.pr?.conversations.filter((item) => !item.resolved).length ?? 0;
  const failedChecks = evidence.pr?.checks.filter((item) => item.status === "failed").length ?? 0;
  if (unresolved)
    bits.push(`${unresolved} unresolved review comment${unresolved === 1 ? "" : "s"}`);
  if (failedChecks) bits.push(`${failedChecks} failing check${failedChecks === 1 ? "" : "s"}`);
  if (latestFailed(evidence.tests)) bits.push("failing local tests");
  return bits.join(" · ") || "This work still needs a fix agent.";
}

export function stateLabel(state: DexTaskState) {
  return state.toLowerCase().replaceAll("_", " ");
}
