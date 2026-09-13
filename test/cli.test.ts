import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "vitest";
import { createFixtureRepo, demoProject, runCli } from "./helpers.ts";

test("bare dex without a project does not error", async () => {
  const { root, home } = await createFixtureRepo();
  const result = runCli(home, root, []);
  expect(result.code).toBe(0);
  expect(result.stdout).toContain("Dex v");
});

test("--version, --help, sub --help, and doctor", async () => {
  const { root, home } = await createFixtureRepo();
  expect(runCli(home, root, ["--version"]).stdout.trim()).toMatch(/^\d+\.\d+\.\d+$/);

  const help = runCli(home, root, ["--help"]);
  expect(help.code).toBe(0);
  for (const word of ["setup", "serve", "mcp", "help", "config"])
    expect(help.stdout).toContain(word);
  expect(help.stdout).not.toContain("init");
  expect(help.stdout).not.toContain("interactive");

  const lookHelp = runCli(home, root, ["look", "--help"]);
  expect(lookHelp.stdout).toContain("--key-hint");

  const doctor = runCli(home, root, ["doctor"]);
  expect(doctor.code).toBe(0);
  expect(doctor.stdout).toContain("git version");
});

test("setup --demo then ideas, status, look, branch, record, and help", async () => {
  const { root, home } = await createFixtureRepo();
  const setup = runCli(home, root, ["setup", "--demo", "--yes", "--name", "MCP Profile Hub"]);
  expect(setup.code, setup.stderr).toBe(0);
  expect(setup.stdout).toContain("Dex is ready");

  const ideas = runCli(home, root, ["ideas"]);
  expect(ideas.stdout).toContain("PD-12");
  expect(ideas.stdout).toContain("PD-21");

  const status = JSON.parse(runCli(home, root, ["status", "PD-12", "--json"]).stdout);
  expect(status.focused.recommended.id).toBe("start_subtask");

  const look = runCli(home, root, ["look", "ideas"]);
  expect(look.stdout).toContain("JQL");

  const hinted = JSON.parse(
    runCli(home, root, [
      "look",
      "subtask",
      "--key",
      "MCP-100",
      "--title",
      "Hinted",
      "--key-hint",
      "MCP-9",
      "--json",
    ]).stdout,
  );
  expect(hinted.branch).toBe("feat/MCP-9-hinted");

  expect(runCli(home, root, ["branch", "MCP-101", "List profiles API"]).stdout.trim()).toBe(
    "feat/MCP-101-list-profiles-api",
  );

  const claim = JSON.parse(
    runCli(home, root, [
      "record",
      "claim",
      "--key",
      "MCP-102",
      "--agent",
      "codex",
      "--note",
      "hi",
      "--json",
    ]).stdout,
  );
  expect(claim).toMatchObject({ subtaskKey: "MCP-102", agent: "codex", note: "hi" });

  const idea = JSON.parse(
    runCli(home, root, [
      "record",
      "idea",
      "--key",
      "PD-70",
      "--title",
      "Ranked",
      "--rank",
      "7",
      "--json",
    ]).stdout,
  );
  expect(idea.idea.rank).toBe(7);

  const forgot = JSON.parse(runCli(home, root, ["forget", "MCP-100", "--yes", "--json"]).stdout);
  // MCP-101 was claimed by the demo, MCP-102 by the record above.
  expect(forgot).toMatchObject({ kind: "epic", removed: { epics: 1, subtasks: 3, claims: 2 } });
  expect(runCli(home, root, ["forget", "PD-21", "--spec", "prd", "--yes"]).stderr).toContain(
    "KEY_UNKNOWN",
  );
  expect(runCli(home, root, ["forget", "PD-12", "--spec", "banana", "--yes"]).stderr).toContain(
    "INPUT_INVALID",
  );

  const agentHelp = runCli(home, root, ["help"]);
  expect(agentHelp.stdout).toContain("Prefer MCP");
  expect(runCli(home, root, ["help", "look"]).stdout).toContain("dex look spec");
  expect(runCli(home, root, ["help", "setup"]).stdout).toContain("--demo");
});

test("errors are three formatted lines, exit 1, and never a stack trace", async () => {
  const { root, home } = await demoProject().then(({ dex, ...rest }) => {
    dex.close();
    return rest;
  });

  const unknown = runCli(home, root, ["status", "PD-404"]);
  expect(unknown.code).toBe(1);
  expect(unknown.stderr).toContain("What failed: Unknown idea PD-404.");
  expect(unknown.stderr).toContain("Why: IDEA_UNKNOWN");
  expect(unknown.stderr).toContain("What you can do:");
  expect(unknown.stderr).not.toContain("    at ");

  const kind = runCli(home, root, ["look", "spec", "--key", "PD-12", "--kind", "banana", "--json"]);
  expect(kind.code).toBe(1);
  expect(kind.stderr).toContain("INPUT_INVALID");

  const badKind = runCli(home, root, [
    "record",
    "spec",
    "--idea",
    "PD-12",
    "--spec",
    "banana",
    "--title",
    "T",
  ]);
  expect(badKind.code).toBe(1);
  expect(badKind.stderr).toContain("kind");

  const orphan = runCli(home, root, [
    "record",
    "subtask",
    "--key",
    "X-1",
    "--epic",
    "NOPE",
    "--title",
    "o",
  ]);
  expect(orphan.code).toBe(1);
  expect(orphan.stderr).toContain("EPIC_UNKNOWN");

  await writeFile(join(root, "bad.json"), JSON.stringify([{ key: "PD-77" }]), "utf8");
  const badFile = runCli(home, root, ["record", "ideas", "--file", "bad.json"]);
  expect(badFile.code).toBe(1);
  expect(badFile.stderr).toContain("title");
  expect(badFile.stderr).not.toContain("SQLITE");

  const missing = runCli(home, root, ["record", "ideas", "--file", "nope.json"]);
  expect(missing.stderr).toContain("FILE_MISSING");

  const unknownCommand = runCli(home, root, ["bogus"]);
  expect(unknownCommand.code).toBe(1);
  expect(unknownCommand.stderr).toContain("Unknown command");
});

test("record ideas --file with a valid array stores every idea", async () => {
  const { root, home } = await demoProject().then(({ dex, ...rest }) => {
    dex.close();
    return rest;
  });
  await writeFile(
    join(root, "ideas.json"),
    JSON.stringify([
      { key: "PD-80", title: "A", maturity: "Now", status: "Ready", rank: 1 },
      { key: "PD-81", title: "B", maturity: "Later", codebases: ["website"] },
    ]),
    "utf8",
  );
  const result = runCli(home, root, ["record", "ideas", "--file", "ideas.json", "--json"]);
  expect(result.code, result.stderr).toBe(0);
  const views = JSON.parse(result.stdout) as Array<{ idea: { key: string; status: string } }>;
  expect(views.map((view) => view.idea.key)).toContain("PD-81");
  expect(views.find((view) => view.idea.key === "PD-81")?.idea.status).toBe("Unknown");
});
