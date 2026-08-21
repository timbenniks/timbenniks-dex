#!/usr/bin/env bun
import { createInterface } from "node:readline";

function send(message: unknown) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

let pendingPromptId: number | string | undefined;
const rl = createInterface({ input: process.stdin });
for await (const line of rl) {
  const trimmed = line.trim();
  if (!trimmed) continue;
  const message = JSON.parse(trimmed) as {
    id?: number | string;
    method?: string;
    result?: { outcome?: unknown };
    params?: { sessionId?: string; prompt?: unknown };
  };
  if (message.method === "initialize") {
    send({
      jsonrpc: "2.0",
      id: message.id,
      result: {
        protocolVersion: 1,
        agentInfo: { name: "dex-mock-acp", version: "0.1.0" },
        agentCapabilities: { loadSession: false },
      },
    });
    continue;
  }
  if (message.method === "session/new") {
    send({ jsonrpc: "2.0", id: message.id, result: { sessionId: "sess-mock" } });
    continue;
  }
  if (message.method === "session/prompt") {
    pendingPromptId = message.id;
    send({
      jsonrpc: "2.0",
      method: "session/update",
      params: {
        sessionId: message.params?.sessionId ?? "sess-mock",
        update: {
          sessionUpdate: "agent_message_chunk",
          content: { type: "text", text: "mock acp complete" },
        },
      },
    });
    send({
      jsonrpc: "2.0",
      id: 900,
      method: "session/request_permission",
      params: {
        sessionId: message.params?.sessionId ?? "sess-mock",
        toolCall: { title: "Read package.json", kind: "read" },
        options: [
          { optionId: "allow-once", name: "Allow once", kind: "allow_once" },
          { optionId: "reject", name: "Reject", kind: "reject_once" },
        ],
      },
    });
    continue;
  }
  if (pendingPromptId != null && message.id === 900 && message.result) {
    send({ jsonrpc: "2.0", id: pendingPromptId, result: { stopReason: "end_turn" } });
    pendingPromptId = undefined;
    continue;
  }
  send({
    jsonrpc: "2.0",
    id: message.id,
    error: { code: -32601, message: `unknown ${message.method}` },
  });
}
