import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  type AcpPermissionPrompt,
  acpHostPath,
  callAcpHost,
  unlinkSocket,
  waitForPath,
} from "./acp";
import { markdownSection } from "./brief";
import type { LoadedProject } from "./config";
import { type DexDb, id, now } from "./db";
import type { DemoGithubProvider } from "./demo";
import { proposeEnrichment } from "./enrich";
import { DexError } from "./errors";
import { GitCli } from "./git";
import { runCommand, which } from "./process";
import type { GitHostProvider } from "./providers";
import type { AgentRole, AgentRunInput, AgentSession, RuntimeKind } from "./types";

export interface AgentRuntime {
  start(input: AgentRunInput): Promise<AgentSession>;
  send(sessionId: string, message: string): Promise<void>;
  stop(sessionId: string): Promise<void>;
  attach(sessionId: string): Promise<void>;
}

export class AgentRuntimeRegistry {
  constructor(
    private readonly db: DexDb,
    private readonly gitHost: GitHostProvider,
  ) {}

  runtime(kind: RuntimeKind): AgentRuntime {
    if (kind === "stub") return new StubAgentRuntime(this.db, this.gitHost);
    if (kind === "terminal") return new TerminalAgentRuntime(this.db);
    if (kind === "acp") return new AcpAgentRuntime(this.db);
    throw new DexError(`Runtime "${kind}" is not implemented.`, {
      code: "RUNTIME_UNSUPPORTED",
      hint: "v1 supports terminal, ACP, and stub.",
    });
  }
}

export class StubAgentRuntime implements AgentRuntime {
  constructor(
    private readonly db: DexDb,
    private readonly gitHost: GitHostProvider,
  ) {}

  async start(input: AgentRunInput): Promise<AgentSession> {
    const session: AgentSession = {
      id: id(),
      projectId: input.projectId,
      workItemId: input.workItemId,
      runtime: "stub",
      agent: input.agent,
      role: input.role,
      status: "running",
      startedAt: now(),
      metadata: { prompt: input.prompt.slice(0, 500) },
    };
    this.db.insertAgentRun(session);

    await mkdir(join(input.worktreePath, ".dex"), { recursive: true });
    await writeFile(join(input.worktreePath, ".dex", `${input.role}.md`), input.prompt, "utf8");
    if (input.role === "implementation" || input.role === "fix") {
      await writeFile(
        join(input.worktreePath, `dex-${input.workItemId.toLowerCase()}.md`),
        `# ${input.workItemId}\n\nImplemented by Dex stub agent.\n`,
        "utf8",
      );
      const git = new GitCli(input.worktreePath);
      await git.commitAll(`dex: ${input.role} ${input.workItemId}`, input.worktreePath);
      await stampPrHead(git, this.gitHost, input.workItemId, input.branch);
    }

    if (input.role === "implementation") {
      const existing = (await this.gitHost.listPullRequests()).find(
        (pr) => pr.headRef === input.branch,
      );
      if (!existing) {
        const pr = await this.gitHost.createPullRequest({
          title: `${input.workItemId} implementation`,
          body: `${input.prompt}\n\nCloses ${input.workItemId}`,
          head: input.branch,
          base: "main",
          workItemId: input.workItemId,
        });
        const git = new GitCli(input.worktreePath);
        await stampPrHead(git, this.gitHost, input.workItemId, input.branch);
        session.metadata = { ...session.metadata, pr: pr.number };
      }
    }

    if (input.role === "fix" && "resolveConversations" in this.gitHost) {
      const demo = this.gitHost as DemoGithubProvider;
      const prs = await demo.listPullRequests();
      const pr = prs.find(
        (item) =>
          item.linkedWorkItemIds.includes(input.workItemId) || item.headRef === input.branch,
      );
      if (pr) {
        demo.resolveConversations(pr.number);
        demo.passChecks(pr.number);
        session.metadata = { ...session.metadata, pr: pr.number };
      }
    }

    if (input.role === "review") {
      this.db.insertFinding(input.projectId, input.workItemId, undefined, {
        id: id(),
        severity: "low",
        title: "Confirm error paths for invalid profiles",
        explanation: "Stub review: verify malformed input is covered before merge.",
        source: "dex-agent",
        status: "open",
        createdAt: now(),
      });
    }

    if (input.role === "ticket") {
      const proposal = proposeEnrichment({
        id: input.workItemId,
        provider: "stub",
        title: markdownSection(input.prompt, "Title") ?? input.workItemId,
        description: markdownSection(input.prompt, "Objective"),
        status: "To Do",
        statusGroup: "ready",
        labels: [],
      });
      await writeFile(
        join(input.worktreePath, ".dex", "ticket-proposal.md"),
        proposal.description,
        "utf8",
      );
      await writeFile(
        join(input.worktreePath, ".dex", "ticket-proposal.json"),
        `${JSON.stringify(proposal, null, 2)}\n`,
        "utf8",
      );
      session.metadata = { ...session.metadata, proposal: true };
    }

    session.status = "completed";
    session.completedAt = now();
    this.db.updateAgentRun(session);
    return session;
  }

  async send(_sessionId: string, _message: string) {
    sendUnsupported("stub");
  }

  async stop(sessionId: string) {
    this.db.sqlite.run("UPDATE agent_runs SET status = 'stopped', completed_at = ? WHERE id = ?", [
      now(),
      sessionId,
    ]);
  }

  async attach(_sessionId: string) {}
}

export class TerminalAgentRuntime implements AgentRuntime {
  constructor(private readonly db: DexDb) {}

  async start(input: AgentRunInput): Promise<AgentSession> {
    const command = input.command || agentCommand(input.agent);
    const resolved = await which(command);
    if (!resolved) {
      throw new DexError(`Agent command "${command}" is not installed.`, {
        code: "AGENT_MISSING",
        hint: `Install ${command} and ensure it is on PATH, or set agents.${input.role}.command in project.yaml.`,
      });
    }

    await mkdir(join(input.worktreePath, ".dex"), { recursive: true });
    await writeFile(join(input.worktreePath, ".dex", "brief.md"), input.prompt, "utf8");

    const tmuxName = `dex:${input.projectId}:${input.workItemId}`.replace(/[^A-Za-z0-9:_-]/g, "-");
    const tmux = await which("tmux");
    let pid: number | undefined;

    if (tmux) {
      await runCommand("tmux", ["has-session", "-t", tmuxName], { reject: false });
      await runCommand("tmux", ["kill-session", "-t", tmuxName], { reject: false });
      await runCommand("tmux", [
        "new-session",
        "-d",
        "-s",
        tmuxName,
        "-c",
        input.worktreePath,
        `${command} -- ${quote(input.prompt.slice(0, 2000))}`,
      ]);
    } else if (process.stdout.isTTY) {
      const child = Bun.spawn([command], {
        cwd: input.worktreePath,
        stdin: "inherit",
        stdout: "inherit",
        stderr: "inherit",
      });
      pid = child.pid;
    } else {
      throw new DexError("No tmux and no TTY available to launch the native agent.", {
        code: "TERMINAL_UNAVAILABLE",
        hint: "Install tmux or run Dex from a real terminal.",
      });
    }

    const session: AgentSession = {
      id: id(),
      projectId: input.projectId,
      workItemId: input.workItemId,
      runtime: "terminal",
      agent: input.agent,
      role: input.role,
      status: "running",
      tmuxSession: tmux ? tmuxName : undefined,
      pid,
      startedAt: now(),
      metadata: { command },
    };
    this.db.insertAgentRun(session);
    return session;
  }

  async send(_sessionId: string, _message: string) {
    sendUnsupported("terminal");
  }

  async stop(sessionId: string) {
    const row = this.db.sqlite
      .query<{ tmux_session: string | null; pid: number | null }, [string]>(
        "SELECT tmux_session, pid FROM agent_runs WHERE id = ?",
      )
      .get(sessionId);
    if (row?.tmux_session) {
      await runCommand("tmux", ["kill-session", "-t", row.tmux_session], { reject: false });
    }
    if (row?.pid) {
      try {
        process.kill(row.pid, "SIGTERM");
      } catch {
        // already gone
      }
    }
    this.db.sqlite.run("UPDATE agent_runs SET status = 'stopped', completed_at = ? WHERE id = ?", [
      now(),
      sessionId,
    ]);
  }

  async attach(sessionId: string) {
    const row = this.db.sqlite
      .query<{ tmux_session: string | null }, [string]>(
        "SELECT tmux_session FROM agent_runs WHERE id = ?",
      )
      .get(sessionId);
    if (!row?.tmux_session) {
      throw new DexError("This session has no tmux target to attach.", {
        code: "SESSION_NO_TTY",
        hint: "Relaunch with tmux available, or open the worktree and run the agent CLI there.",
      });
    }
    await runCommand("tmux", ["attach-session", "-t", row.tmux_session], { reject: false });
  }
}

export function resolveRuntime(
  project: LoadedProject,
  role: AgentRole,
  override?: RuntimeKind,
): RuntimeKind {
  if (override) return override;
  const configured = project.config.agents[role];
  return configured?.runtime ?? project.config.agents.implementation.runtime;
}

export function agentCommand(agent?: string, command?: string) {
  if (command) return command;
  if (!agent || agent === "claude") return "claude";
  if (agent === "codex") return "codex";
  if (agent === "pi") return "pi";
  if (agent === "cursor" || agent === "cursor-agent") return "cursor-agent";
  return agent;
}

export class AcpAgentRuntime implements AgentRuntime {
  constructor(private readonly db: DexDb) {}

  async start(input: AgentRunInput): Promise<AgentSession> {
    await mkdir(join(input.worktreePath, ".dex"), { recursive: true });
    const handshake = {
      jsonrpc: "2.0",
      method: "initialize",
      params: {
        protocolVersion: 1,
        clientInfo: { name: "dex", version: "0.1.0" },
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
      },
    };
    await writeFile(
      join(input.worktreePath, ".dex", "acp.json"),
      `${JSON.stringify({ handshake, prompt: input.prompt.slice(0, 4000) }, null, 2)}\n`,
      "utf8",
    );

    if (process.env.DEX_ACP_STUB === "1" || input.agent === "stub") {
      const session: AgentSession = {
        id: id(),
        projectId: input.projectId,
        workItemId: input.workItemId,
        runtime: "acp",
        agent: input.agent,
        role: input.role,
        status: "completed",
        startedAt: now(),
        completedAt: now(),
        metadata: { transport: "acp-stub" },
      };
      this.db.insertAgentRun(session);
      return session;
    }

    const command = input.command || agentCommand(input.agent);
    const parts = command.split(/\s+/).filter(Boolean);
    const bin = parts[0]!;
    const resolved = await which(bin);
    if (!resolved) {
      throw new DexError(`ACP agent "${command}" is not installed.`, {
        code: "AGENT_MISSING",
        hint: `Install ${bin} or set DEX_ACP_STUB=1 for the file-only handshake.`,
      });
    }

    const socket = join(input.worktreePath, ".dex", "acp.sock");
    const transcript = join(input.worktreePath, ".dex", "acp.json");
    const hostLog = join(input.worktreePath, ".dex", "acp-host.log");
    const autoAllow = Boolean(input.autoAllow ?? input.yes);
    unlinkSocket(socket);
    const host = Bun.spawn(
      [
        process.execPath,
        acpHostPath,
        "--cwd",
        input.worktreePath,
        "--socket",
        socket,
        "--transcript",
        transcript,
        ...(autoAllow ? ["--yes"] : []),
        "--",
        resolved,
        ...parts.slice(1),
      ],
      {
        cwd: input.worktreePath,
        stdin: "ignore",
        stdout: "ignore",
        stderr: Bun.file(hostLog),
      },
    );
    const session: AgentSession = {
      id: id(),
      projectId: input.projectId,
      workItemId: input.workItemId,
      runtime: "acp",
      agent: input.agent,
      role: input.role,
      status: "running",
      pid: host.pid,
      startedAt: now(),
      metadata: { transport: "acp", command, socket, transcript, autoAllow },
    };
    this.db.insertAgentRun(session);
    try {
      await waitForPath(socket);
      const prompted = (await callAcpHost(socket, "prompt", {
        text: input.prompt.slice(0, 8000),
      })) as HostPromptResult;
      session.metadata = {
        ...session.metadata,
        acpSessionId: prompted.sessionId,
        stopReason: prompted.stopReason,
        updates: prompted.updates,
        permissions: prompted.permissions,
        lastActivity: prompted.lastActivity,
        activities: prompted.activities,
      };
      this.db.updateAgentRun(session);
      host.unref();
      return session;
    } catch (error) {
      host.kill();
      session.status = "failed";
      session.completedAt = now();
      session.metadata = { ...session.metadata, error: String(error) };
      this.db.updateAgentRun(session);
      throw error;
    }
  }

  async send(sessionId: string, message: string) {
    const session = this.requireRunning(sessionId);
    const socket = acpSocket(session);
    const prompted = (await callAcpHost(socket, "prompt", { text: message })) as HostPromptResult;
    session.metadata = {
      ...session.metadata,
      acpSessionId: prompted.sessionId,
      stopReason: prompted.stopReason,
      updates: prompted.updates,
      permissions: prompted.permissions,
      lastActivity: prompted.lastActivity,
      activities: prompted.activities,
    };
    this.db.updateAgentRun(session);
  }

  async stop(sessionId: string) {
    const session = this.db.getAgentRun(sessionId);
    if (!session) return;
    const socket =
      typeof session.metadata?.socket === "string" ? session.metadata.socket : undefined;
    if (socket) {
      try {
        await callAcpHost(socket, "shutdown", {}, 2_000);
      } catch {
        // fall through to kill
      }
    }
    await new TerminalAgentRuntime(this.db).stop(sessionId);
  }

  async attach(sessionId: string) {
    const session = this.db.getAgentRun(sessionId);
    const activity = lastAcpActivityFrom(session);
    if (!activity) {
      throw new DexError("ACP sessions have no tmux pane to attach.", {
        code: "SESSION_NO_TTY",
        hint: 'Use `dex send <task> "follow up"` or inspect .dex/acp.json.',
      });
    }
    console.log(activity);
  }

  private requireRunning(sessionId: string) {
    const session = this.db.getAgentRun(sessionId);
    if (session?.status !== "running") {
      throw new DexError("ACP session is not running.", {
        code: "ACP_NO_SESSION",
        hint: "Start the task with `--runtime acp` first.",
      });
    }
    acpSocket(session);
    return session;
  }
}

type HostPromptResult = {
  stopReason?: string;
  sessionId?: string;
  updates?: number;
  permissions?: number;
  lastActivity?: string;
  activities?: string[];
  pendingPermission?: AcpPermissionPrompt;
};

export function sendUnsupported(runtime: RuntimeKind): never {
  throw new DexError(`Follow-up prompts are not supported for ${runtime} sessions.`, {
    code: "SEND_UNSUPPORTED",
    hint: 'Start with `--runtime acp`, then `dex send <task> "follow up"`.',
  });
}

export function acpSocket(session: AgentSession) {
  const socket = session.metadata?.socket;
  if (typeof socket !== "string") {
    throw new DexError("ACP session has no host socket.", { code: "ACP_HOST" });
  }
  return socket;
}

function lastAcpActivityFrom(session?: AgentSession) {
  const value = session?.metadata?.lastActivity;
  return typeof value === "string" ? value : undefined;
}

function quote(value: string) {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

async function stampPrHead(git: GitCli, host: GitHostProvider, workItemId: string, branch: string) {
  const sha = await git.headSha();
  if (!sha) return;
  const prs = await host.listPullRequests();
  const pr = prs.find(
    (item) => item.linkedWorkItemIds.includes(workItemId) || item.headRef === branch,
  );
  if (pr) {
    pr.headSha = sha;
  }
}
