import { ansi, symbol } from "./ansi.ts";
import type { Forgotten } from "./dex.ts";
import { DexError } from "./errors.ts";
import type {
  Board,
  IdeaStatus,
  IdeaView,
  LookEpic,
  LookIdea,
  LookIdeas,
  LookSpec,
  LookSubtask,
} from "./types.ts";
import type { LookResult } from "./wizard.ts";

export function printError(error: unknown) {
  if (error instanceof DexError) {
    console.error(error.format());
    return;
  }
  console.error(error instanceof Error ? error.message : String(error));
  if (process.env.DEX_DEBUG && error instanceof Error && error.stack) console.error(error.stack);
}

export function describeForgotten(result: Forgotten) {
  const parts = (Object.entries(result.removed) as Array<[string, number]>)
    .filter(([, count]) => count > 0)
    .map(([table, count]) => `${count} ${count === 1 ? table.replace(/s$/, "") : table}`);
  const what = result.spec ? `${result.spec.toUpperCase()} on ${result.key}` : result.key;
  return `Forgot ${what}: ${parts.join(", ") || "nothing"}.`;
}

export function printLook(look: LookResult) {
  switch (look.target) {
    case "ideas":
      return printLookIdeas(look.result);
    case "idea":
      return printLookIdea(look.result);
    case "spec":
      return printLookSpec(look.result);
    case "epic":
      return printLookEpic(look.result);
    case "subtask":
      return printLookSubtask(look.result);
  }
}

export function printLookIdeas(look: LookIdeas) {
  console.log(`Jira project  ${look.project || "(set discovery.project)"}`);
  console.log(`JQL           ${look.jql || "(set discovery.jql)"}`);
  console.log(`Maturity      ${look.maturityField}  [${look.maturityOrder.join(", ")}]`);
  console.log(`Fields        ${look.fields.join(", ")}`);
  if (look.thisCodebase) console.log(`This repo     ${look.thisCodebase}`);
  if (look.codebases?.length) {
    console.log("Codebases");
    for (const entry of look.codebases) {
      const values = entry.values.join(", ") || "(none)";
      const dest = [entry.deliveryProject, entry.confluenceSpace].filter(Boolean).join(" / ");
      console.log(
        `  ${entry.id}  ${entry.field}=${values}${dest ? `  ${dest}` : ""}${entry.root ? `  ${entry.root}` : ""}`,
      );
    }
  }
  console.log(look.rankHint);
}

export function printLookIdea(look: LookIdea) {
  console.log(look.key);
  console.log(look.fetch);
  if (look.cached) printIdeaView(look.cached);
}

export function printLookSpec(look: LookSpec) {
  console.log(`${look.kind.toUpperCase()} for ${look.ideaKey}`);
  console.log(`Codebase ${look.codebase}`);
  console.log(`Space   ${look.space || "(set confluence.space)"}`);
  console.log(`Parent  ${look.parentPage}`);
  console.log(`Title   ${look.title}`);
  console.log();
  console.log(look.remoteLink);
  console.log();
  console.log(look.template);
}

export function printLookEpic(look: LookEpic) {
  console.log(`Epic for ${look.ideaKey}`);
  console.log(`Codebase ${look.codebase}`);
  console.log(`Project  ${look.deliveryProject || "(set delivery.project)"}`);
  console.log(`Type     ${look.epicType}`);
  console.log(`Link     ${look.linkType}`);
  console.log(look.recipe);
}

export function printLookSubtask(look: LookSubtask) {
  console.log(`Subtask under ${look.epicKey}`);
  console.log(`Type     ${look.subtaskType}`);
  console.log(`Base     ${look.baseBranch}`);
  console.log(`Branch   ${look.branch}`);
  console.log(`Repo     ${look.codebase}  ${look.repoRoot}`);
  console.log(look.dodFormat);
}

export function printIdeas(name: string, views: IdeaView[], lastIngestAt?: string) {
  console.log(ansi.bold(name));
  if (lastIngestAt) console.log(ansi.dim(`Last ingest  ${lastIngestAt}`));
  if (!views.length) {
    console.log("No ideas recorded. Use look_ideas, then record_ideas.");
    return;
  }
  for (const view of views) {
    const bar = percent(view.completeness.overall);
    const claim = view.claims[0] ? `  ${view.claims[0].agent} on ${view.claims[0].subtaskKey}` : "";
    console.log(
      `${view.idea.key.padEnd(8)} ${view.idea.maturity.padEnd(7)} ${bar}  ${oneLine(view.idea.title)}${claim}`,
    );
  }
}

export function printStatus(status: IdeaStatus) {
  printIdeaView(status);
  console.log();
  console.log(ansi.bold("Next"));
  console.log(status.why);
  if (status.recommended) {
    console.log(`${symbol("ok")} recommended  ${status.recommended.label}`);
  }
  for (const option of status.options) {
    if (option.id === status.recommended?.id) continue;
    console.log(`${symbol("skip")} also         ${option.label}`);
  }
}

export function printIdeaView(view: IdeaView) {
  const item = view.idea;
  console.log(ansi.bold(`${item.key}  ${item.title}`));
  console.log(`maturity  ${item.maturity}   jira  ${item.status}`);
  console.log(
    `complete  ${percent(view.completeness.overall)}   PRD ${tick(view.completeness.prd)}  TRD ${tick(view.completeness.trd)}  epics ${view.completeness.epicCount}  tasks ${view.completeness.subtasksDone}/${view.completeness.subtasksTotal}  DoD ${view.completeness.dodDone}/${view.completeness.dodTotal}`,
  );
  if (view.specs.length) {
    console.log("specs");
    for (const spec of view.specs) {
      console.log(`  ${spec.kind.toUpperCase()}  ${spec.url ?? spec.title}`);
    }
  }
  for (const epic of view.epics) {
    console.log(`epic ${epic.key}  ${epic.status}  ${epic.title}`);
    for (const subtask of epic.subtasks) {
      const dod = `${subtask.dod.filter((item) => item.done).length}/${subtask.dod.length}`;
      const claim = subtask.claim
        ? `  ${subtask.claim.agent}${subtask.claimStale ? " (stale)" : ""}`
        : "";
      const scope = subtask.codebases?.length ? `  ${subtask.codebases.join(",")}` : "";
      const elsewhere = subtask.here === false ? "  (other repo)" : "";
      console.log(
        `  ${subtask.key}  ${subtask.status}  ${dod}  ${subtask.branch}${scope}${elsewhere}${claim}`,
      );
    }
  }
}

export function printBoard(board: Board) {
  console.log(ansi.bold(board.projectName));
  console.log(
    ansi.dim(
      `${board.lastIngestAt ? `ingest ${board.lastIngestAt}` : "no ingest"}   claims ${board.openClaims}${board.ingestStale ? "   stale" : ""}`,
    ),
  );
  for (const column of board.columns) {
    console.log();
    console.log(ansi.bold(column.maturity));
    if (!column.ideas.length) {
      console.log(ansi.dim("  No ideas recorded in this column."));
      continue;
    }
    for (const view of column.ideas) {
      const claim = view.claims[0]
        ? `  ${view.claims[0].agent} on ${view.claims[0].subtaskKey}`
        : "";
      console.log(
        `  ${view.idea.key}  ${percent(view.completeness.overall)}  ${oneLine(view.idea.title)}${claim}`,
      );
    }
  }
}

export function printDoctor(checks: Array<{ name: string; ok: boolean; detail: string }>) {
  console.log(ansi.bold("Dex doctor"));
  for (const check of checks) {
    console.log(`${check.ok ? symbol("ok") : symbol("fail")}  ${check.name}  ${check.detail}`);
  }
}

function percent(value: number) {
  return `${Math.round(value * 100)}%`.padStart(4);
}

function tick(value: boolean) {
  return value ? "yes" : "no";
}

function oneLine(value: string) {
  return value.replace(/\s+/g, " ").trim();
}
