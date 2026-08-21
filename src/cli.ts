import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { Command } from "commander";
import { render } from "ink";
import { createElement } from "react";

import { addRun, advanceRun, listRuns, removeRun } from "./commands";
import { AGENT_ROLES, isAgentRole } from "./domain";
import { App } from "./tui";

function getVersion(): string {
  try {
    const pkgPath = join(
      dirname(fileURLToPath(import.meta.url)),
      "..",
      "package.json",
    );
    return (JSON.parse(readFileSync(pkgPath, "utf8")) as { version: string })
      .version;
  } catch {
    return "0.0.0";
  }
}

function printRuns(): void {
  const runs = listRuns();
  if (runs.length === 0) {
    console.log('No runs yet. Add one with: dex add "<title>"');
    return;
  }
  for (const run of runs) {
    console.log(
      `${run.id}  ${run.status.padEnd(8)} ${run.agent.padEnd(9)} ${run.title}`,
    );
  }
}

const program = new Command();

program
  .name("dex")
  .description("Local-first AI engineering orchestration TUI")
  .version(getVersion());

program
  .command("list")
  .description("List orchestration runs")
  .action(printRuns);

program
  .command("add")
  .argument("<title>", "run title")
  .option("-a, --agent <role>", "agent role", "planner")
  .description("Add an orchestration run")
  .action((title: string, opts: { agent: string }) => {
    if (!isAgentRole(opts.agent)) {
      console.error(
        `Invalid agent: ${opts.agent}. Choose from ${AGENT_ROLES.join(", ")}`,
      );
      process.exitCode = 1;
      return;
    }
    const run = addRun(title, opts.agent);
    console.log(`Added run ${run.id} (${run.agent}): ${run.title}`);
  });

program
  .command("advance")
  .argument("<id>", "run id")
  .description("Advance a run to the next status")
  .action((id: string) => {
    try {
      const run = advanceRun(id);
      console.log(`Run ${run.id} is now ${run.status}`);
    } catch (error) {
      console.error((error as Error).message);
      process.exitCode = 1;
    }
  });

program
  .command("remove")
  .argument("<id>", "run id")
  .description("Remove a run")
  .action((id: string) => {
    try {
      removeRun(id);
      console.log(`Removed run ${id}`);
    } catch (error) {
      console.error((error as Error).message);
      process.exitCode = 1;
    }
  });

program.action(() => {
  if (!process.stdout.isTTY) {
    printRuns();
    return;
  }
  render(createElement(App));
});

program.parseAsync(process.argv);
