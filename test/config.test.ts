import { existsSync } from "node:fs";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "vitest";
import { loadProject } from "../src/config.ts";
import { Dex } from "../src/dex.ts";
import { resolvePaths } from "../src/paths.ts";
import { applySetup } from "../src/setup.ts";
import { createFixtureRepo, demoProject } from "./helpers.ts";

test("setup --demo writes the repo file, the shared workspace, templates, and the skill", async () => {
  const { root, home, dex, project } = await demoProject();
  expect(project.config.version).toBe(2);
  expect(project.config.discovery.jql).toContain("Idea");
  expect(project.config.codebase.id).toBe("api");
  expect(project.config.codebases.map((item) => item.id)).toEqual(["api", "website"]);
  expect(project.config.codebases.find((item) => item.id === "api")?.root).toBe(root);
  for (const file of [
    join(root, ".dex", "project.yaml"),
    join(root, ".dex", "templates", "prd.md"),
    join(root, ".dex", "templates", "trd.md"),
    join(root, ".claude", "skills", "dex-discovery", "SKILL.md"),
    join(home, "workspaces", "mcp-profile-hub.yaml"),
    join(home, "projects.yaml"),
  ]) {
    expect(existsSync(file), file).toBe(true);
  }
  const skill = await readFile(
    join(root, ".claude", "skills", "dex-discovery", "SKILL.md"),
    "utf8",
  );
  expect(skill).toContain("name: dex-discovery");
  expect(skill).toContain("look_ideas");
  dex.close();
});

test("setup is idempotent and does not clobber edited templates", async () => {
  const { root, dex } = await demoProject();
  const template = join(root, ".dex", "templates", "prd.md");
  await writeFile(template, "# custom\n", "utf8");
  await applySetup(dex, { demo: false });
  expect(await readFile(template, "utf8")).toBe("# custom\n");
  const again = await loadProject(root, dex.paths);
  expect(again.config.project.id).toBe("mcp-profile-hub");
  expect(again.config.codebase.id).toBe("api");
  dex.close();
});

test("reads never write: projects.yaml and the db stay untouched by status and ideas", async () => {
  const { home, dex } = await demoProject();
  const projects = join(home, "projects.yaml");
  const before = (await stat(projects)).mtimeMs;
  await new Promise((resolve) => setTimeout(resolve, 20));
  await dex.status();
  await dex.ideas();
  await dex.board();
  await dex.lookIdeas();
  expect((await stat(projects)).mtimeMs).toBe(before);
  dex.close();
});

test("repo-level delivery and confluence override the board for this codebase only", async () => {
  const { root, dex, home } = await demoProject();
  const repoYaml = join(root, ".dex", "project.yaml");
  await writeFile(
    repoYaml,
    [
      "version: 2",
      "workspace: mcp-profile-hub",
      "project:",
      "  name: MCP Profile Hub",
      "  id: mcp-profile-hub",
      "  root: .",
      "codebase:",
      "  id: api",
      "delivery:",
      "  project: OVERRIDE",
      "confluence:",
      "  space: OVR",
      "git:",
      "  base_branch: develop",
      "",
    ].join("\n"),
    "utf8",
  );
  const project = await loadProject(root, resolvePaths(root, { ...process.env, DEX_HOME: home }));
  expect((await dex.lookEpic("PD-12")).deliveryProject).toBe("OVERRIDE");
  expect((await dex.lookSpec("PD-12", "trd")).space).toBe("OVR");
  expect(project.config.git.base_branch).toBe("develop");
  // The shared board and the sibling codebase are untouched.
  expect(project.config.delivery.project).toBe("MCP");
  expect(project.config.codebases.find((item) => item.id === "website")?.delivery?.project).toBe(
    "WEB",
  );
  dex.close();
});

test("invalid project.yaml reports the field, not a stack trace", async () => {
  const { root, dex } = await demoProject();
  await writeFile(join(root, ".dex", "project.yaml"), "version: 1\nproject: nope\n", "utf8");
  await expect(dex.resolveProject()).rejects.toMatchObject({ code: "CONFIG_INVALID" });
  dex.close();
});

test("resolveProject: cwd, explicit id, last project, single project, ambiguous", async () => {
  const first = await demoProject();
  first.dex.close();

  // From an unrelated directory: falls back to last_project_id.
  const elsewhere = await createFixtureRepo();
  const fromElsewhere = await Dex.open({ cwd: elsewhere.root, home: first.home });
  expect((await fromElsewhere.resolveProject()).root).toBe(first.root);
  expect((await fromElsewhere.resolveProject("mcp-profile-hub")).root).toBe(first.root);
  expect((await fromElsewhere.resolveProject("api")).root).toBe(first.root);
  await expect(fromElsewhere.resolveProject("nope")).rejects.toMatchObject({
    code: "PROJECT_UNKNOWN",
  });
  fromElsewhere.close();

  // With last_project_id cleared and exactly one project registered: still resolves.
  const single = await Dex.open({ cwd: elsewhere.root, home: first.home });
  single.global.last_project_id = undefined;
  expect((await single.resolveProject()).root).toBe(first.root);
  single.close();

  // Two boards, no cwd match, no last project: ambiguous.
  const second = await createFixtureRepo();
  const secondDex = await Dex.open({ cwd: second.root, home: first.home });
  await applySetup(secondDex, { name: "Other Board", codebase: "other" });
  secondDex.close();
  const ambiguous = await Dex.open({ cwd: elsewhere.root, home: first.home });
  ambiguous.global.last_project_id = undefined;
  await expect(ambiguous.resolveProject()).rejects.toMatchObject({ code: "PROJECT_AMBIGUOUS" });
  ambiguous.close();
});

test("an old database without codebases columns is migrated on open", async () => {
  const { home } = await createFixtureRepo();
  const paths = resolvePaths(process.cwd(), { ...process.env, DEX_HOME: home });
  await mkdir(home, { recursive: true });
  const { DatabaseSync } = await import("node:sqlite");
  const old = new DatabaseSync(paths.dbFile);
  old.exec(`
    CREATE TABLE ideas (project_id TEXT NOT NULL, key TEXT NOT NULL, title TEXT NOT NULL,
      description TEXT, status TEXT NOT NULL, maturity TEXT NOT NULL, rank INTEGER NOT NULL DEFAULT 0,
      url TEXT, updated_at TEXT, PRIMARY KEY (project_id, key));
    INSERT INTO ideas (project_id, key, title, status, maturity) VALUES ('p', 'PD-1', 'Old', 'x', 'Now');
  `);
  old.close();
  const dex = await Dex.open({ home });
  expect(dex.db.getIdea("p", "PD-1")).toMatchObject({ key: "PD-1", codebases: undefined });
  dex.close();
});
