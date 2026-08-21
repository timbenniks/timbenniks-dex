import { expect, test } from "bun:test";
import { unlinkSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  AcpClient,
  acpActivityLines,
  asAcpPermission,
  describePermission,
  permissionOptionId,
  waitForPath,
} from "../src/acp";
import { writeYaml } from "../src/config";
import { Dex } from "../src/dex";
import { createFixtureRepo, tempDir } from "./helpers";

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

test("describePermission reads toolCall title and options", () => {
  expect(
    describePermission({
      sessionId: "sess-mock",
      toolCall: { title: "Read package.json", kind: "read" },
      options: [{ optionId: "allow-once", name: "Allow once", kind: "allow_once" }],
    }),
  ).toEqual({
    sessionId: "sess-mock",
    title: "Read package.json",
    tool: "read",
    options: [{ optionId: "allow-once", name: "Allow once", kind: "allow_once" }],
  });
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
        const [first, second] = await Promise.all([
          dex.send("MCP-482", "Also cover the error path."),
          dex.send("MCP-482", "And the empty-state."),
        ]);
        expect(first.status).toBe("running");
        expect(second.status).toBe("running");
        expect(Number(first.metadata?.updates)).toBeGreaterThan(1);
        expect(Number(second.metadata?.updates)).toBeGreaterThan(1);
        const latest = dex.db.getAgentRun(started.session.id);
        expect(Number(latest?.metadata?.updates)).toBeGreaterThanOrEqual(
          Math.max(Number(first.metadata?.updates), Number(second.metadata?.updates)),
        );
        expect(latest?.metadata?.activities).toContain("mock acp complete");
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

test("dex send refuses follow-ups on non-ACP sessions", async () => {
  const { root, home } = await createFixtureRepo();
  const dex = await Dex.open({ cwd: root, home, yes: true });
  try {
    const project = await dex.init({ demo: true, name: "MCP Profile Hub" });
    dex.db.insertAgentRun({
      id: "run-term",
      projectId: project.config.project.id,
      workItemId: "MCP-482",
      runtime: "terminal",
      agent: "claude",
      role: "implementation",
      status: "running",
      startedAt: new Date().toISOString(),
    });
    await expect(dex.send("MCP-482", "hello")).rejects.toMatchObject({
      code: "SEND_UNSUPPORTED",
    });
  } finally {
    dex.close();
  }
});

test(
  "waitForPath ignores a stale socket until the host answers status",
  async () => {
    const dir = await tempDir("acp-sock");
    const socketPath = join(dir, "acp.sock");
    await writeFile(socketPath, "stale");
    let ready = false;
    const waiting = waitForPath(socketPath, 4_000).then(() => {
      ready = true;
    });
    await Bun.sleep(80);
    expect(ready).toBe(false);
    try {
      unlinkSync(socketPath);
    } catch {
      // already gone
    }
    const server = Bun.listen({
      unix: socketPath,
      socket: {
        data(socket, data) {
          const buffer = new TextDecoder().decode(data);
          for (const line of buffer.split(/\r?\n/)) {
            const trimmed = line.trim();
            if (!trimmed) continue;
            const message = JSON.parse(trimmed) as { id?: string };
            socket.write(
              `${JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { ok: true } })}\n`,
            );
          }
        },
      },
    });
    try {
      await waiting;
      expect(ready).toBe(true);
    } finally {
      server.stop(true);
      try {
        unlinkSync(socketPath);
      } catch {
        // already gone
      }
    }
  },
  { timeout: 10_000 },
);

test(
  "ACP host parks permission requests until dex permit",
  async () => {
    const { root, home } = await createFixtureRepo();
    const dex = await Dex.open({ cwd: root, home, yes: false });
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
        const starting = dex.start("MCP-482", { runtime: "acp", autoAllow: false });
        let pending: Awaited<ReturnType<Dex["pendingAcpPermission"]>>;
        for (let attempt = 0; attempt < 50; attempt++) {
          pending = await dex.pendingAcpPermission("MCP-482");
          if (pending) break;
          await Bun.sleep(50);
        }
        expect(pending?.permission.title).toBe("Read package.json");
        expect(pending?.permission.options.some((option) => option.kind === "allow_once")).toBe(
          true,
        );
        const live = await dex.refreshAcpActivity("MCP-482");
        expect(asAcpPermission(live[0]?.metadata?.pendingPermission)?.title).toBe(
          "Read package.json",
        );
        await dex.resolveAcpPermission("MCP-482", "allow");
        const started = await starting;
        expect(started.session.status).toBe("running");
        expect(started.session.metadata?.acpSessionId).toBe("sess-mock");
        await dex.stop("MCP-482");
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
