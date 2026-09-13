import { readFile } from "node:fs/promises";
import type { z } from "zod";
import { parseCodebases } from "./codebase.ts";
import type { Dex } from "./dex.ts";
import { DexError } from "./errors.ts";
import {
  claimInputSchema,
  codebaseInputSchema,
  dodInputSchema,
  epicInputSchema,
  formatIssues,
  ideaInputSchema,
  ideasInputSchema,
  releaseInputSchema,
  specInputSchema,
  subtaskInputSchema,
} from "./schemas.ts";

export type RecordArgs = {
  kind?: string;
  key?: string;
  title?: string;
  idea?: string;
  epic?: string;
  maturity?: string;
  status?: string;
  url?: string;
  pageId?: string;
  rank?: string;
  spec?: string;
  agent?: string;
  note?: string;
  text?: string;
  done?: boolean;
  dod?: string;
  file?: string;
  codebase?: string;
};

export const RECORD_KINDS = [
  "idea",
  "ideas",
  "spec",
  "epic",
  "subtask",
  "dod",
  "claim",
  "release",
  "codebase",
] as const;

export async function runRecord(dex: Dex, args: RecordArgs) {
  const kind = args.kind;
  if (!kind) throw new DexError("Pass a record kind.", { hint: "dex help record" });
  switch (kind) {
    case "ideas": {
      if (!args.file) throw new DexError("Pass --file with a JSON array of ideas.");
      return dex.recordIdeas(parse(ideasInputSchema, await readJson(args.file), "ideas file"));
    }
    case "idea":
      return dex.recordIdea(
        parse(
          ideaInputSchema,
          {
            key: args.key,
            title: args.title,
            status: args.status,
            maturity: args.maturity,
            rank: args.rank,
            url: args.url,
            codebases: parseCodebases(args.codebase),
          },
          "idea",
          'dex record idea --key PD-12 --title "Profile discovery" --maturity Now --json',
        ),
      );
    case "spec":
      return dex.recordSpec(
        parse(
          specInputSchema,
          {
            ideaKey: args.idea,
            kind: args.spec,
            title: args.title,
            url: args.url,
            pageId: args.pageId,
          },
          "spec",
          'dex record spec --idea PD-12 --spec prd --title "PRD: ..." --url https://... --json',
        ),
      );
    case "epic":
      return dex.recordEpic(
        parse(
          epicInputSchema,
          {
            key: args.key,
            ideaKey: args.idea,
            title: args.title,
            status: args.status,
            codebases: parseCodebases(args.codebase),
          },
          "epic",
          'dex record epic --key MCP-100 --idea PD-12 --title "Profile discovery" --json',
        ),
      );
    case "subtask":
      return dex.recordSubtask(
        parse(
          subtaskInputSchema,
          {
            key: args.key,
            epicKey: args.epic,
            title: args.title,
            status: args.status,
            codebases: parseCodebases(args.codebase),
            dod: splitList(args.dod),
          },
          "subtask",
          'dex record subtask --key MCP-101 --epic MCP-100 --title "List API" --dod "tests,docs" --json',
        ),
      );
    case "dod": {
      const input = parse(
        dodInputSchema,
        { subtaskKey: args.key, text: args.text, done: Boolean(args.done) },
        "dod",
        "dex record dod --key MCP-101 --text tests --done --json",
      );
      return dex.recordDod(input.subtaskKey, input.text, input.done);
    }
    case "claim": {
      const input = parse(
        claimInputSchema,
        { subtaskKey: args.key, agent: args.agent, note: args.note },
        "claim",
        "dex record claim --key MCP-101 --agent claude --json",
      );
      return dex.recordClaim(input.subtaskKey, input.agent, input.note);
    }
    case "release": {
      const input = parse(
        releaseInputSchema,
        { subtaskKey: args.key },
        "release",
        "dex record release --key MCP-101 --json",
      );
      return dex.recordRelease(input.subtaskKey);
    }
    case "codebase": {
      const input = parse(
        codebaseInputSchema,
        { key: args.key, codebase: args.codebase },
        "codebase",
        "dex record codebase --key MCP-101 --codebase api --json",
      );
      return dex.recordCodebase(input.key, input.codebase);
    }
    default:
      throw new DexError(`Unknown record kind ${kind}.`, {
        hint: `One of ${RECORD_KINDS.join(", ")}. dex help record`,
      });
  }
}

function parse<T>(schema: z.ZodType<T>, value: unknown, what: string, example?: string): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  throw new DexError(`Invalid ${what}: ${formatIssues(result.error)}`, {
    code: "INPUT_INVALID",
    hint: example,
  });
}

async function readJson(path: string): Promise<unknown> {
  let raw: string;
  try {
    raw = await readFile(path, "utf8");
  } catch {
    throw new DexError(`Cannot read ${path}.`, { code: "FILE_MISSING" });
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new DexError(`${path} is not valid JSON.`, { code: "INPUT_INVALID" });
  }
}

function splitList(value?: string) {
  return (value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}
