import * as p from "@clack/prompts";
import type { Dex } from "./dex.ts";
import { doctor } from "./doctor.ts";
import { greeting } from "./personality.ts";
import { askConfirm, askText, configurePrompts, type PromptIO, promptIO } from "./prompt.ts";
import { runRecord } from "./record.ts";
import {
  describeForgotten,
  printBoard,
  printDoctor,
  printError,
  printIdeas,
  printLook,
  printStatus,
} from "./render.ts";
import { runSetupWizard } from "./setup.ts";
import { VERSION } from "./version.ts";
import { executeLook, fillLookArgs, fillRecordArgs, pickIdeaKey } from "./wizard.ts";

/**
 * The human menu. Pass `io` to drive it from something other than the terminal
 * (tests do); otherwise it needs a TTY and falls back to a plain listing.
 */
export async function runInteractive(dex: Dex, io?: PromptIO) {
  if (io) configurePrompts(io);
  const streams = promptIO();
  const interactive =
    Boolean(streams.input && streams.output) ||
    Boolean(process.stdin.isTTY && process.stdout.isTTY);
  if (!interactive) {
    try {
      const result = await dex.ideas();
      printIdeas(result.project.config.project.name, result.views, result.lastIngestAt);
    } catch {
      console.log(`Dex v${VERSION}`);
      console.log("Humans: run `dex` in a TTY. Agents: `dex help` then flags + --json.");
    }
    return;
  }

  const out = { output: streams.output };
  p.intro(`Dex v${VERSION} · ${greeting()}`, out);
  let projectName = "Dex";
  let ready = false;

  const refresh = async () => {
    try {
      const result = await dex.ideas();
      projectName = result.project.config.project.name;
      ready = true;
      return result;
    } catch (error) {
      ready = false;
      p.note(error instanceof Error ? error.message : String(error), "Need setup", out);
      return undefined;
    }
  };

  await refresh();

  while (true) {
    const home = await p.select({
      ...streams,
      message: projectName,
      options: [
        { value: "status", label: "Status", hint: "options, not orders" },
        { value: "ideas", label: "Ideas" },
        { value: "look", label: "Look", hint: "playbook" },
        { value: "record", label: "Record", hint: "write the cache" },
        { value: "forget", label: "Forget", hint: "remove a key from the cache" },
        { value: "branch", label: "Branch name" },
        { value: "board", label: "Board" },
        { value: "setup", label: "Setup", hint: "board + this repo" },
        { value: "doctor", label: "Doctor" },
        { value: "codebases", label: "Codebases" },
        { value: "quit", label: "Quit" },
      ],
    });
    if (p.isCancel(home) || home === "quit") {
      p.outro("Later.", out);
      return;
    }
    try {
      switch (home) {
        case "setup": {
          const project = await runSetupWizard(dex);
          projectName = project.config.project.name;
          p.note(`${project.config.project.id} / ${project.config.codebase.id}`, "Saved", out);
          ready = true;
          break;
        }
        case "doctor":
          printDoctor(await doctor(dex));
          break;
        case "codebases": {
          const rows = dex.listCodebases();
          if (!rows.length) console.log("None yet.");
          for (const row of rows) console.log(`${row.workspaceId}/${row.id}  ${row.rootPath}`);
          break;
        }
        case "look":
          printLook(await executeLook(dex, await fillLookArgs({})));
          break;
        default: {
          if (!ready) {
            p.note("Run Setup first, or record ideas.", "No project", out);
            break;
          }
          if (home === "ideas") {
            const result = await refresh();
            if (result) {
              printIdeas(result.project.config.project.name, result.views, result.lastIngestAt);
            }
          } else if (home === "board") {
            printBoard(await dex.board());
          } else if (home === "record") {
            await runRecord(dex, await fillRecordArgs({}));
            console.log("Recorded.");
            await refresh();
          } else if (home === "forget") {
            const key = await askText("Idea, epic, or subtask key", "MCP-101");
            if (await askConfirm(`Forget ${key} and everything under it?`)) {
              console.log(describeForgotten(await dex.forget(key)));
              await refresh();
            } else {
              console.log("Kept.");
            }
          } else if (home === "branch") {
            const key = await askText("Subtask key", "MCP-101");
            const title = await askText("Title", "List profiles API");
            console.log(await dex.branchName(key, title));
          } else {
            printStatus(await dex.idea(await pickIdeaKey(dex)));
          }
        }
      }
    } catch (error) {
      printError(error);
    }
  }
}
