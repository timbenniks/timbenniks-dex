#!/usr/bin/env bun
import {
  AcpClient,
  type AcpPermissionOutcome,
  acpActivityLines,
  describePermission,
  type JsonRpcMessage,
  lastAcpActivity,
  permissionDecision,
  unlinkSocket,
} from "./acp";

const argv = process.argv.slice(2);
const dash = argv.indexOf("--");
const hostArgs = dash >= 0 ? argv.slice(0, dash) : argv;
const agentCmd = dash >= 0 ? argv.slice(dash + 1) : [];

function flag(name: string) {
  const index = hostArgs.indexOf(`--${name}`);
  return index >= 0 ? hostArgs[index + 1] : undefined;
}

const cwd = flag("cwd") ?? process.cwd();
const socketArg = flag("socket");
const transcriptPath = flag("transcript");
const autoAllow = hostArgs.includes("--yes");
const bin = agentCmd[0];
const agentArgs = agentCmd.slice(1);

if (!socketArg || !bin) {
  console.error("acp-host requires --socket and an agent command after --");
  process.exit(2);
}

const socketPath = socketArg;
const agentBin = bin;

unlinkSocket(socketPath);

type ParkedPermission = {
  params: unknown;
  resolve: (outcome: AcpPermissionOutcome) => void;
};

let parked: ParkedPermission | undefined;
let lastStopReason: string | undefined;

const client = AcpClient.spawn(agentBin, agentArgs, cwd, {
  autoAllow,
  timeoutMs: 20_000,
  onPermission: autoAllow
    ? undefined
    : (params) =>
        new Promise((resolve) => {
          parked = { params, resolve };
          writeTranscript();
        }),
});

function activityPayload() {
  const activities = acpActivityLines(client.updates);
  return {
    sessionId: client.sessionId,
    updates: client.updates.length,
    permissions: client.permissions.length,
    lastActivity: lastAcpActivity(client.updates),
    activities,
    autoAllow,
    pendingPermission: parked ? describePermission(parked.params) : undefined,
  };
}

function writeTranscript() {
  if (!transcriptPath) return;
  const payload = {
    ready: true,
    stopReason: lastStopReason,
    updates: client.updates,
    permissions: client.permissions,
    sessionId: client.sessionId,
    lastActivity: lastAcpActivity(client.updates),
    activities: acpActivityLines(client.updates),
    autoAllow,
    pendingPermission: parked ? describePermission(parked.params) : undefined,
  };
  void Bun.write(transcriptPath, `${JSON.stringify(payload, null, 2)}\n`);
}

async function handle(message: JsonRpcMessage) {
  if (message.method === "status") {
    return activityPayload();
  }
  if (message.method === "permission") {
    if (!parked) throw new Error("No ACP permission request is pending.");
    const decision = permissionParams(message.params);
    const outcome = permissionDecision(parked.params, decision);
    parked.resolve(outcome);
    parked = undefined;
    writeTranscript();
    return { ok: true, outcome, ...activityPayload() };
  }
  if (message.method === "prompt") {
    const text = String((message.params as { text?: string } | undefined)?.text ?? "");
    const prompted = await client.prompt(text);
    lastStopReason = prompted.stopReason;
    writeTranscript();
    return {
      stopReason: prompted.stopReason,
      ...activityPayload(),
    };
  }
  if (message.method === "shutdown") {
    setTimeout(() => void shutdown(), 10);
    return { ok: true };
  }
  throw new Error(`Unsupported host method ${message.method}`);
}

function permissionParams(params: unknown): "allow" | "deny" | { optionId: string } {
  if (!params || typeof params !== "object") return "deny";
  const body = params as { outcome?: string; optionId?: string };
  if (body.outcome === "cancelled" || body.outcome === "deny") return "deny";
  if (typeof body.optionId === "string" && body.optionId) return { optionId: body.optionId };
  if (body.outcome === "selected" || body.outcome === "allow") return "allow";
  return "deny";
}

let server: ReturnType<typeof Bun.listen> | undefined;
const buffers = new WeakMap<object, string>();
let rpcQueue: Promise<void> = Promise.resolve();

function enqueueRpc(task: () => Promise<void>) {
  rpcQueue = rpcQueue.then(task, task);
  return rpcQueue;
}

function serializeMethod(method?: string) {
  return method === "prompt" || method === "shutdown";
}

async function shutdown() {
  try {
    parked?.resolve({ outcome: "cancelled" });
    parked = undefined;
  } catch {
    // already resolved
  }
  try {
    await client.close();
  } catch {
    // already gone
  }
  try {
    server?.stop(true);
  } catch {
    // already stopped
  }
  unlinkSocket(socketPath);
  process.exit(0);
}

process.on("SIGTERM", () => void shutdown());
process.on("SIGINT", () => void shutdown());

try {
  await client.initialize();
  await client.newSession(cwd);
  writeTranscript();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  await shutdown();
}

server = Bun.listen({
  unix: socketPath,
  socket: {
    data(socket, data) {
      const next = `${buffers.get(socket) ?? ""}${new TextDecoder().decode(data)}`;
      const lines = next.split(/\r?\n/);
      buffers.set(socket, lines.pop() ?? "");
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        let message: JsonRpcMessage;
        try {
          message = JSON.parse(trimmed) as JsonRpcMessage;
        } catch {
          continue;
        }
        const run = async () => {
          try {
            const result = await handle(message);
            socket.write(`${JSON.stringify({ jsonrpc: "2.0", id: message.id, result })}\n`);
          } catch (error) {
            socket.write(
              `${JSON.stringify({
                jsonrpc: "2.0",
                id: message.id,
                error: {
                  code: -32000,
                  message: error instanceof Error ? error.message : String(error),
                },
              })}\n`,
            );
          }
        };
        if (serializeMethod(message.method)) void enqueueRpc(run);
        else void run();
      }
    },
    error() {
      // connection-level errors are ignored; the caller times out
    },
  },
});
