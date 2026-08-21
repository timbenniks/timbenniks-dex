import { ansi, pad, symbol } from "./ansi";
import type { Dex } from "./dex";
import { formatDiff } from "./diff";
import type { EnrichmentProposal } from "./enrich";
import { greeting, mascot } from "./personality";
import { type deriveState, latestTestsByName, stateLabel } from "./state";
import type {
  AcceptanceCheck,
  AgentSession,
  ChangeStack,
  CheckResult,
  DexEvent,
  PullRequest,
  ReadinessAssessment,
  Recommendation,
  TaskSnapshot,
  TestRunRecord,
  WorkItem,
} from "./types";
import { VERSION } from "./version";

export function printDoctor(checks: Awaited<ReturnType<typeof import("./doctor").doctor>>) {
  console.log(ansi.bold("Dex doctor"));
  console.log();
  for (const check of checks) {
    const mark = check.ok ? symbol("ok") : check.warning ? symbol("warn") : symbol("fail");
    console.log(`${mark} ${pad(check.label, 22)} ${ansi.dim(check.detail ?? "")}`);
  }
  const warnings = checks.filter((check) => !check.ok);
  if (warnings.length) {
    console.log();
    console.log(ansi.yellow(`${warnings.length} warning${warnings.length === 1 ? "" : "s"}`));
  }
}

export function printTasks(
  projectName: string,
  items: WorkItem[],
  snapshots: TaskSnapshot[],
  cached?: boolean,
) {
  console.log(ansi.bold(projectName));
  if (cached) console.log(ansi.yellow("Showing cached work items. Remote sync failed."));
  console.log();
  if (!items.length) {
    console.log(ansi.dim("No work items. Either the queue is empty or Dex is not connected."));
    return;
  }
  for (const snapshot of snapshots) {
    const item = snapshot.evidence.workItem;
    const mark = glyphFor(snapshot.state);
    console.log(
      `${mark} ${ansi.bold(item.id)}  ${item.title.padEnd(28).slice(0, 28)}  ${ansi.dim(stateLabel(snapshot.state))}  ${ansi.dim(item.status)}`,
    );
  }
}

export function printStatus(snapshot: TaskSnapshot) {
  const { evidence, state, recommendation } = snapshot;
  const item = evidence.workItem;
  console.log(ansi.bold(`${item.id} · ${item.title}`));
  console.log();
  console.log(ansi.dim("STATUS"));
  console.log(stateLabel(state));
  console.log();
  console.log(ansi.dim("IMPLEMENTATION"));
  console.log(
    `${evidence.worktree ? symbol("ok") : symbol("skip")} branch${evidence.worktree ? ` ${evidence.worktree.branch}` : ""}`,
  );
  console.log(
    `${evidence.pr ? symbol("ok") : symbol("skip")} PR${evidence.pr ? ` #${evidence.pr.number}` : ""}`,
  );
  console.log();
  console.log(ansi.dim("VALIDATION"));
  if (!evidence.tests.length) console.log(`${symbol("skip")} no local runs yet`);
  for (const run of latestTestsByName(evidence.tests)) {
    console.log(
      `${run.status === "passed" ? symbol("ok") : symbol("fail")} ${run.name}${run.durationMs ? ansi.dim(`  ${ms(run.durationMs)}`) : ""}`,
    );
  }
  console.log();
  console.log(ansi.dim("CI"));
  printChecks(evidence.pr?.checks ?? []);
  console.log();
  console.log(ansi.dim("REVIEWS"));
  const unresolved = evidence.pr?.conversations.filter((item) => !item.resolved).length ?? 0;
  console.log(`${unresolved === 0 ? symbol("ok") : symbol("fail")} ${unresolved} unresolved`);
  console.log(`${evidence.humanApproved ? symbol("ok") : symbol("skip")} Human approval`);
  if (evidence.acceptance?.length) {
    console.log();
    console.log(ansi.dim("ACCEPTANCE"));
    for (const check of evidence.acceptance) {
      const mark =
        check.state === "pass"
          ? symbol("ok")
          : check.state === "warn"
            ? symbol("warn")
            : symbol("fail");
      console.log(`${mark} ${check.criterion}`);
    }
  }
  console.log();
  console.log(ansi.dim("JIRA"));
  console.log(item.status);
  console.log();
  console.log(ansi.dim("NEXT"));
  console.log(recommendation.reason);
}

export function printHome(input: {
  projectName: string;
  snapshots: TaskSnapshot[];
  recommendation?: Recommendation;
}) {
  const attention = input.snapshots.filter((snapshot) =>
    ["FIXING", "FAILED", "BLOCKED", "HUMAN_REVIEW"].includes(snapshot.state),
  );
  console.log(ansi.bold(`Dex · ${input.projectName}`));
  console.log(ansi.dim(`v${VERSION}`));
  console.log();
  console.log(greeting());
  console.log(
    attention.length
      ? `${attention.length} thing${attention.length === 1 ? "" : "s"} need attention.`
      : "No blockers. Suspicious. I'll allow it.",
  );
  console.log();
  console.log(ansi.dim("WORKING"));
  const working = input.snapshots.filter(
    (snapshot) =>
      snapshot.state === "IMPLEMENTING" ||
      snapshot.state === "VALIDATING" ||
      snapshot.state === "AI_REVIEW",
  );
  if (!working.length) console.log(ansi.dim("  (none)"));
  for (const snapshot of working) {
    const agent = snapshot.evidence.agent;
    console.log(
      `  ${symbol("active")} ${snapshot.evidence.workItem.id}  ${snapshot.evidence.workItem.title}  ${ansi.dim(agent?.agent ?? "")}`,
    );
  }
  console.log();
  console.log(ansi.dim("NEEDS ATTENTION"));
  if (!attention.length) console.log(ansi.dim("  (none)"));
  for (const snapshot of attention) {
    console.log(
      `  ${symbol("warn")} ${snapshot.evidence.workItem.id}  ${snapshot.evidence.workItem.title}  ${ansi.dim(snapshot.recommendation.reason)}`,
    );
  }
  console.log();
  console.log(ansi.dim("READY"));
  const ready = input.snapshots.filter((snapshot) => snapshot.state === "AGENT_READY");
  if (!ready.length) console.log(ansi.dim("  (none)"));
  for (const snapshot of ready) {
    console.log(
      `  ${symbol("skip")} ${snapshot.evidence.workItem.id}  ${snapshot.evidence.workItem.title}`,
    );
  }
  if (input.recommendation) {
    console.log();
    console.log(ansi.dim("BEST NEXT"));
    console.log(`  ${input.recommendation.taskId ?? ""}  ${input.recommendation.reason}`);
  }
}

export function printReadiness(id: string, assessment: ReadinessAssessment) {
  console.log(ansi.bold(id));
  console.log();
  console.log(`Agent readiness     ${assessment.score}%`);
  console.log();
  for (const check of assessment.checks) {
    const mark =
      check.state === "pass"
        ? symbol("ok")
        : check.state === "warn"
          ? symbol("warn")
          : symbol("fail");
    console.log(`${mark} ${pad(check.label, 28)} ${ansi.dim(check.reason ?? "")}`);
  }
  if (assessment.suggestions.length) {
    console.log();
    for (const suggestion of assessment.suggestions) console.log(ansi.dim(`- ${suggestion}`));
  }
}

export function printPr(pr: PullRequest, stack?: ChangeStack) {
  console.log(ansi.bold(`PR #${pr.number}  ${pr.title}`));
  console.log(ansi.dim(`${pr.url}`));
  console.log(
    `+${pr.additions} -${pr.deletions} · ${pr.changedFiles} files · ${pr.headRef} → ${pr.baseRef}`,
  );
  console.log();
  printChecks(pr.checks);
  const unresolved = pr.conversations.filter((item) => !item.resolved);
  console.log();
  console.log(ansi.dim("REVIEWS"));
  console.log(`${unresolved.length} unresolved · decision ${pr.reviewDecision ?? "n/a"}`);
  for (const conversation of unresolved) {
    console.log(
      `  ${symbol("warn")} ${conversation.file ?? "comment"}:${conversation.line ?? "?"}  ${conversation.body.split("\n")[0]}`,
    );
  }
  const layers = stack?.cohorts.flatMap((cohort) => cohort.layers) ?? [];
  if (layers.length) {
    console.log();
    console.log(ansi.dim("CHANGE STACK"));
    for (const [index, layer] of layers.entries()) {
      console.log(`${index + 1}. ${layer.name}  ${ansi.dim(layer.summary)}`);
      for (const file of layer.files.slice(0, 8)) console.log(`   ${file}`);
    }
  }
}

export function printPrDiff(pr: PullRequest, raw: string, stack?: ChangeStack) {
  printPr(pr, stack);
  console.log();
  console.log(ansi.dim("DIFF"));
  if (!raw.trim()) {
    console.log(ansi.dim("No diff available."));
    return;
  }
  console.log(formatDiff(raw));
}

export function printSessions(active: AgentSession[], recent: AgentSession[]) {
  console.log(ansi.dim("ACTIVE"));
  if (!active.length) console.log(ansi.dim("  (none)"));
  for (const run of active) {
    console.log(
      `  ${symbol("active")} ${run.workItemId}  ${run.agent}  ${run.role}  ${elapsed(run.startedAt)}`,
    );
  }
  console.log();
  console.log(ansi.dim("RECENT"));
  if (!recent.length) console.log(ansi.dim("  (none)"));
  for (const run of recent) {
    const mark = run.status === "completed" ? symbol("ok") : symbol("fail");
    console.log(`  ${mark} ${run.workItemId}  ${run.agent}  ${run.role}  ${run.status}`);
  }
}

export function printTests(runs: TestRunRecord[]) {
  console.log(ansi.bold("Validation"));
  console.log();
  if (!runs.length) {
    console.log(
      ansi.dim("No test commands configured. Add them under tests.commands in .dex/project.yaml."),
    );
    return;
  }
  for (const run of runs) {
    const mark = run.status === "passed" ? symbol("ok") : symbol("fail");
    console.log(
      `${mark} ${pad(run.name, 14)} ${run.status === "passed" ? ansi.green("pass") : ansi.red("fail")}  ${ansi.dim(ms(run.durationMs ?? 0))}`,
    );
  }
}

export function printHistory(events: DexEvent[]) {
  if (!events.length) {
    console.log(ansi.dim("No events yet. Dex will remember once work starts."));
    return;
  }
  for (const event of events.slice(0, 40)) {
    const time = new Date(event.timestamp).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
    console.log(`${ansi.dim(time)}  ${event.summary}`);
  }
}

export function printNext(recommendation: Recommendation) {
  console.log(ansi.bold("Best next action"));
  console.log();
  if (recommendation.taskId)
    console.log(`${recommendation.taskId} · ${recommendation.title ?? ""}`);
  console.log();
  console.log(ansi.dim("Reason"));
  console.log(recommendation.reason);
  console.log();
  console.log(ansi.dim("Recommended"));
  console.log(recommendation.action);
}

export function printEnrichment(
  proposal: EnrichmentProposal,
  before?: number,
  after?: number,
  applied?: boolean,
) {
  console.log(ansi.bold(`Proposed Jira update · ${proposal.workItemId}`));
  if (before != null && after != null) {
    console.log(`Readiness ${before}% → ${after}%`);
  }
  console.log(applied ? ansi.green("Applied.") : ansi.dim("Proposal only."));
  console.log();
  console.log(ansi.dim("Goal"));
  console.log(proposal.goal);
  console.log();
  console.log(ansi.dim("Acceptance criteria"));
  for (const line of proposal.acceptanceCriteria) console.log(`+ ${line}`);
}

export function printAcceptance(checks: AcceptanceCheck[]) {
  console.log(ansi.dim("Acceptance criteria"));
  for (const check of checks) {
    const mark =
      check.state === "pass"
        ? symbol("ok")
        : check.state === "warn"
          ? symbol("warn")
          : symbol("fail");
    console.log(`${mark} ${check.criterion}`);
  }
}

export function printError(error: unknown) {
  if (
    error &&
    typeof error === "object" &&
    "format" in error &&
    typeof error.format === "function"
  ) {
    console.error(error.format());
    return;
  }
  console.error(error instanceof Error ? error.message : String(error));
}

function printChecks(checks: CheckResult[]) {
  if (!checks.length) {
    console.log(`${symbol("skip")} no checks`);
    return;
  }
  const passed = checks.filter((check) => check.status === "passed").length;
  console.log(
    `${passed === checks.length ? symbol("ok") : symbol("fail")} ${passed}/${checks.length}`,
  );
  for (const check of checks) {
    const mark =
      check.status === "passed"
        ? symbol("ok")
        : check.status === "failed"
          ? symbol("fail")
          : symbol("wait");
    console.log(
      `  ${mark} ${check.name}${check.description ? ansi.dim(`  ${check.description}`) : ""}`,
    );
  }
}

function glyphFor(state: ReturnType<typeof deriveState>) {
  if (state === "IMPLEMENTING" || state === "AI_REVIEW") return symbol("active");
  if (state === "VALIDATING") return symbol("wait");
  if (state === "FIXING" || state === "FAILED" || state === "BLOCKED") return symbol("warn");
  if (state === "DONE" || state === "READY_TO_MERGE") return symbol("ok");
  return symbol("skip");
}

function ms(value: number) {
  return value >= 1000 ? `${(value / 1000).toFixed(1)}s` : `${value}ms`;
}

function elapsed(startedAt: string) {
  const delta = Date.now() - new Date(startedAt).getTime();
  const minutes = Math.max(1, Math.round(delta / 60000));
  return `${minutes}m`;
}

export function footer(keys: string) {
  return ansi.dim(keys);
}

export { mascot };
export async function printDashboard(dex: Dex) {
  const project = await dex.resolveProject();
  await dex.sync(Promise.resolve(project));
  const snapshots = await dex.snapshots(project);
  const next = snapshots
    .map((snapshot) => snapshot.recommendation)
    .sort((a, b) => a.priority - b.priority)[0];
  printHome({ projectName: project.config.project.name, snapshots, recommendation: next });
}
