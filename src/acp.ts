import { DexError } from "./errors";
import { VERSION } from "./version";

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
    private readonly timeoutMs = 8_000,
  ) {
    this.pid = child.pid;
    void this.readLoop();
    void this.child.exited.then(() => {
      if (!this.closed) this.failAll(new Error("ACP agent exited"));
    });
  }

  static spawn(command: string, args: string[], cwd: string, timeoutMs?: number) {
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
    return new AcpClient(child.stdin, child.stdout, child, timeoutMs);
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
    return (await this.request("session/prompt", {
      sessionId,
      prompt: [{ type: "text", text }],
    })) as { stopReason?: string };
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

  private async request(method: string, params: unknown) {
    const id = this.nextId++;
    const message: JsonRpcMessage = { jsonrpc: "2.0", id, method, params };
    await this.send(message);
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`ACP ${method} timed out`));
      }, this.timeoutMs);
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
      const optionId = permissionOptionId(message.params);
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

function permissionOptionId(params: unknown) {
  if (!params || typeof params !== "object") return undefined;
  const options = (params as { options?: Array<{ optionId?: string; kind?: string }> }).options;
  const allow = options?.find(
    (option) => option.kind === "allow_once" || option.kind === "allow_always" || option.optionId,
  );
  return allow?.optionId;
}
