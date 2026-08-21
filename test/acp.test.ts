import { expect, test } from "bun:test";
import { join } from "node:path";
import { AcpClient } from "../src/acp";
import { writeYaml } from "../src/config";
import { Dex } from "../src/dex";
import { createFixtureRepo } from "./helpers";

const fixture = join(import.meta.dir, "fixtures/acp-agent.ts");

test("ACP client initializes a session and records updates", async () => {
  const client = AcpClient.spawn(process.execPath, [fixture], process.cwd());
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

test(
  "ACP runtime persists a JSON-RPC transcript for a live mock agent",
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
        expect(started.session.status).toBe("completed");
        expect(started.session.metadata?.acpSessionId).toBe("sess-mock");
        const transcript = await Bun.file(join(started.worktree.path, ".dex", "acp.json")).json();
        expect(transcript.sessionId).toBe("sess-mock");
        expect(transcript.stopReason).toBe("end_turn");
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
