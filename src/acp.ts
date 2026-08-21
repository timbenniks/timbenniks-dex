import { unlinkSync } from "node:fs";
import { DexError } from "./errors";
import { VERSION } from "./version";

export const ACP_RPC_TIMEOUT_MS = 8_000;
export const ACP_PROMPT_TIMEOUT_MS = 15 * 60_000;

export type JsonRpcMessage = {
  jsonrpc: "2.0";
  id?: number | string;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code: number; message: string };
};

export type AcpUpdate = {
  method: string;
  params: unknown;
};

type Pending = {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
};

export class AcpClient {
  readonly updates: AcpUpdate[] = [];
  readonly permissions: unknown[] = [];
  readonly pid?: number;
  sessionId?: string;
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private buffer = "";
  private closed = false;

  constructor(
    private readonly stdin: { write(chunk: string): number | Promise<number> },
    private readonly stdout: ReadableStream<Uint8Array>,
    private readonly child: { kill(): void; exited: Promise<unknown>; pid?: number },
    private readonly timeoutMs = ACP_RPC_TIMEOUT_MS,
    readonly autoAllow = false,
    private readonly promptTimeoutMs = ACP_PROMPT_TIMEOUT_MS,
  ) {
    this.pid = child.pid;
    void this.readLoop();
    void this.child.exited.then(() => {
      if (!this.closed) this.failAll(new Error("ACP agent exited"));
    });
  }

  static spawn(
    command: string,
    args: string[],
    cwd: string,
    options: { timeoutMs?: number; promptTimeoutMs?: number; autoAllow?: boolean } = {},
  ) {
    const child = Bun.spawn([command, ...args], {
      cwd,
      stdin: "pipe",
      stdout: "pipe",
      stderr: "pipe",
    });
    if (!child.stdin || !child.stdout) {
      child.kill();
      throw new DexError("ACP agent did not provide stdio.", { code: "ACP_STDIO" });
    }
    drain(child.stderr);
    return new AcpClient(
      child.stdin,
      child.stdout,
      child,
      options.timeoutMs,
      options.autoAllow ?? false,
      options.promptTimeoutMs,
    );
  }

  async initialize() {
    return (await this.request("initialize", {
      protocolVersion: 1,
      clientInfo: { name: "dex", title: "Dex", version: VERSION },
      clientCapabilities: {
        fs: { readTextFile: false, writeTextFile: false },
        terminal: false,
      },
    })) as { protocolVersion?: number };
  }

  async newSession(cwd: string) {
    const result = (await this.request("session/new", { cwd, mcpServers: [] })) as {
      sessionId: string;
    };
    this.sessionId = result.sessionId;
    return result;
  }

  async prompt(text: string, sessionId = this.sessionId) {
    if (!sessionId) throw new DexError("ACP session is not open.", { code: "ACP_NO_SESSION" });
    return (await this.request(
      "session/prompt",
      {
        sessionId,
        prompt: [{ type: "text", text }],
      },
      this.promptTimeoutMs,
    )) as { stopReason?: string };
  }

  async close() {
    this.closed = true;
    this.failAll(new Error("ACP client closed"));
    try {
      this.child.kill();
    } catch {
      // already gone
    }
  }

  private async request(method: string, params: unknown, timeoutMs = this.timeoutMs) {
    const id = this.nextId++;
    const message: JsonRpcMessage = { jsonrpc: "2.0", id, method, params };
    await this.send(message);
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`ACP ${method} timed out`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
    });
  }

  private async send(message: JsonRpcMessage) {
    await this.stdin.write(`${JSON.stringify(message)}\n`);
  }

  private async readLoop() {
    const reader = this.stdout.getReader();
    const decoder = new TextDecoder();
    try {
      while (!this.closed) {
        const { value, done } = await reader.read();
        if (done) break;
        this.buffer += decoder.decode(value, { stream: true });
        const lines = this.buffer.split(/\r?\n/);
        this.buffer = lines.pop() ?? "";
        for (const line of lines) await this.handleLine(line);
      }
    } catch {
      // stream closed
    }
  }

  private async handleLine(line: string) {
    const trimmed = line.trim();
    if (!trimmed) return;
    let message: JsonRpcMessage;
    try {
      message = JSON.parse(trimmed) as JsonRpcMessage;
    } catch {
      return;
    }
    if (message.id != null && this.pending.has(Number(message.id))) {
      const pending = this.pending.get(Number(message.id));
      this.pending.delete(Number(message.id));
      if (message.error) pending?.reject(new Error(message.error.message));
      else pending?.resolve(message.result);
      return;
    }
    if (message.method && message.id != null) {
      await this.handleIncoming(message);
      return;
    }
    if (message.method) this.updates.push({ method: message.method, params: message.params });
  }

  private async handleIncoming(message: JsonRpcMessage) {
    if (message.method === "session/request_permission") {
      this.permissions.push(message.params);
      const optionId = this.autoAllow ? permissionOptionId(message.params) : undefined;
      await this.send({
        jsonrpc: "2.0",
        id: message.id,
        result: {
          outcome: optionId ? { outcome: "selected", optionId } : { outcome: "cancelled" },
        },
      });
      return;
    }
    await this.send({
      jsonrpc: "2.0",
      id: message.id,
      error: { code: -32601, message: `Unsupported method ${message.method}` },
    });
  }

  private failAll(error: Error) {
    for (const pending of this.pending.values()) pending.reject(error);
    this.pending.clear();
  }
}

export function permissionOptionId(params: unknown) {
  if (!params || typeof params !== "object") return undefined;
  const options = (params as { options?: Array<{ optionId?: string; kind?: string }> }).options;
  const allow = options?.find(
    (option) => option.kind === "allow_once" || option.kind === "allow_always",
  );
  return allow?.optionId;
}

function drain(stream?: ReadableStream<Uint8Array> | null) {
  if (!stream) return;
  const reader = stream.getReader();
  void (async () => {
    try {
      while (true) {
        const { done } = await reader.read();
        if (done) break;
      }
    } catch {
      // closed
    }
  })();
}

export function acpActivityLines(updates: AcpUpdate[], limit = 12) {
  const lines: string[] = [];
  for (const update of updates) {
    const line = acpActivityLine(update);
    if (line) lines.push(line);
  }
  return lines.slice(-limit);
}

export function lastAcpActivity(updates: AcpUpdate[]) {
  return acpActivityLines(updates, 1)[0];
}

function acpActivityLine(update: AcpUpdate) {
  const body = (update.params as { update?: AcpSessionUpdate } | undefined)?.update;
  if (!body) return undefined;
  const kind = body.sessionUpdate;
  const text = body.content?.text?.trim().split("\n")[0]?.slice(0, 120);
  if ((kind === "agent_message_chunk" || !kind) && text) return text;
  if (kind === "agent_thought_chunk" && text) return `thought  ${text}`;
  if (kind === "tool_call") {
    return `tool  ${body.title ?? body.kind ?? "call"}${body.status ? `  ${body.status}` : ""}`;
  }
  if (kind === "tool_call_update") {
    return `tool  ${body.title ?? body.toolCallId ?? "call"}  ${body.status ?? "updated"}`;
  }
  if (kind === "plan") {
    const current =
      body.entries?.find((entry) => entry.status === "in_progress") ?? body.entries?.[0];
    return current?.content ? `plan  ${current.content}` : "plan";
  }
  if (text) return text;
  return kind?.replaceAll("_", " ");
}

type AcpSessionUpdate = {
  sessionUpdate?: string;
  content?: { type?: string; text?: string };
  title?: string;
  kind?: string;
  status?: string;
  toolCallId?: string;
  entries?: Array<{ content?: string; status?: string }>;
};

export function unlinkSocket(path: string) {
  try {
    unlinkSync(path);
  } catch {
    // missing or already removed
  }
}

export async function waitForPath(path: string, timeoutMs = 8_000) {
  const started = Date.now();
  let last: unknown;
  while (Date.now() - started < timeoutMs) {
    try {
      await callAcpHost(path, "status", {}, 250);
      return;
    } catch (error) {
      last = error;
      await Bun.sleep(40);
    }
  }
  throw new DexError("ACP host did not become ready.", {
    code: "ACP_HOST",
    hint: last instanceof Error ? last.message : "Check .dex/acp-host.log in the worktree.",
  });
}

export async function callAcpHost(
  socketPath: string,
  method: string,
  params: unknown = {},
  timeoutMs = method === "prompt" ? ACP_PROMPT_TIMEOUT_MS : 12_000,
) {
  const id = crypto.randomUUID();
  return await new Promise<unknown>((resolve, reject) => {
    let buffer = "";
    let settled = false;
    let connection: { end(): void } | undefined;
    const finish = (error?: Error, value?: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        connection?.end();
      } catch {
        // already closed
      }
      if (error) reject(error);
      else resolve(value);
    };
    const timer = setTimeout(() => finish(new Error(`ACP host ${method} timed out`)), timeoutMs);
    void Bun.connect({
      unix: socketPath,
      socket: {
        open(socket) {
          connection = socket;
          socket.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
        },
        data(_socket, data) {
          buffer += new TextDecoder().decode(data);
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() ?? "";
          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed) continue;
            let message: JsonRpcMessage;
            try {
              message = JSON.parse(trimmed) as JsonRpcMessage;
            } catch {
              continue;
            }
            if (message.id !== id) continue;
            if (message.error) finish(new Error(message.error.message));
            else finish(undefined, message.result);
          }
        },
        error(_socket, error) {
          finish(error);
        },
        close() {
          if (!settled) finish(new Error("ACP host closed"));
        },
      },
    }).catch((error) => finish(error instanceof Error ? error : new Error(String(error))));
  });
}

export const acpHostPath = `${import.meta.dir}/acp-host.ts`;
