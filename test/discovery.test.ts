import { expect, test } from "vitest";
import { branchName } from "../src/branch.ts";
import { Dex } from "../src/dex.ts";
import { DexError } from "../src/errors.ts";
import { applySetup } from "../src/setup.ts";
import { boardOf, claimIsStale, completenessOf, statusOf } from "../src/status.ts";
import { createFixtureRepo, demoProject } from "./helpers.ts";

test("subtask branches are cut from a prefix, not an epic namespace", () => {
  expect(branchName("feat", "MCP-101", "List profiles API")).toBe("feat/MCP-101-list-profiles-api");
  expect(branchName("feature/", "X-1", "Trailing slash")).toBe("feature/X-1-trailing-slash");
});

test("demo tree: look playbooks, record, status options, and board", async () => {
  const { dex } = await demoProject();

  const ideas = await dex.lookIdeas();
  expect(ideas.jql).toContain("issuetype = Idea");
  expect(ideas.maturityOrder).toContain("Now");
  expect(ideas.codebases?.find((item) => item.id === "website")?.deliveryProject).toBe("WEB");

  const spec = await dex.lookSpec("PD-12", "prd");
  expect(spec.space).toBe("PROD");
  expect(spec.codebase).toBe("api");
  expect(spec.title).toContain("PRD");

  const epicLook = await dex.lookEpic("PD-12");
  expect(epicLook.linkType).toBe("Implements");
  expect(epicLook.deliveryProject).toBe("MCP");

  const subLook = await dex.lookSubtask("MCP-100", "List profiles API", "MCP-101");
  expect(subLook.baseBranch).toBe("main");
  expect(subLook.branch).toBe("feat/MCP-101-list-profiles-api");

  const pd12 = await dex.idea("PD-12");
  expect(pd12.recommended?.id).toBe("start_subtask");
  expect(pd12.options.some((option) => option.id === "wait")).toBe(true);
  expect(pd12.claims[0]?.agent).toBe("claude");

  expect((await dex.idea("PD-18")).recommended?.id).toBe("create_epic");
  expect((await dex.idea("PD-21")).recommended?.id).toBe("draft_prd");

  await dex.recordIdea({
    key: "PD-99",
    title: "New idea",
    status: "To Do",
    maturity: "Later",
    rank: 9,
  });
  await dex.recordSpec({
    ideaKey: "PD-99",
    kind: "prd",
    title: "PRD: New idea",
    url: "https://example/wiki/99",
  });
  expect((await dex.idea("PD-99")).recommended?.id).toBe("create_epic");

  await dex.recordEpic({ key: "MCP-200", ideaKey: "PD-99", title: "New idea", status: "To Do" });
  const view = await dex.recordSubtask({
    key: "MCP-201",
    epicKey: "MCP-200",
    title: "First cut",
    status: "To Do",
    dod: [{ text: "tests", done: false }],
  });
  expect(view.idea.key).toBe("PD-99");
  const sub = dex.db.getSubtask("mcp-profile-hub", "MCP-201");
  expect(sub?.branch).toBe("feat/MCP-201-first-cut");
  expect(sub?.codebases).toEqual(["api"]);

  await dex.recordClaim("MCP-201", "codex", "picking up");
  expect((await dex.idea("PD-99")).claims[0]).toMatchObject({ agent: "codex", note: "picking up" });
  expect(await dex.recordRelease("MCP-201")).toEqual({ released: "MCP-201" });
  expect((await dex.idea("PD-99")).claims.length).toBe(0);

  const board = await dex.board();
  expect(board.columns.map((column) => column.maturity)).toEqual(["Later", "Next", "Now"]);
  expect(board.openClaims).toBeGreaterThan(0);
  dex.close();
});

test("record rejects unknown parents instead of storing orphans", async () => {
  const { dex } = await demoProject();
  await expect(
    dex.recordSubtask({ key: "X-1", epicKey: "NOPE-1", title: "orphan", status: "To Do", dod: [] }),
  ).rejects.toMatchObject({ code: "EPIC_UNKNOWN" });
  await expect(
    dex.recordEpic({ key: "X-2", ideaKey: "NOPE-2", title: "orphan", status: "To Do" }),
  ).rejects.toMatchObject({ code: "IDEA_UNKNOWN" });
  await expect(
    dex.recordSpec({ ideaKey: "NOPE-3", kind: "prd", title: "orphan" }),
  ).rejects.toMatchObject({ code: "IDEA_UNKNOWN" });
  await expect(dex.recordClaim("NOPE-4", "claude")).rejects.toMatchObject({
    code: "SUBTASK_UNKNOWN",
  });
  await expect(dex.recordDod("NOPE-5", "x", true)).rejects.toMatchObject({
    code: "SUBTASK_UNKNOWN",
  });
  expect(dex.db.getSubtask("mcp-profile-hub", "X-1")).toBeUndefined();
  dex.close();
});

test("recordIdeas is atomic", async () => {
  const { dex } = await demoProject();
  const before = dex.db.listIdeas("mcp-profile-hub").length;
  await expect(
    dex.recordIdeas([
      { key: "PD-500", title: "ok", status: "x", maturity: "Now", rank: 1 },
      // Bypasses the input schema on purpose to hit the NOT NULL constraint mid-batch.
      {
        key: "PD-501",
        title: undefined as unknown as string,
        status: "x",
        maturity: "Now",
        rank: 2,
      },
    ]),
  ).rejects.toThrow();
  expect(dex.db.listIdeas("mcp-profile-hub").length).toBe(before);
  dex.close();
});

test("recordDod toggles an existing item and appends a new one", async () => {
  const { dex } = await demoProject();
  const toggled = await dex.recordDod("MCP-101", "GET /profiles returns the catalog", false);
  expect(toggled.dod.find((item) => item.text.startsWith("GET"))?.done).toBe(false);
  const added = await dex.recordDod("MCP-101", "Docs updated", true);
  expect(added.dod.length).toBe(4);
  expect(added.dod.at(-1)).toEqual({ text: "Docs updated", done: true });
  dex.close();
});

test("recordCodebase attaches to subtask, epic, or idea and rejects unknown codebases", async () => {
  const { dex } = await demoProject();
  const sub = await dex.recordCodebase("MCP-101", "website");
  expect(sub).toMatchObject({ key: "MCP-101", codebases: ["api", "website"] });
  const epic = await dex.recordCodebase("MCP-100", "api");
  expect(epic).toMatchObject({ key: "MCP-100", codebases: ["api"] });
  const idea = await dex.recordCodebase("PD-30", "website");
  expect(idea).toMatchObject({ key: "PD-30", codebases: ["website"] });
  await expect(dex.recordCodebase("PD-30", "mobile")).rejects.toMatchObject({
    code: "CODEBASE_UNKNOWN",
  });
  await expect(dex.recordCodebase("NOPE", "api")).rejects.toMatchObject({ code: "KEY_UNKNOWN" });
  dex.close();
});

test("forget cascades: subtask takes its claim, epic its subtasks, idea everything", async () => {
  const { dex } = await demoProject();
  const id = "mcp-profile-hub";

  const sub = await dex.forget("MCP-101");
  expect(sub).toMatchObject({ kind: "subtask", removed: { subtasks: 1, claims: 1 } });
  expect(dex.db.getSubtask(id, "MCP-101")).toBeUndefined();
  expect(dex.db.listClaims(id).some((claim) => claim.subtaskKey === "MCP-101")).toBe(false);

  const spec = await dex.forget("PD-12", "prd");
  expect(spec).toMatchObject({ kind: "spec", spec: "prd", removed: { specs: 1 } });
  expect(dex.db.listSpecs(id, "PD-12")).toEqual([]);
  await expect(dex.forget("PD-12", "prd")).rejects.toMatchObject({ code: "KEY_UNKNOWN" });

  const epic = await dex.forget("MCP-100");
  expect(epic).toMatchObject({ kind: "epic", removed: { epics: 1, subtasks: 2, claims: 0 } });
  expect(dex.db.listSubtasks(id, "MCP-100")).toEqual([]);

  const idea = await dex.forget("PD-18");
  expect(idea).toMatchObject({ kind: "idea", removed: { ideas: 1, specs: 2 } });
  expect(dex.db.getIdea(id, "PD-18")).toBeUndefined();

  await expect(dex.forget("NOPE")).rejects.toMatchObject({ code: "KEY_UNKNOWN" });
  expect(dex.db.listIdeas(id).map((item) => item.key)).toEqual(["PD-12", "PD-21", "PD-30"]);
  dex.close();
});

test("status without a key focuses the most mature idea; unknown keys carry a hint", async () => {
  const { dex } = await demoProject();
  const status = await dex.status();
  expect(status.focused?.idea.maturity).toBe("Now");
  const error = await dex.status("PD-404").catch((e: unknown) => e);
  expect(error).toBeInstanceOf(DexError);
  expect((error as DexError).hint).toContain("dex ideas");
  dex.close();
});

test("completeness treats a missing epic as zero delivery", () => {
  const score = completenessOf({
    specs: [{ ideaKey: "X", kind: "prd", title: "PRD" }],
    epics: [],
  });
  expect(score.delivery).toBe(0);
  expect(score.prd).toBe(true);
  expect(score.overall).toBeLessThan(1);
});

test("claims and ingests go stale after the configured hours", async () => {
  const now = Date.parse("2026-01-02T00:00:00Z");
  const fresh = { subtaskKey: "X", agent: "a", startedAt: "2026-01-01T20:00:00Z" };
  expect(claimIsStale(fresh, 8, now)).toBe(false);
  expect(claimIsStale({ ...fresh, startedAt: "2026-01-01T10:00:00Z" }, 8, now)).toBe(true);

  const { dex, project } = await demoProject();
  expect(boardOf(project, [], undefined).ingestStale).toBe(true);
  expect(boardOf(project, [], new Date().toISOString()).ingestStale).toBe(false);
  expect(boardOf(project, [], "2000-01-01T00:00:00Z").ingestStale).toBe(true);
  dex.close();
});

test("two repos share one board and only recommend their own subtasks", async () => {
  const api = await demoProject();
  api.dex.close();

  const website = await createFixtureRepo();
  const web = await Dex.open({ cwd: website.root, home: api.home });
  await applySetup(web, {
    name: "MCP Profile Hub",
    workspace: "mcp-profile-hub",
    join: true,
    codebase: "website",
    matchField: "labels",
    matchValues: ["website"],
    deliveryProject: "WEB",
    confluenceSpace: "WEB",
    parentPage: "Website specs",
  });
  const spec = await web.lookSpec("PD-12", "prd");
  expect(spec.space).toBe("WEB");
  expect(spec.parentPage).toBe("Website specs");
  expect(spec.codebase).toBe("website");
  expect((await web.lookEpic("PD-12")).deliveryProject).toBe("WEB");
  const here = await web.idea("PD-12");
  expect(here.recommended?.label).toContain("MCP-103");
  expect(here.epics[0]?.subtasks.find((item) => item.key === "MCP-101")?.here).toBe(false);
  expect(web.listCodebases().map((row) => row.id)).toEqual(["api", "website"]);
  web.close();

  const again = await Dex.open({ cwd: api.root, home: api.home });
  expect((await again.idea("PD-12")).recommended?.label).toContain("MCP-101");
  again.close();
});

test("status always keeps more than one option when the tree is not empty", async () => {
  const { dex } = await demoProject();
  const views = (await dex.ideas()).views;
  for (const view of views) expect(statusOf(view, views.length).options.length).toBeGreaterThan(1);
  dex.close();
});
