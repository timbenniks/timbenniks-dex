import { currentCodebase, subtaskIsHere, treeIsScoped } from "./codebase.ts";
import type { LoadedProject } from "./config.ts";
import type { DexDb } from "./db.ts";
import type {
  Board,
  BoardColumn,
  Claim,
  Completeness,
  EpicView,
  Idea,
  IdeaStatus,
  IdeaView,
  Spec,
  StatusOption,
  Subtask,
  SubtaskView,
} from "./types.ts";

const DONE = /^(done|closed|resolved|complete)$/i;

export function isDone(status: string) {
  return DONE.test(status.trim());
}

export function hoursAgo(iso: string, now = Date.now()) {
  return (now - Date.parse(iso)) / 3_600_000;
}

export function claimIsStale(claim: Claim, hours: number, now = Date.now()) {
  return hoursAgo(claim.startedAt, now) > hours;
}

export function completenessOf(view: {
  specs: Spec[];
  epics: Array<{ subtasks: Subtask[] }>;
}): Completeness {
  const prd = view.specs.some((spec) => spec.kind === "prd");
  const trd = view.specs.some((spec) => spec.kind === "trd");
  const specs = (Number(prd) + Number(trd)) / 2;
  const epicCount = view.epics.length;
  const delivery = epicCount > 0 ? 1 : 0;
  const subtasks = view.epics.flatMap((epic) => epic.subtasks);
  const subtasksTotal = subtasks.length;
  const subtasksDone = subtasks.filter((item) => isDone(item.status)).length;
  const work = subtasksTotal === 0 ? 0 : subtasksDone / subtasksTotal;
  const dodTotal = subtasks.reduce((sum, item) => sum + item.dod.length, 0);
  const dodDone = subtasks.reduce(
    (sum, item) => sum + item.dod.filter((row) => row.done).length,
    0,
  );
  const dod = dodTotal === 0 ? 0 : dodDone / dodTotal;
  const overall = (specs + delivery + work + dod) / 4;
  return {
    specs,
    delivery,
    work,
    dod,
    overall,
    prd,
    trd,
    epicCount,
    subtasksDone,
    subtasksTotal,
    dodDone,
    dodTotal,
  };
}

export function loadIdeaView(
  db: DexDb,
  project: LoadedProject,
  key: string,
  now = Date.now(),
): IdeaView | undefined {
  const idea = db.getIdea(project.config.project.id, key);
  if (!idea) return undefined;
  return ideaView(db, project, idea, treeContext(db, project), now);
}

export function loadIdeaViews(db: DexDb, project: LoadedProject, now = Date.now()): IdeaView[] {
  const context = treeContext(db, project);
  return db
    .listIdeas(project.config.project.id)
    .map((idea) => ideaView(db, project, idea, context, now));
}

/** Loaded once per call so building views is not O(ideas x subtasks). */
type TreeContext = {
  scoped: boolean;
  claims: Map<string, Claim>;
};

function treeContext(db: DexDb, project: LoadedProject): TreeContext {
  const projectId = project.config.project.id;
  return {
    scoped: treeIsScoped(db.listSubtasks(projectId)),
    claims: new Map(db.listClaims(projectId).map((claim) => [claim.subtaskKey, claim])),
  };
}

function ideaView(
  db: DexDb,
  project: LoadedProject,
  idea: Idea,
  context: TreeContext,
  now: number,
): IdeaView {
  const projectId = project.config.project.id;
  const staleHours = project.config.serve.claim_stale_after_hours;
  const specs = db.listSpecs(projectId, idea.key);
  const hereId = currentCodebase(project.config);
  const epics: EpicView[] = db.listEpics(projectId, idea.key).map((epic) => {
    const subtasks: SubtaskView[] = db.listSubtasks(projectId, epic.key).map((subtask) => {
      const claim = context.claims.get(subtask.key);
      return {
        ...subtask,
        claim,
        claimStale: claim ? claimIsStale(claim, staleHours, now) : undefined,
        here: subtaskIsHere(subtask, hereId, context.scoped),
      };
    });
    return { ...epic, subtasks };
  });
  const claims = epics.flatMap((epic) =>
    epic.subtasks.flatMap((subtask) => (subtask.claim ? [subtask.claim] : [])),
  );
  return {
    idea,
    specs,
    epics,
    completeness: completenessOf({ specs, epics }),
    claims,
  };
}

export function statusOf(view: IdeaView, siblings: number): IdeaStatus {
  const { completeness } = view;
  const options: StatusOption[] = [];
  let recommended: StatusOption | undefined;
  let why = "Nothing obvious. Ask the user.";

  if (!completeness.prd) {
    recommended = { id: "draft_prd", label: "Draft a PRD" };
    options.push(recommended, { id: "draft_trd", label: "Draft a TRD anyway" });
    why = "No PRD is recorded yet. A TRD is optional.";
  } else if (completeness.epicCount === 0) {
    recommended = { id: "create_epic", label: "Create a delivery epic" };
    options.push(
      recommended,
      completeness.trd ? { id: "wait", label: "Wait" } : { id: "draft_trd", label: "Draft a TRD" },
    );
    why = "A PRD exists and there is no delivery epic yet.";
  } else if (completeness.subtasksTotal === 0) {
    recommended = { id: "create_subtask", label: "Create a subtask" };
    options.push(recommended, { id: "wait", label: "Wait" });
    why = "The epic is recorded. Subtasks are how work starts.";
  } else if (completeness.work < 1) {
    const openHere = view.epics
      .flatMap((epic) => epic.subtasks)
      .find((subtask) => !isDone(subtask.status) && subtask.here !== false);
    const openElsewhere = view.epics
      .flatMap((epic) => epic.subtasks)
      .filter((subtask) => !isDone(subtask.status) && subtask.here === false);
    if (openHere) {
      recommended = {
        id: "start_subtask",
        label: `Work ${openHere.key}`,
      };
      options.push(recommended, { id: "create_subtask", label: "Add another subtask" });
      why = `${openHere.key} is still open on ${openHere.branch} in this codebase.`;
    } else {
      recommended = { id: "create_subtask", label: "Create a subtask for this codebase" };
      options.push(recommended, { id: "wait", label: "Wait" });
      why = openElsewhere.length
        ? `Open work sits in other codebases (${openElsewhere.map((item) => item.key).join(", ")}). Cut a subtask here if this repo should take a slice.`
        : "Subtasks remain, but none are tagged for this codebase.";
    }
  } else {
    recommended = { id: "wait", label: "Wait or pick another idea" };
    options.push(recommended);
    why = "Recorded work on this idea looks finished.";
  }

  if (!options.some((option) => option.id === "wait")) {
    options.push({ id: "wait", label: "Wait" });
  }
  if (siblings > 1 && !options.some((option) => option.id === "pick_idea")) {
    options.push({ id: "pick_idea", label: "Pick another idea" });
  }

  return { ...view, recommended, options, why };
}

export function boardOf(project: LoadedProject, views: IdeaView[], lastIngestAt?: string): Board {
  const order = project.config.discovery.maturity_order;
  const grouped = new Map<string, IdeaView[]>();
  for (const name of order) grouped.set(name, []);
  grouped.set("Unknown", []);
  for (const view of views) {
    const column = grouped.has(view.idea.maturity) ? view.idea.maturity : "Unknown";
    grouped.get(column)!.push(view);
  }
  const columns: BoardColumn[] = [];
  for (const [maturity, ideas] of grouped) {
    if (maturity === "Unknown" && ideas.length === 0) continue;
    columns.push({
      maturity,
      ideas: ideas.sort(
        (a, b) => a.idea.rank - b.idea.rank || a.idea.key.localeCompare(b.idea.key),
      ),
    });
  }
  const staleHours = project.config.serve.ingest_stale_after_hours;
  const ingestStale = lastIngestAt ? hoursAgo(lastIngestAt) > staleHours : views.length === 0;
  const openClaims = views.reduce((sum, view) => sum + view.claims.length, 0);
  return {
    projectName: project.config.project.name,
    projectId: project.config.project.id,
    codebaseId: currentCodebase(project.config),
    lastIngestAt,
    ingestStale,
    openClaims,
    columns,
  };
}
