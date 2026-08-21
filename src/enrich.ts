import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { AcceptanceCheck, WorkItem, WorkItemPatch } from "./types";

export type EnrichmentProposal = {
  workItemId: string;
  goal: string;
  expectedBehavior: string;
  technicalContext: string;
  relevantAreas: string[];
  acceptanceCriteria: string[];
  requiredTests: string[];
  nonGoals: string[];
  constraints: string[];
  openQuestions: string[];
  description: string;
};

const SECTION =
  /^(goal|objective|expected behavior|technical context|relevant repository areas?|acceptance criteria|required tests?|non-goals?|constraints?|open questions?)\s*:?\s*$/i;

const SECTION_KEY: Record<string, string> = {
  goal: "goal",
  objective: "objective",
  "expected behavior": "expected behavior",
  "technical context": "technical context",
  "relevant repository area": "relevant repository area",
  "relevant repository areas": "relevant repository area",
  "acceptance criteria": "acceptance criteria",
  "required test": "required tests",
  "required tests": "required tests",
  "non-goal": "non-goals",
  "non-goals": "non-goals",
  constraint: "constraints",
  constraints: "constraints",
  "open question": "open questions",
  "open questions": "open questions",
};

export function parseTicketSections(description = "") {
  const sections: Record<string, string[]> = {};
  let current = "body";
  for (const raw of description.split(/\r?\n/)) {
    const line = raw.trim();
    const heading = line.replace(/^#+\s*/, "").replace(/^\*\*|\*\*$/g, "");
    const key = sectionKey(heading);
    if (key) {
      current = key;
      sections[current] ??= [];
      continue;
    }
    if (!line) continue;
    sections[current] ??= [];
    sections[current].push(line.replace(/^[-*]\s+/, "").replace(/^\d+\.\s+/, ""));
  }
  return sections;
}

export function extractAcceptanceCriteria(item: WorkItem): string[] {
  const sections = parseTicketSections(item.description);
  const fromSection = sections["acceptance criteria"];
  const lines = fromSection?.length ? fromSection : extractListItems(item.description ?? "");
  return [...new Set(lines.filter((line) => line.length > 8))].slice(0, 12);
}

export function proposeEnrichment(item: WorkItem): EnrichmentProposal {
  const sections = parseTicketSections(item.description);
  const goal =
    first(sections.goal) ??
    first(sections.objective) ??
    `Implement ${item.title} so an agent can do it without a follow-up conversation.`;
  const expected =
    first(sections["expected behavior"]) ??
    `The change described by "${item.title}" works for the happy path and returns structured errors for invalid input.`;
  const technical =
    first(sections["technical context"]) ??
    "Follow existing project patterns. Prefer the smallest change that satisfies the criteria.";
  const areas = sections["relevant repository area"] ?? guessAreas(item);
  const extracted = extractAcceptanceCriteria(item);
  const acceptance = extracted.length
    ? extracted
    : [
        `${item.title} is implemented in the existing architecture`,
        "Invalid input returns a structured error",
        "Existing behavior remains backwards compatible",
        "Unit coverage is added or updated",
      ];
  const tests = sections["required tests"] ?? ["lint", "typecheck", "unit"];
  const nonGoals = sections["non-goals"] ?? ["Unrelated refactors", "Drive-by dependency upgrades"];
  const constraints = sections.constraints ?? ["Do not merge", "Stay inside the task scope"];
  const questions = sections["open questions"] ?? [];

  const description = formatProposal({
    goal,
    expectedBehavior: expected,
    technicalContext: technical,
    relevantAreas: areas,
    acceptanceCriteria: acceptance,
    requiredTests: tests,
    nonGoals,
    constraints,
    openQuestions: questions,
  });

  return {
    workItemId: item.id,
    goal,
    expectedBehavior: expected,
    technicalContext: technical,
    relevantAreas: areas,
    acceptanceCriteria: acceptance,
    requiredTests: tests,
    nonGoals,
    constraints,
    openQuestions: questions,
    description,
  };
}

export function proposalToPatch(proposal: EnrichmentProposal): WorkItemPatch {
  return { description: proposal.description };
}

export function parseProposalFromText(
  text: string,
  item: WorkItem,
): EnrichmentProposal | undefined {
  const trimmed = text.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as Partial<EnrichmentProposal>;
      if (Array.isArray(parsed.acceptanceCriteria) && parsed.description) {
        return {
          ...proposeEnrichment(item),
          ...parsed,
          workItemId: parsed.workItemId ?? item.id,
          relevantAreas: parsed.relevantAreas ?? [],
          acceptanceCriteria: parsed.acceptanceCriteria,
          requiredTests: parsed.requiredTests ?? [],
          nonGoals: parsed.nonGoals ?? [],
          constraints: parsed.constraints ?? [],
          openQuestions: parsed.openQuestions ?? [],
          description: parsed.description,
        };
      }
    } catch {
      return undefined;
    }
  }
  const sections = parseTicketSections(trimmed);
  if (
    !sections.goal &&
    !sections["acceptance criteria"] &&
    !sections["relevant repository area"] &&
    !sections["expected behavior"]
  ) {
    return undefined;
  }
  return proposeEnrichment({ ...item, description: trimmed });
}

export async function loadAgentProposal(
  cwd: string,
  item: WorkItem,
): Promise<EnrichmentProposal | undefined> {
  const jsonPath = join(cwd, ".dex", "ticket-proposal.json");
  const mdPath = join(cwd, ".dex", "ticket-proposal.md");
  try {
    const fromJson = parseProposalFromText(await readFile(jsonPath, "utf8"), item);
    if (fromJson) return fromJson;
  } catch {
    // fall through to markdown
  }
  try {
    return parseProposalFromText(await readFile(mdPath, "utf8"), item);
  } catch {
    return undefined;
  }
}

export function verifyAcceptance(input: {
  item: WorkItem;
  implementationText?: string;
  testsPassed: boolean;
  prBody?: string;
}): AcceptanceCheck[] {
  const criteria = extractAcceptanceCriteria(input.item);
  if (!criteria.length) {
    return [
      {
        id: "ac-missing",
        criterion: "Ticket has explicit acceptance criteria",
        state: "fail",
        reason: "None found. Enrich the ticket before treating review as complete.",
      },
    ];
  }

  const haystack = `${input.prBody ?? ""}\n${input.implementationText ?? ""}`.toLowerCase();
  return criteria.map((criterion, index) => {
    const tokens = criterion
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((token) => token.length > 3);
    const hits = tokens.filter((token) => haystack.includes(token)).length;
    const covered = tokens.length === 0 ? false : hits / tokens.length >= 0.4;
    if (covered && input.testsPassed) {
      return {
        id: `ac-${index + 1}`,
        criterion,
        state: "pass" as const,
        reason: "Covered by implementation evidence and passing local tests.",
      };
    }
    if (covered) {
      return {
        id: `ac-${index + 1}`,
        criterion,
        state: "warn" as const,
        reason: "Implementation evidence matches, but local tests have not passed yet.",
      };
    }
    if (input.testsPassed) {
      return {
        id: `ac-${index + 1}`,
        criterion,
        state: "warn" as const,
        reason: "Tests passed, but this criterion is not evidenced in the PR or implementation.",
      };
    }
    return {
      id: `ac-${index + 1}`,
      criterion,
      state: "fail" as const,
      reason: "No implementation or test evidence for this criterion yet.",
    };
  });
}

export function formatProposal(input: Omit<EnrichmentProposal, "workItemId" | "description">) {
  return [
    "Goal",
    input.goal,
    "",
    "Expected behavior",
    input.expectedBehavior,
    "",
    "Technical context",
    input.technicalContext,
    "",
    "Relevant repository areas",
    ...input.relevantAreas.map((area) => `- ${area}`),
    "",
    "Acceptance criteria",
    ...input.acceptanceCriteria.map((line) => `- ${line}`),
    "",
    "Required tests",
    ...input.requiredTests.map((line) => `- ${line}`),
    "",
    "Non-goals",
    ...input.nonGoals.map((line) => `- ${line}`),
    "",
    "Constraints",
    ...input.constraints.map((line) => `- ${line}`),
    "",
    "Open questions",
    ...(input.openQuestions.length ? input.openQuestions.map((line) => `- ${line}`) : ["- none"]),
    "",
  ].join("\n");
}

function sectionKey(heading: string): string | undefined {
  const normalized = heading.toLowerCase().replace(/:$/, "").trim();
  if (!SECTION.test(normalized)) return undefined;
  return SECTION_KEY[normalized] ?? normalized;
}

function extractListItems(text: string) {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^[-*]\s+/.test(line) || /^\d+\.\s+/.test(line))
    .map((line) => line.replace(/^[-*]\s+/, "").replace(/^\d+\.\s+/, ""));
}

function first(lines?: string[]) {
  return lines?.join(" ").trim() || undefined;
}

function guessAreas(item: WorkItem) {
  const text = `${item.title} ${item.description ?? ""}`.toLowerCase();
  if (text.includes("oauth")) return ["src/auth", "src/transport"];
  if (text.includes("profile")) return ["src/profile"];
  if (text.includes("session")) return ["src/session"];
  if (text.includes("audit") || text.includes("log")) return ["src/logging"];
  return ["src"];
}
