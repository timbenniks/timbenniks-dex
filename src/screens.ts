import { asAcpPermission } from "./acp";
import { stateLabel } from "./state";
import type { DexEvent, TaskSnapshot } from "./types";

export function externalOpenTarget(screen: string, snapshot?: TaskSnapshot) {
  if (!snapshot) return undefined;
  const worktree = snapshot.evidence.worktree?.path;
  if (screen === "agents" && worktree) return { kind: "path" as const, target: worktree };
  const url = snapshot.evidence.pr?.url ?? snapshot.evidence.workItem.url;
  if (url) return { kind: "url" as const, target: url };
  if (worktree) return { kind: "path" as const, target: worktree };
  return undefined;
}

export type ReviewTarget = { file?: string; line?: number; title: string };

export function compactDetail(snapshot: TaskSnapshot) {
  const item = snapshot.evidence.workItem;
  const pr = snapshot.evidence.pr;
  const lines = [
    item.id,
    item.title,
    "",
    `State            ${stateLabel(snapshot.state)}`,
    `Jira             ${item.status}`,
    `Readiness        ${snapshot.evidence.readiness?.score ?? "n/a"}%`,
    `Branch           ${snapshot.evidence.worktree?.branch ?? "none"}`,
    `PR               ${pr ? `#${pr.number}` : "none"}`,
    `CI               ${ciLabel(snapshot)}`,
    `Reviews          ${reviewLabel(snapshot)}`,
    `Human review     ${humanLabel(snapshot)}`,
    "",
    "Suggested",
    snapshot.recommendation.reason,
  ];
  const layers = snapshot.evidence.changeStack?.cohorts.flatMap((cohort) => cohort.layers) ?? [];
  if (layers.length) {
    lines.push("", "Change stack");
    for (const [index, layer] of layers.entries()) {
      lines.push(`${index + 1}. ${layer.name}`);
      for (const file of layer.files.slice(0, 4)) lines.push(`   ${file}`);
    }
  }
  if (snapshot.evidence.acceptance?.length) {
    lines.push("", "Acceptance");
    for (const check of snapshot.evidence.acceptance) {
      lines.push(`${tick(check.state)} ${check.criterion}`);
    }
  }
  return lines.join("\n");
}

export function workDetail(snapshot: TaskSnapshot) {
  const item = snapshot.evidence.workItem;
  const pr = snapshot.evidence.pr;
  const agent = snapshot.evidence.agent;
  const lines = [
    item.id,
    item.title,
    "",
    `State            ${stateLabel(snapshot.state)}`,
    `Jira             ${item.status}`,
    `Readiness        ${snapshot.evidence.readiness?.score ?? "n/a"}%`,
    `Branch           ${snapshot.evidence.worktree?.branch ?? "none"}`,
    `Worktree         ${snapshot.evidence.worktree?.path ?? "none"}`,
    `PR               ${pr ? `#${pr.number}  ${pr.title}` : "none"}`,
    `Tests            ${testLabel(snapshot)}`,
    `Agent            ${agent ? `${agent.agent} · ${agent.role} · ${agent.status}` : "none"}`,
    `Human review     ${humanLabel(snapshot)}`,
    "",
    "Suggested",
    `${snapshot.recommendation.action} — ${snapshot.recommendation.reason}`,
  ];
  const checks = snapshot.evidence.readiness?.checks ?? [];
  if (checks.length) {
    lines.push("", "Readiness");
    for (const check of checks) lines.push(`${tick(check.state)} ${check.label}`);
  }
  if (item.description?.trim()) {
    lines.push("", "Objective");
    lines.push(...item.description.trim().split(/\r?\n/).slice(0, 14));
  }
  if (snapshot.evidence.acceptance?.length) {
    lines.push("", "Acceptance");
    for (const check of snapshot.evidence.acceptance) {
      lines.push(`${tick(check.state)} ${check.criterion}`);
    }
  }
  const tests = snapshot.evidence.tests.slice(0, 8);
  if (tests.length) {
    lines.push("", "Recent tests");
    for (const run of tests) lines.push(`${run.status === "passed" ? "✓" : "✗"} ${run.name}`);
  }
  return lines.join("\n");
}

export function prDetail(snapshot: TaskSnapshot) {
  const pr = snapshot.evidence.pr;
  if (!pr) return "No pull request.";
  const unresolved = pr.conversations.filter((item) => !item.resolved);
  const failed = pr.checks.filter((check) => check.status === "failed");
  const passed = pr.checks.filter((check) => check.status === "passed").length;
  const layers = snapshot.evidence.changeStack?.cohorts.flatMap((cohort) => cohort.layers) ?? [];
  const findings = snapshot.evidence.findings.filter((finding) => finding.status === "open");
  const lines = [
    `PR #${pr.number}  ${pr.title}`,
    `+${pr.additions} -${pr.deletions} · ${pr.changedFiles} files · CI ${passed}/${pr.checks.length} · ${unresolved.length} unresolved`,
    `${pr.headRef} → ${pr.baseRef}`,
    `Decision         ${pr.reviewDecision ?? "n/a"}`,
    `Mergeable        ${pr.mergeable === false ? "no" : "yes"}`,
    "",
  ];
  if (layers.length) {
    lines.push("Change stack");
    for (const [index, layer] of layers.entries()) {
      lines.push(`${index + 1} ${layer.name}`);
      for (const file of layer.files.slice(0, 6)) lines.push(`  ${file}`);
    }
    lines.push("");
  }
  if (failed.length || unresolved.length || findings.length) {
    lines.push("Needs attention");
    for (const check of failed)
      lines.push(`! ${check.name}${check.description ? `  ${check.description}` : ""}`);
    if (unresolved.length)
      lines.push(`! ${unresolved.length} review comment${unresolved.length === 1 ? "" : "s"}`);
    for (const finding of findings.slice(0, 6)) {
      const loc = finding.file ? `  ${finding.file}:${finding.startLine ?? "?"}` : "";
      lines.push(`! ${finding.title}${loc}`);
    }
    lines.push("");
  }
  lines.push("Files");
  for (const file of (pr.files ?? []).slice(0, 12)) lines.push(`  ${file}`);
  if (unresolved.length) {
    lines.push("", "Reviews");
    for (const comment of unresolved.slice(0, 8)) {
      lines.push(
        `  ${comment.file ?? "comment"}:${comment.line ?? "?"}  ${firstLine(comment.body)}`,
      );
    }
  }
  const tests = snapshot.evidence.tests.slice(0, 6);
  if (tests.length) {
    lines.push("", "Tests");
    for (const run of tests) lines.push(`  ${run.status === "passed" ? "✓" : "✗"} ${run.name}`);
  }
  if (snapshot.evidence.agent) {
    const agent = snapshot.evidence.agent;
    lines.push("", "Agent runs");
    lines.push(`  ${agent.agent}  ${agent.role}  ${agent.status}`);
  }
  lines.push("", "F Fix   R Review   D Diff   O GitHub");
  return lines.join("\n");
}

export function agentDetail(snapshot: TaskSnapshot) {
  const agent = snapshot.evidence.agent;
  if (!agent) return "No agent session.";
  const elapsed = Date.now() - new Date(agent.startedAt).getTime();
  const minutes = Math.max(0, Math.round(elapsed / 60000));
  const lines = [
    agent.agent,
    "",
    `Task        ${snapshot.evidence.workItem.id}`,
    `Role        ${agent.role}`,
    `Runtime     ${agent.runtime}`,
    `Status      ${agent.status}`,
    `Elapsed     ${minutes}m`,
    `Worktree    ${snapshot.evidence.worktree?.path ?? "none"}`,
    `Branch      ${snapshot.evidence.worktree?.branch ?? "none"}`,
  ];
  const activity =
    typeof agent.metadata?.lastActivity === "string" ? agent.metadata.lastActivity : undefined;
  const activities = Array.isArray(agent.metadata?.activities)
    ? agent.metadata.activities.filter((line): line is string => typeof line === "string")
    : [];
  if (activities.length) {
    lines.push("", "Activity");
    for (const line of activities.slice(-8)) lines.push(`  ${line}`);
  } else if (activity) {
    lines.push(`Activity    ${activity}`);
  }
  if (typeof agent.metadata?.updates === "number") {
    lines.push(`Updates     ${agent.metadata.updates}`);
  }
  const pending = asAcpPermission(agent.metadata?.pendingPermission);
  if (pending) {
    lines.push("", "Permission needed");
    lines.push(`  ${pending.title}`);
  }
  lines.push("", "A Attach   X Stop   O Worktree");
  return lines.join("\n");
}

export function homeCopy(snapshots: TaskSnapshot[], events: DexEvent[], selected = 0) {
  const attention = snapshots.filter((snapshot) =>
    ["FIXING", "FAILED", "BLOCKED", "HUMAN_REVIEW"].includes(snapshot.state),
  );
  const current =
    attention[Math.min(Math.max(0, selected), Math.max(0, attention.length - 1))] ??
    [...snapshots].sort(
      (left, right) => left.recommendation.priority - right.recommendation.priority,
    )[0];
  const list = attention.length
    ? attention
        .map((snapshot, index) => {
          const item = snapshot.evidence.workItem;
          const prefix = index === selected ? "▸ " : "  ";
          return `${prefix}${item.id}  ${stateLabel(snapshot.state)}\n    ${item.title}`;
        })
        .join("\n")
    : "Quiet queue.\nNothing needs attention.";
  const recent = events.length
    ? events.slice(0, 8).map((event) => {
        const time = new Date(event.timestamp).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        });
        return `${time}  ${event.summary}`;
      })
    : ["(none)"];
  const detail = current
    ? [compactDetail(current), "", "Recent", ...recent].join("\n")
    : ["No recommended action.", "", "Recent", ...recent].join("\n");
  return { list, detail, attention, current };
}

export function reviewTargets(snapshot: TaskSnapshot): ReviewTarget[] {
  const findings = snapshot.evidence.findings
    .filter((finding) => finding.status === "open")
    .map((finding) => ({
      file: finding.file,
      line: finding.startLine,
      title: finding.title,
    }));
  const comments = (snapshot.evidence.pr?.conversations ?? [])
    .filter((comment) => !comment.resolved)
    .map((comment) => ({
      file: comment.file,
      line: comment.line,
      title: firstLine(comment.body),
    }));
  return [...findings, ...comments];
}

function ciLabel(snapshot: TaskSnapshot) {
  const pr = snapshot.evidence.pr;
  if (!pr) return "n/a";
  return `${pr.checks.filter((check) => check.status === "passed").length}/${pr.checks.length}`;
}

function reviewLabel(snapshot: TaskSnapshot) {
  const pr = snapshot.evidence.pr;
  if (!pr) return "n/a";
  return `${pr.conversations.filter((item) => !item.resolved).length} unresolved`;
}

function humanLabel(snapshot: TaskSnapshot) {
  if (snapshot.evidence.humanApproved) return "approved";
  if (snapshot.evidence.humanReviewRequired) return "pending";
  return "n/a";
}

function testLabel(snapshot: TaskSnapshot) {
  const tests = snapshot.evidence.tests;
  if (!tests.length) return "none";
  const passed = tests.filter((run) => run.status === "passed").length;
  return `${passed}/${tests.length} passed`;
}

function tick(state: string) {
  if (state === "pass" || state === "passed") return "✓";
  if (state === "warn") return "⚠";
  return "✗";
}

function firstLine(text: string) {
  return text.split("\n")[0] ?? text;
}

export function permissionPrompt(input: {
  taskId: string;
  agent?: string;
  title: string;
  tool?: string;
  options: Array<{ optionId: string; name: string; kind?: string }>;
  selected: number;
}) {
  const lines = ["Permission", "", `${input.taskId}${input.agent ? ` · ${input.agent}` : ""}`];
  lines.push(input.title);
  if (input.tool) lines.push(input.tool);
  lines.push("");
  const options = input.options.length
    ? input.options
    : [{ optionId: "cancel", name: "Cancel", kind: "reject_once" }];
  for (const [index, option] of options.entries()) {
    lines.push(`${index === input.selected ? "▸ " : "  "}${option.name}`);
  }
  lines.push("", "y/↵ allow   n/esc deny   j/k select");
  return lines.join("\n");
}
