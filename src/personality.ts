const lines = {
  record: [
    "Recorded. The board is only as honest as the last ingest.",
    "Cached. Jira can keep its opinions. Dex has a copy.",
  ],
  status: ["Options, not orders. Ask the human.", "Recommended is a hint. The user still picks."],
};

export function maybeJoke(kind: keyof typeof lines) {
  const list = lines[kind];
  return list[Date.now() % list.length] ?? list[0]!;
}

export function greeting(clock = new Date()) {
  const hour = clock.getHours();
  if (hour < 12) return "Good morning.";
  if (hour < 18) return "Good afternoon.";
  return "Good evening.";
}
