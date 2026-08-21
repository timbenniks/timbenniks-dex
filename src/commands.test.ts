import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { beforeEach, describe, expect, it } from "vitest";

import { addRun, advanceRun, listRuns, removeRun } from "./commands";

beforeEach(() => {
  process.env.DEX_HOME = mkdtempSync(join(tmpdir(), "dex-test-"));
});

describe("orchestration commands", () => {
  it("starts empty and adds runs", () => {
    expect(listRuns()).toHaveLength(0);
    const run = addRun("build feature", "coder");
    expect(run.status).toBe("queued");
    expect(run.agent).toBe("coder");
    const runs = listRuns();
    expect(runs).toHaveLength(1);
    expect(runs[0].title).toBe("build feature");
  });

  it("advances a run through its lifecycle and stops at done", () => {
    const run = addRun("ship it", "planner");
    expect(advanceRun(run.id).status).toBe("running");
    expect(advanceRun(run.id).status).toBe("done");
    expect(advanceRun(run.id).status).toBe("done");
    expect(listRuns()[0].steps).toContain("queued -> running");
    expect(listRuns()[0].steps).toContain("running -> done");
  });

  it("removes a run", () => {
    const run = addRun("temp", "reviewer");
    removeRun(run.id);
    expect(listRuns()).toHaveLength(0);
  });

  it("throws when advancing or removing an unknown run", () => {
    expect(() => advanceRun("missing")).toThrow(/Run not found/);
    expect(() => removeRun("missing")).toThrow(/Run not found/);
  });

  it("persists runs across store reads", () => {
    addRun("first", "planner");
    addRun("second", "tester");
    expect(listRuns().map((r) => r.title)).toEqual(["first", "second"]);
  });

  it("refuses to overwrite a corrupt store", () => {
    const path = join(process.env.DEX_HOME!, "store.json");
    writeFileSync(path, "{not-json", "utf8");
    expect(() => addRun("keep me", "coder")).toThrow(/Corrupt store/);
    expect(readFileSync(path, "utf8")).toBe("{not-json");
  });
});
