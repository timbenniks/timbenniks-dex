import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { render } from "ink-testing-library";
import { createElement } from "react";
import { beforeEach, describe, expect, it } from "vitest";

import { addRun } from "./commands";
import { App } from "./tui";

beforeEach(() => {
  process.env.DEX_HOME = mkdtempSync(join(tmpdir(), "dex-tui-test-"));
});

describe("TUI", () => {
  it("renders the header and empty state", () => {
    const { lastFrame } = render(createElement(App));
    const frame = lastFrame() ?? "";
    expect(frame).toContain("dex");
    expect(frame).toContain("No runs yet");
    expect(frame).toContain("q quit");
  });

  it("renders existing runs with their status", () => {
    addRun("render me", "coder");
    const { lastFrame } = render(createElement(App));
    const frame = lastFrame() ?? "";
    expect(frame).toContain("render me");
    expect(frame).toContain("queued");
    expect(frame).toContain("coder");
  });
});
