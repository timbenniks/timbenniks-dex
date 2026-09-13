import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { afterEach, expect, test } from "vitest";
import { CLI, demoProject } from "./helpers.ts";

let client: Client | undefined;

afterEach(async () => {
  await client?.close();
  client = undefined;
});

async function connect(root: string, home: string) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [CLI, "mcp"],
    cwd: root,
    env: { ...(process.env as Record<string, string>), DEX_HOME: home },
    stderr: "pipe",
  });
  client = new Client({ name: "dex-test", version: "0.0.0" });
  await client.connect(transport);
  return client;
}

function text(result: CallToolResult) {
  const block = result.content[0];
  if (block?.type !== "text") throw new Error("expected text content");
  return JSON.parse(block.text);
}

test("initialize, tools/list with real schemas, and the skill resource", async () => {
  const { root, home, dex } = await demoProject();
  dex.close();
  const mcp = await connect(root, home);

  expect(mcp.getServerVersion()?.name).toBe("dex");
  expect(mcp.getInstructions()).toContain("status");

  const { tools } = await mcp.listTools();
  const names = tools.map((tool) => tool.name);
  for (const name of ["look_ideas", "status", "record_ideas", "record_subtask", "record_release"]) {
    expect(names).toContain(name);
  }
  const recordIdea = tools.find((tool) => tool.name === "record_idea")!;
  const schema = recordIdea.inputSchema as {
    properties: Record<string, unknown>;
    required?: string[];
  };
  expect(Object.keys(schema.properties)).toEqual(
    expect.arrayContaining(["key", "title", "description", "url", "rank", "codebases"]),
  );
  expect(schema.required).toEqual(["key", "title"]);
  const recordIdeas = tools.find((tool) => tool.name === "record_ideas")!;
  const ideasSchema = recordIdeas.inputSchema as unknown as {
    properties: { ideas: { items?: unknown } };
  };
  expect(ideasSchema.properties.ideas.items).toBeDefined();
  expect(tools.find((tool) => tool.name === "status")?.annotations?.readOnlyHint).toBe(true);

  const { resources } = await mcp.listResources();
  expect(resources[0]?.uri).toBe("skill://dex/dex-discovery");
  const read = await mcp.readResource({ uri: "skill://dex/dex-discovery" });
  const content = read.contents[0] as { mimeType?: string; text?: string };
  expect(content.mimeType).toBe("text/markdown");
  expect(content.text).toContain("name: dex-discovery");
  expect(content.text).toContain("Do not invent a default");
});

test("status and record tools round-trip through the SDK", async () => {
  const { root, home, dex } = await demoProject();
  dex.close();
  const mcp = await connect(root, home);

  const status = text(
    (await mcp.callTool({ name: "status", arguments: { key: "PD-12" } })) as CallToolResult,
  );
  expect(status.focused.recommended.id).toBe("start_subtask");

  const recorded = text(
    (await mcp.callTool({
      name: "record_subtask",
      arguments: {
        key: "MCP-104",
        epicKey: "MCP-100",
        title: "Via MCP",
        dod: ["tests", { text: "docs", done: true }],
      },
    })) as CallToolResult,
  );
  const sub = recorded.epics[0].subtasks.find((item: { key: string }) => item.key === "MCP-104");
  expect(sub.branch).toBe("feat/MCP-104-via-mcp");
  expect(sub.dod).toEqual([
    { text: "tests", done: false },
    { text: "docs", done: true },
  ]);
  expect(sub.codebases).toEqual(["api"]);

  const ideas = text(
    (await mcp.callTool({
      name: "record_ideas",
      arguments: { ideas: [{ key: "PD-90", title: "Bulk", maturity: "Next" }] },
    })) as CallToolResult,
  );
  expect(ideas.some((view: { idea: { key: string } }) => view.idea.key === "PD-90")).toBe(true);

  const released = text(
    (await mcp.callTool({
      name: "record_release",
      arguments: { subtaskKey: "MCP-101" },
    })) as CallToolResult,
  );
  expect(released).toEqual({ released: "MCP-101" });
});

test("tool failures are isError results with a code and hint, not protocol errors", async () => {
  const { root, home, dex } = await demoProject();
  dex.close();
  const mcp = await connect(root, home);

  const orphan = (await mcp.callTool({
    name: "record_subtask",
    arguments: { key: "X-1", epicKey: "NOPE", title: "orphan" },
  })) as CallToolResult;
  expect(orphan.isError).toBe(true);
  expect(text(orphan)).toMatchObject({
    error: "EPIC_UNKNOWN",
    hint: expect.stringContaining("record_epic"),
  });

  const unknownIdea = (await mcp.callTool({
    name: "status",
    arguments: { key: "PD-404" },
  })) as CallToolResult;
  expect(unknownIdea.isError).toBe(true);
  expect(text(unknownIdea).error).toBe("IDEA_UNKNOWN");

  // Schema violations are rejected by the SDK before our code runs.
  const invalid = (await mcp.callTool({
    name: "look_spec",
    arguments: { ideaKey: "PD-12", kind: "banana" },
  })) as CallToolResult;
  expect(invalid.isError).toBe(true);

  // Unknown tool: the SDK answers with a -32602 error, which the client surfaces as isError.
  const missing = (await mcp.callTool({ name: "nope", arguments: {} })) as CallToolResult;
  expect(missing.isError).toBe(true);
  expect(JSON.stringify(missing.content)).toContain("nope not found");
});
