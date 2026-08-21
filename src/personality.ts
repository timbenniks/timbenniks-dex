const jokes = {
  start: [
    "Ticket acquired. Let's see if the acceptance criteria were written by an optimist.",
    "Worktree incoming. The main checkout can keep pretending nothing is happening.",
  ],
  pr: [
    "PR opened. CI now has a chance to develop opinions.",
    "A pull request appeared. Human review remains a spectator sport for now.",
  ],
  testsPass: [
    "All green. Suspicious. I'll allow it.",
    "Tests passed. The bar they walked into had a typechecker at the door.",
  ],
  testsFail: [
    "E2E failed again. At this point it's less end-to-end and more end-my-suffering.",
    "A test failed. Dex noticed. The agent is about to notice too.",
  ],
  human: [
    "Human approval acquired. The ancient ritual is complete.",
    "Waiting on a human. Agents are fast. Rituals are not.",
  ],
  ready: [
    'This ticket has strong "we\'ll figure it out in refinement" energy.',
    "Ready enough. The rest is an implementation detail, allegedly.",
  ],
  fix: [
    "Review comments found a home. Fix agent, you have one job.",
    "CI left notes. They're not love letters.",
  ],
  done: ["Shipped. Evidence filed. Nobody tell the standup this was supposed to take a week."],
};

export type JokeKind = keyof typeof jokes;

export type MascotState =
  | "idle"
  | "working"
  | "reviewing"
  | "testing"
  | "waiting"
  | "blocked"
  | "concerned"
  | "celebrating"
  | "failed";

export function mascot(state: MascotState) {
  switch (state) {
    case "working":
      return { glyph: "●", label: "working" };
    case "reviewing":
      return { glyph: "◆", label: "reviewing" };
    case "testing":
      return { glyph: "◐", label: "testing" };
    case "waiting":
      return { glyph: "○", label: "waiting" };
    case "blocked":
      return { glyph: "■", label: "blocked" };
    case "concerned":
      return { glyph: "!", label: "concerned" };
    case "celebrating":
      return { glyph: "★", label: "celebrating" };
    case "failed":
      return { glyph: "✗", label: "failed" };
    default:
      return { glyph: "·", label: "idle" };
  }
}

export function joke(kind: JokeKind, seed = Date.now()) {
  const list = jokes[kind];
  return list[seed % list.length]!;
}

export function maybeJoke(kind: JokeKind, enabled = true) {
  if (!enabled) return undefined;
  return joke(kind);
}

export function greeting(now = new Date()) {
  const hour = now.getHours();
  if (hour < 12) return "Good morning.";
  if (hour < 18) return "Good afternoon.";
  return "Good evening.";
}
