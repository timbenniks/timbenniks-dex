import { PassThrough } from "node:stream";
import { stripVTControlCharacters } from "node:util";
import { S_RADIO_ACTIVE } from "@clack/prompts";
import { afterEach, expect, test, vi } from "vitest";
import { runInteractive } from "../src/interactive.ts";
import { configurePrompts } from "../src/prompt.ts";
import { demoProject } from "./helpers.ts";

const KEY = { up: "\u001b[A", down: "\u001b[B", enter: "\r" };
const MENU = [
  "Status",
  "Ideas",
  "Look",
  "Record",
  "Forget",
  "Branch name",
  "Board",
  "Setup",
  "Doctor",
  "Codebases",
  "Quit",
];

/**
 * Fake terminal. We type into `input` and read what clack draws from `output`.
 * Every wait is on the drawn screen, so the test never sleeps blind.
 */
function terminal() {
  const input = new PassThrough();
  const output = new PassThrough();
  let screen = "";
  output.on("data", (chunk: Buffer) => {
    // Strip colour and cursor codes so assertions can match plain text.
    screen += stripVTControlCharacters(chunk.toString());
  });
  const mark = () => screen.length;
  const since = (from: number) => screen.slice(from);
  const waitFor = (text: string, from = 0, timeout = 5_000) =>
    new Promise<void>((resolve, reject) => {
      const started = Date.now();
      const tick = () => {
        if (since(from).includes(text)) return resolve();
        if (Date.now() - started > timeout) {
          return reject(new Error(`Timed out waiting for "${text}". Screen:\n${since(from)}`));
        }
        setTimeout(tick, 5);
      };
      tick();
    });
  const press = async (key: string, expectText: string) => {
    const from = mark();
    input.write(key);
    await waitFor(expectText, from);
  };
  /** Move the highlight to `label` (from the top of the menu) and press Enter. */
  const choose = async (label: string) => {
    await waitFor(`${S_RADIO_ACTIVE} ${MENU[0]}`);
    for (let i = 1; i <= MENU.indexOf(label); i++) {
      await press(KEY.down, `${S_RADIO_ACTIVE} ${MENU[i]}`);
    }
    input.write(KEY.enter);
  };
  return { input, output, waitFor, press, choose, mark, screen: () => screen };
}

afterEach(() => {
  configurePrompts({});
  vi.restoreAllMocks();
});

test("menu: Ideas prints the tree, Forget removes a subtask, Quit exits", async () => {
  const { dex } = await demoProject();
  const term = terminal();
  const logged: string[] = [];
  vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
    logged.push(args.map(String).join(" "));
  });

  const session = runInteractive(dex, { input: term.input, output: term.output });

  await term.waitFor("MCP Profile Hub");
  let from = term.mark();
  await term.choose("Ideas");
  await term.waitFor(`${S_RADIO_ACTIVE} Status`, from); // menu is back
  expect(logged.join("\n")).toContain("PD-12");
  expect(logged.join("\n")).toContain("claude on MCP-101");

  from = term.mark();
  await term.choose("Forget");
  await term.waitFor("Idea, epic, or subtask key", from);
  await term.press(KEY.enter, "Forget MCP-101"); // accept the placeholder, reach the confirm
  from = term.mark();
  term.input.write("y");
  await term.waitFor(`${S_RADIO_ACTIVE} Status`, from);
  expect(logged.join("\n")).toContain("Forgot MCP-101: 1 subtask, 1 claim.");
  expect(dex.db.getSubtask("mcp-profile-hub", "MCP-101")).toBeUndefined();

  await term.press(KEY.up, `${S_RADIO_ACTIVE} Quit`); // wraps from the top
  term.input.write(KEY.enter);
  await session;
  expect(term.screen()).toContain("Later.");
  dex.close();
});

test("menu without a project explains setup and still exits cleanly", async () => {
  const { dex } = await demoProject();
  vi.spyOn(dex, "ideas").mockRejectedValue(new Error("Could not infer the Dex project."));
  const term = terminal();
  vi.spyOn(console, "log").mockImplementation(() => {});

  const session = runInteractive(dex, { input: term.input, output: term.output });
  await term.waitFor("Need setup");
  let from = term.mark();
  await term.choose("Status");
  await term.waitFor("No project", from);
  await term.waitFor(`${S_RADIO_ACTIVE} Status`, from);
  from = term.mark();
  await term.press(KEY.up, `${S_RADIO_ACTIVE} Quit`);
  term.input.write(KEY.enter);
  await session;
  expect(term.screen().slice(from)).toContain("Later.");
  dex.close();
});

test("outside a TTY with no injected streams the menu degrades to a listing", async () => {
  const { dex } = await demoProject();
  const logged: string[] = [];
  vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
    logged.push(args.map(String).join(" "));
  });
  const stdin = Object.getOwnPropertyDescriptor(process.stdin, "isTTY");
  Object.defineProperty(process.stdin, "isTTY", { value: false, configurable: true });
  try {
    await runInteractive(dex);
  } finally {
    if (stdin) Object.defineProperty(process.stdin, "isTTY", stdin);
    else delete (process.stdin as { isTTY?: boolean }).isTTY;
  }
  expect(logged.join("\n")).toContain("PD-12");
  dex.close();
});
