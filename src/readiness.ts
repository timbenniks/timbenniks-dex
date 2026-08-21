import type { ReadinessAssessment, WorkItem } from "./types";

const CHECKS = [
  { id: "objective", label: "Objective", pattern: /\b(goal|objective|summary)\b/i, weight: 15 },
  {
    id: "acceptance",
    label: "Acceptance criteria",
    pattern: /acceptance criteria|-\s+\S/i,
    weight: 20,
  },
  {
    id: "area",
    label: "Relevant repository area",
    pattern: /src\/|packages\/|repository area|codebase/i,
    weight: 10,
  },
  {
    id: "expected",
    label: "Expected behavior",
    pattern: /expected behavior|should\b/i,
    weight: 15,
  },
  { id: "errors", label: "Error behavior", pattern: /error|invalid|404|fail/i, weight: 10 },
  {
    id: "testing",
    label: "Testing expectations",
    pattern: /test|e2e|unit|typecheck|lint/i,
    weight: 15,
  },
  {
    id: "architecture",
    label: "Architecture context",
    pattern: /technical context|architecture|pattern/i,
    weight: 10,
  },
  { id: "nongoals", label: "Non-goals", pattern: /non-goals|out of scope/i, weight: 5 },
] as const;

export function assessReadiness(item: WorkItem): ReadinessAssessment {
  const haystack = `${item.title}\n${item.description ?? ""}`;
  const checks = CHECKS.map((check) => {
    const hit = check.pattern.test(haystack);
    if (hit) return { id: check.id, label: check.label, state: "pass" as const };
    if (check.id === "acceptance" && (item.description?.length ?? 0) > 80) {
      return {
        id: check.id,
        label: check.label,
        state: "warn" as const,
        reason: "Description exists, but criteria are not explicit.",
      };
    }
    return {
      id: check.id,
      label: check.label,
      state: "fail" as const,
      reason: "Not found in the ticket text.",
    };
  });

  const score = Math.round(
    (checks.reduce((sum, check, index) => {
      const weight = CHECKS[index]!.weight;
      if (check.state === "pass") return sum + weight;
      if (check.state === "warn") return sum + weight * 0.5;
      return sum;
    }, 0) /
      CHECKS.reduce((sum, check) => sum + check.weight, 0)) *
      100,
  );

  const suggestions = checks
    .filter((check) => check.state !== "pass")
    .map(
      (check) =>
        `Add ${check.label.toLowerCase()} so an implementation agent can work independently.`,
    );

  return { score, checks, suggestions };
}
