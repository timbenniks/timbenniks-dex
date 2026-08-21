import { expect, test } from "bun:test";
import { join } from "node:path";
import { AcpClient, acpActivityLines, permissionOptionId } from "../src/acp";
import { writeYaml } from "../src/config";
import { Dex } from "../src/dex";
import { createFixtureRepo } from "./helpers";

const fixture = join(import.meta.dir, "fixtures/acp-agent.ts");

test("ACP client initializes a session and records updates", async () => {
  const client = AcpClient.spawn(process.execPath, [fixture], process.cwd(), { autoAllow: true });
  try {
    const initialized = await client.initialize();
    expect(initialized.protocolVersion).toBe(1);
    const created = await client.newSession(process.cwd());
    expect(created.sessionId).toBe("sess-mock");
    const prompted = await client.prompt("Ship profile discovery.");
    expect(prompted.stopReason).toBe("end_turn");
    expect(client.updates.some((update) => update.method === "session/update")).toBe(true);
    expect(client.permissions.length).toBe(1);
  } finally {
    await client.close();
  }
});

test("acpActivityLines summarizes message, thought, and tool updates", () => {
  expect(
    acpActivityLines([
      {
        method: "session/update",
        params: {
          update: { sessionUpdate: "tool_call", title: "Read", status: "pending" },
        },
      },
      {
        method: "session/update",
        params: {
          update: {
            sessionUpdate: "agent_thought_chunk",
            content: { type: "text", text: "checking the worktree" },
          },
        },
      },
      {
        method: "session/update",
        params: {
          update: {
            sessionUpdate: "agent_message_chunk",
            content: { type: "text", text: "mock acp complete" },
          },
        },
      },
    ]),
  ).toEqual(["tool  Read  pending", "thought  checking the worktree", "mock acp complete"]);
});

test("permissionOptionId only selects allow options", () => {
  expect(
    permissionOptionId({
      options: [
        { optionId: "reject", kind: "reject_once" },
        { optionId: "allow-once", kind: "allow_once" },
      ],
    }),
  ).toBe("allow-once");
  expect(permissionOptionId({ options: [{ optionId: "reject", kind: "reject_once" }] })).toBe(
    undefined,
  );
});

test("ACP client cancels permission requests without auto-allow", async () => {
  const client = AcpClient.spawn(process.execPath, [fixture], process.cwd(), { autoAllow: false });
  try {
    await client.initialize();
    await client.newSession(process.cwd());
    await client.prompt("Need a tool.");
    expect(client.permissions.length).toBe(1);
  } finally {
    await client.close();
  }
});

test(
  "ACP runtime keeps a live session for follow-up prompts",
  async () => {
    const { root, home } = await createFixtureRepo();
    const dex = await Dex.open({ cwd: root, home, yes: true });
    try {
      const project = await dex.init({ demo: true, name: "MCP Profile Hub" });
      await writeYaml(join(root, ".dex", "project.yaml"), {
        ...project.config,
        agents: {
          ...project.config.agents,
          implementation: {
            ...project.config.agents.implementation,
            runtime: "acp",
            command: `${process.execPath} ${fixture}`,
          },
        },
      });
      const previous = process.env.DEX_ACP_STUB;
      delete process.env.DEX_ACP_STUB;
      try {
        const started = await dex.start("MCP-482", { runtime: "acp", yes: true });
        expect(started.session.runtime).toBe("acp");
        expect(started.session.status).toBe("running");
        expect(started.session.metadata?.acpSessionId).toBe("sess-mock");
        const sent = await dex.send("MCP-482", "Also cover the error path.");
        expect(sent.status).toBe("running");
        expect(Number(sent.metadata?.updates)).toBeGreaterThan(1);
        expect(sent.metadata?.activities).toContain("mock acp complete");
        const transcript = await Bun.file(join(started.worktree.path, ".dex", "acp.json")).json();
        expect(transcript.sessionId).toBe("sess-mock");
        expect(transcript.stopReason).toBe("end_turn");
        expect(transcript.autoAllow).toBe(true);
        const stopped = await dex.stop("MCP-482");
        expect(stopped.status).toBe("stopped");
      } finally {
        if (previous === undefined) delete process.env.DEX_ACP_STUB;
        else process.env.DEX_ACP_STUB = previous;
      }
    } finally {
      dex.close();
    }
  },
  { timeout: 20_000 },
);
