import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { type Dex, readSkill, SKILL_NAME } from "./dex.ts";
import { DexError } from "./errors.ts";
import {
  claimInputSchema,
  codebaseInputSchema,
  dodInputSchema,
  epicInputSchema,
  ideaInputSchema,
  ideasInputSchema,
  releaseInputSchema,
  specInputSchema,
  specKindSchema,
  subtaskInputSchema,
} from "./schemas.ts";
import { VERSION } from "./version.ts";

export const SKILL_URI = `skill://dex/${SKILL_NAME}`;

const key = z.string().trim().min(1);
const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true };
const write = { readOnlyHint: false, destructiveHint: false, idempotentHint: true };

export function createMcpServer(dex: Dex) {
  const server = new McpServer(
    { name: "dex", version: VERSION },
    {
      instructions:
        "Dex is the playbook and local memory for a Jira Product Discovery board. Call `status` first, show the user the options, and wait. Then follow the matching `look_*` recipe with your own Atlassian tools and `record_*` what you created. Dex never talks to Jira or Confluence.",
    },
  );

  // Look: recipes. Dex does not fetch anything.
  server.registerTool(
    "look_ideas",
    {
      description:
        "JQL, fields, and codebase map for the Discovery board. Dex does not fetch Jira.",
      annotations: readOnly,
    },
    () => run(() => dex.lookIdeas()),
  );
  server.registerTool(
    "look_idea",
    {
      description: "How to fetch one idea and its links, plus the cached view if any.",
      inputSchema: { key: key.describe("Idea key, e.g. PD-12") },
      annotations: readOnly,
    },
    ({ key }) => run(() => dex.lookIdea(key)),
  );
  server.registerTool(
    "look_spec",
    {
      description: "Confluence recipe for a PRD or TRD in this repo's space.",
      inputSchema: { ideaKey: key, kind: specKindSchema },
      annotations: readOnly,
    },
    ({ ideaKey, kind }) => run(() => dex.lookSpec(ideaKey, kind)),
  );
  server.registerTool(
    "look_epic",
    {
      description: "How to create a delivery epic in this repo's Jira project and link it.",
      inputSchema: { ideaKey: key },
      annotations: readOnly,
    },
    ({ ideaKey }) => run(() => dex.lookEpic(ideaKey)),
  );
  server.registerTool(
    "look_subtask",
    {
      description: "How to create a subtask and which branch to cut in this repo.",
      inputSchema: {
        epicKey: key,
        title: key.describe("Subtask title"),
        keyHint: key.optional().describe("Subtask key if already known, for the branch name"),
      },
      annotations: readOnly,
    },
    ({ epicKey, title, keyHint }) => run(() => dex.lookSubtask(epicKey, title, keyHint)),
  );
  server.registerTool(
    "branch_name",
    {
      description: "Compute the branch name for a subtask from this repo's prefix.",
      inputSchema: { key, title: key },
      annotations: readOnly,
    },
    ({ key, title }) => run(async () => ({ branch: await dex.branchName(key, title) })),
  );

  // Status: advice.
  server.registerTool(
    "status",
    {
      description:
        "Local tree plus a recommended option and the alternatives. Ask the user before acting.",
      inputSchema: { key: key.optional().describe("Idea key. Omit for the whole board.") },
      annotations: readOnly,
    },
    ({ key }) => run(() => dex.status(key)),
  );
  server.registerTool(
    "board",
    { description: "Full Discovery board from the local cache.", annotations: readOnly },
    () => run(() => dex.board()),
  );

  // Record: the cache.
  server.registerTool(
    "record_ideas",
    {
      description: "Store ideas the harness fetched. Replaces fields on existing keys.",
      inputSchema: { ideas: ideasInputSchema },
      annotations: write,
    },
    ({ ideas }) => run(() => dex.recordIdeas(ideas)),
  );
  server.registerTool(
    "record_idea",
    {
      description: "Store one idea.",
      inputSchema: ideaInputSchema.shape,
      annotations: write,
    },
    (input) => run(() => dex.recordIdea(ideaInputSchema.parse(input))),
  );
  server.registerTool(
    "record_spec",
    {
      description: "Store a Confluence PRD/TRD link on an idea. The idea must be recorded first.",
      inputSchema: specInputSchema.shape,
      annotations: write,
    },
    (input) => run(() => dex.recordSpec(specInputSchema.parse(input))),
  );
  server.registerTool(
    "record_epic",
    {
      description: "Store a delivery epic under an idea. The idea must be recorded first.",
      inputSchema: epicInputSchema.shape,
      annotations: write,
    },
    (input) => run(() => dex.recordEpic(epicInputSchema.parse(input))),
  );
  server.registerTool(
    "record_subtask",
    {
      description:
        "Store a subtask with branch, DoD, and codebases. The epic must be recorded first. Codebases default to this repo.",
      inputSchema: subtaskInputSchema.shape,
      annotations: write,
    },
    (input) => run(() => dex.recordSubtask(subtaskInputSchema.parse(input))),
  );
  server.registerTool(
    "record_codebase",
    {
      description: "Attach an idea, epic, or subtask to a codebase on this board.",
      inputSchema: codebaseInputSchema.shape,
      annotations: write,
    },
    ({ key, codebase }) => run(() => dex.recordCodebase(key, codebase)),
  );
  server.registerTool(
    "record_dod",
    {
      description: "Check, uncheck, or add a Definition of Done item on a subtask.",
      inputSchema: dodInputSchema.shape,
      annotations: write,
    },
    ({ subtaskKey, text, done }) => run(() => dex.recordDod(subtaskKey, text, done)),
  );
  server.registerTool(
    "record_claim",
    {
      description: "Mark who is working a subtask.",
      inputSchema: claimInputSchema.shape,
      annotations: write,
    },
    ({ subtaskKey, agent, note }) => run(() => dex.recordClaim(subtaskKey, agent, note)),
  );
  server.registerTool(
    "record_release",
    {
      description: "Clear a subtask claim.",
      inputSchema: releaseInputSchema.shape,
      annotations: { ...write, destructiveHint: true },
    },
    ({ subtaskKey }) => run(() => dex.recordRelease(subtaskKey)),
  );

  server.registerTool(
    "forget",
    {
      description:
        "Remove a key from the cache. Subtasks take their claim, epics their subtasks, ideas everything under them. Pass spec to remove only that spec on an idea. Confirm with the user first.",
      inputSchema: { key, spec: specKindSchema.optional() },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
    },
    ({ key, spec }) => run(() => dex.forget(key, spec)),
  );

  server.registerResource(
    SKILL_NAME,
    SKILL_URI,
    {
      description: "How to work a Discovery idea through Dex. Ask the user after status.",
      mimeType: "text/markdown",
    },
    async (uri) => ({
      contents: [{ uri: uri.href, mimeType: "text/markdown", text: await readSkill() }],
    }),
  );

  return server;
}

export async function runMcp(dex: Dex) {
  const server = createMcpServer(dex);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // The SDK transport does not watch for stdin EOF, so a client that simply closes the
  // pipe would leave us waiting forever. Treat EOF as the end of the session.
  await new Promise<void>((resolve) => {
    transport.onclose = () => resolve();
    process.stdin.once("end", () => resolve());
    process.stdin.once("close", () => resolve());
  });
  await server.close();
}

/** Tool failures go back inside the result so the model can read and recover from them. */
async function run(fn: () => Promise<unknown> | unknown): Promise<CallToolResult> {
  try {
    const value = await fn();
    return { content: [{ type: "text", text: JSON.stringify(value ?? null, null, 2) }] };
  } catch (error) {
    const body =
      error instanceof DexError
        ? { error: error.code, message: error.message, hint: error.hint }
        : { error: "DEX_ERROR", message: error instanceof Error ? error.message : String(error) };
    return { isError: true, content: [{ type: "text", text: JSON.stringify(body, null, 2) }] };
  }
}
