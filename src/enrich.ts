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

export function parseTicketSections(description = "") {
  const sections: Record<string, string[]> = {};
  let current = "body";
  for (const raw of description.split(/\r?\n/)) {
    const line = raw.trim();
    const heading = line.replace(/^#+\s*/, "").replace(/^\*\*|\*\*$/g, "");
    if (SECTION.test(heading)) {
      current = heading.toLowerCase().replace(/:$/, "");
      if (current === "relevant repository areas") current = "relevant repository area";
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
  const fromBody = (item.description ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith("- ") || line.startsWith("* ") || /^\d+\./.test(line))
    .map((line) => line.replace(/^[-*]\s+/, "").replace(/^\d+\.\s+/, ""));
  const unique = [...new Set((fromSection ?? fromBody).filter((line) => line.length > 8))];
  return unique.slice(0, 12);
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
  const acceptance =
    extractAcceptanceCriteria(item).length > 0
      ? extractAcceptanceCriteria(item)
      : [
          `${item.title} is implemented in the existing architecture`,
          "Invalid input returns a structured error",
          "Existing behavior remains backwards compatible",
          "Unit coverage is added or updated",
        ];
  const tests = sections["required tests"] ??
    sections["required test"] ?? ["lint", "typecheck", "unit"];
  const nonGoals = sections["non-goals"] ??
    sections["non-goal"] ?? ["Unrelated refactors", "Drive-by dependency upgrades"];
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
    if (covered || input.testsPassed) {
      return {
        id: `ac-${index + 1}`,
        criterion,
        state: "warn" as const,
        reason: "Partially evidenced. Confirm this still matches the implementation.",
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

function formatProposal(input: Omit<EnrichmentProposal, "workItemId" | "description">) {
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
