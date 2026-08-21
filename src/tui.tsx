import { Box, Text, useApp, useInput } from "ink";
import TextInput from "ink-text-input";
import { useState } from "react";

import { addRun, advanceRun, listRuns, removeRun } from "./commands";
import type { Run, RunStatus } from "./domain";

const STATUS_COLOR: Record<RunStatus, string> = {
  queued: "yellow",
  running: "cyan",
  done: "green",
  failed: "red",
};

export function App() {
  const { exit } = useApp();
  const [runs, setRuns] = useState<Run[]>(() => listRuns());
  const [cursor, setCursor] = useState(0);
  const [mode, setMode] = useState<"list" | "input">("list");
  const [draft, setDraft] = useState("");

  const reload = () => setRuns(listRuns());

  useInput((input, key) => {
    if (mode === "input") {
      return;
    }
    if (input === "q") {
      exit();
      return;
    }
    if (input === "n") {
      setDraft("");
      setMode("input");
      return;
    }
    if (key.upArrow || input === "k") {
      setCursor((c) => Math.max(0, c - 1));
      return;
    }
    if (key.downArrow || input === "j") {
      setCursor((c) => Math.min(Math.max(runs.length - 1, 0), c + 1));
      return;
    }

    const current = runs[cursor];
    if (!current) {
      return;
    }
    if (key.return || input === " ") {
      advanceRun(current.id);
      reload();
      return;
    }
    if (input === "x") {
      removeRun(current.id);
      const next = listRuns();
      setRuns(next);
      setCursor((c) => Math.max(0, Math.min(c, next.length - 1)));
      return;
    }
    if (input === "r") {
      reload();
    }
  });

  const submitDraft = (value: string) => {
    const title = value.trim();
    if (title) {
      addRun(title, "planner");
    }
    setMode("list");
    setDraft("");
    reload();
  };

  return (
    <Box flexDirection="column">
      <Box borderStyle="round" borderColor="magenta" paddingX={1}>
        <Text bold color="magenta">
          dex
        </Text>
        <Text dimColor> · local-first AI engineering orchestration</Text>
      </Box>

      {runs.length === 0 && mode === "list" ? (
        <Box paddingX={1} paddingY={1}>
          <Text dimColor>No runs yet. Press &quot;n&quot; to create one.</Text>
        </Box>
      ) : null}

      <Box flexDirection="column" paddingX={1}>
        {runs.map((run, index) => {
          const selected = index === cursor && mode === "list";
          return (
            <Text key={run.id} inverse={selected}>
              {selected ? "› " : "  "}
              <Text color={STATUS_COLOR[run.status]}>
                {run.status.padEnd(8)}
              </Text>
              {"  "}
              <Text dimColor>{run.agent.padEnd(9)}</Text>
              {run.title}
            </Text>
          );
        })}
      </Box>

      {mode === "input" ? (
        <Box paddingX={1}>
          <Text color="green">new run › </Text>
          <TextInput value={draft} onChange={setDraft} onSubmit={submitDraft} />
        </Box>
      ) : null}

      <Box borderStyle="round" paddingX={1}>
        <Text dimColor>
          ↑/↓ move · n new · space/↵ advance · x delete · r reload · q quit
        </Text>
      </Box>
    </Box>
  );
}
