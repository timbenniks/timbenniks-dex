import { expect, test } from "bun:test";
import { formatTopBar } from "../src/tui";

test("formatTopBar keeps title, status, and nav on separate lines", () => {
  const text = formatTopBar({
    width: 80,
    projectName: "Dex Repo Test",
    version: "0.1.0",
    greeting: "Good morning.",
    attention: 2,
    navIndex: 0,
  });
  const lines = text.split("\n");
  expect(lines).toHaveLength(3);
  expect(lines[0]).toStartWith("Dex ─ Dex Repo Test");
  expect(lines[0]).toEndWith("v0.1.0");
  expect(lines[1]).toBe("  Good morning.  2 need attention.");
  expect(lines[2]).toContain("[Home]");
});
