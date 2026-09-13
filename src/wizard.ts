import type { Dex } from "./dex.ts";
import { DexError } from "./errors.ts";
import { askSelect, askText } from "./prompt.ts";
import { RECORD_KINDS, type RecordArgs } from "./record.ts";
import { specKindSchema } from "./schemas.ts";
import type { LookEpic, LookIdea, LookIdeas, LookSpec, LookSubtask, SpecKind } from "./types.ts";

export const LOOK_TARGETS = ["ideas", "idea", "spec", "epic", "subtask"] as const;
export type LookTarget = (typeof LOOK_TARGETS)[number];

export type LookArgs = {
  target?: string;
  key?: string;
  kind?: string;
  title?: string;
  keyHint?: string;
};

/** Discriminated result so callers can print without casts. */
export type LookResult =
  | { target: "ideas"; result: LookIdeas }
  | { target: "idea"; result: LookIdea }
  | { target: "spec"; result: LookSpec }
  | { target: "epic"; result: LookEpic }
  | { target: "subtask"; result: LookSubtask };

const SPEC_KIND_OPTIONS = [
  { value: "prd", label: "PRD" },
  { value: "trd", label: "TRD" },
  { value: "spec", label: "Spec" },
];

export async function fillLookArgs(args: LookArgs): Promise<LookArgs> {
  const target = args.target || (await askSelect("Look at", lookTargetOptions()));
  const next = { ...args, target };
  if (target === "ideas") return next;
  if (!next.key) {
    next.key = await askText(
      target === "subtask" ? "Epic key" : "Idea key",
      target === "subtask" ? "MCP-100" : "PD-12",
    );
  }
  if (target === "spec" && !next.kind) next.kind = await askSelect("Spec kind", SPEC_KIND_OPTIONS);
  if (target === "subtask" && !next.title) {
    next.title = await askText("Subtask title", "List profiles API");
  }
  return next;
}

export async function fillRecordArgs(args: RecordArgs): Promise<RecordArgs> {
  const kind = args.kind || (await askSelect("Record", recordKindOptions()));
  const next = { ...args, kind };
  if (kind === "ideas" && !next.file) next.file = await askText("JSON file of ideas", "ideas.json");
  if (kind === "idea") {
    if (!next.key) next.key = await askText("Idea key", "PD-12");
    if (!next.title) next.title = await askText("Title");
    if (!next.maturity) next.maturity = await askText("Maturity", "Now");
    if (!next.status) next.status = await askText("Jira status", "Ready");
    if (!next.url) next.url = await askText("Jira url (optional)", "");
  }
  if (kind === "spec") {
    if (!next.idea) next.idea = await askText("Idea key", "PD-12");
    if (!next.spec) next.spec = await askSelect("Kind", SPEC_KIND_OPTIONS);
    if (!next.title) next.title = await askText("Page title", "PRD: ...");
    if (!next.url) next.url = await askText("Confluence url");
  }
  if (kind === "epic") {
    if (!next.key) next.key = await askText("Epic key", "MCP-100");
    if (!next.idea) next.idea = await askText("Idea key", "PD-12");
    if (!next.title) next.title = await askText("Title");
    if (!next.status) next.status = await askText("Status", "To Do");
  }
  if (kind === "subtask") {
    if (!next.key) next.key = await askText("Subtask key", "MCP-101");
    if (!next.epic) next.epic = await askText("Epic key", "MCP-100");
    if (!next.title) next.title = await askText("Title");
    if (!next.dod) next.dod = await askText("DoD items, comma-separated (optional)", "");
    if (!next.codebase) next.codebase = await askText("Codebase id (blank = this repo)", "");
  }
  if (kind === "dod") {
    if (!next.key) next.key = await askText("Subtask key", "MCP-101");
    if (!next.text) next.text = await askText("DoD item text");
  }
  if (kind === "claim") {
    if (!next.key) next.key = await askText("Subtask key", "MCP-101");
    if (!next.agent) next.agent = await askText("Agent", "claude");
  }
  if (kind === "release" && !next.key) next.key = await askText("Subtask key", "MCP-101");
  if (kind === "codebase") {
    if (!next.key) next.key = await askText("Idea, epic, or subtask key", "MCP-101");
    if (!next.codebase) next.codebase = await askText("Codebase id", "api");
  }
  return next;
}

export async function pickIdeaKey(dex: Dex) {
  const views = (await dex.ideas()).views;
  if (!views.length) {
    throw new DexError("No ideas recorded.", {
      hint: "dex look ideas, then record what you fetched. Or dex help record.",
    });
  }
  return askSelect(
    "Idea",
    views.map((view) => ({
      value: view.idea.key,
      label: `${view.idea.key}  ${view.idea.maturity}  ${view.idea.title}`,
    })),
  );
}

export async function executeLook(dex: Dex, args: LookArgs): Promise<LookResult> {
  const target = (args.target || "ideas") as LookTarget;
  switch (target) {
    case "ideas":
      return { target, result: await dex.lookIdeas() };
    case "idea":
      return {
        target,
        result: await dex.lookIdea(requireKey(args, "dex look idea --key PD-12 --json")),
      };
    case "spec":
      return {
        target,
        result: await dex.lookSpec(
          requireKey(args, "dex look spec --key PD-12 --kind prd --json"),
          asSpecKind(args.kind),
        ),
      };
    case "epic":
      return {
        target,
        result: await dex.lookEpic(requireKey(args, "dex look epic --key PD-12 --json")),
      };
    case "subtask": {
      const hint = 'dex look subtask --key MCP-100 --title "List API" --json';
      if (!args.title) throw new DexError("Pass --title for the subtask.", { hint });
      return {
        target,
        result: await dex.lookSubtask(requireKey(args, hint), args.title, args.keyHint),
      };
    }
    default:
      throw new DexError(`Unknown look target ${String(target)}.`, {
        hint: `One of ${LOOK_TARGETS.join(", ")}. dex help look`,
      });
  }
}

export function asSpecKind(value?: string): SpecKind {
  const parsed = specKindSchema.safeParse(value ?? "prd");
  if (parsed.success) return parsed.data;
  throw new DexError(`Unknown spec kind ${value}.`, {
    code: "INPUT_INVALID",
    hint: "Use prd, trd, or spec.",
  });
}

function requireKey(args: LookArgs, hint: string) {
  if (!args.key) throw new DexError("Pass --key.", { hint });
  return args.key;
}

function lookTargetOptions() {
  return [
    { value: "ideas", label: "ideas  (JQL and codebase map)" },
    { value: "idea", label: "idea  (one key plus links)" },
    { value: "spec", label: "spec  (Confluence recipe for this repo)" },
    { value: "epic", label: "epic  (delivery project for this repo)" },
    { value: "subtask", label: "subtask  (branch in this repo)" },
  ];
}

function recordKindOptions() {
  const labels: Record<(typeof RECORD_KINDS)[number], string> = {
    idea: "idea",
    ideas: "ideas from a JSON file",
    spec: "spec",
    epic: "epic",
    subtask: "subtask",
    dod: "dod",
    claim: "claim",
    release: "release",
    codebase: "codebase (attach a ticket to a repo)",
  };
  return RECORD_KINDS.map((value) => ({ value, label: labels[value] }));
}
