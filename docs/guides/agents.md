# Agents

Dex launches agents. It does not impersonate them. Three runtimes ship in v1.

## Runtimes

| Runtime | What it is | When to use |
| --- | --- | --- |
| **stub** | Dex writes files, commits, opens a demo PR | Tests, CI, `dex init --demo` |
| **terminal** | Spawns `claude` / `codex` / `pi` / `cursor-agent` in **tmux** (or a TTY) | Native CLIs you already use |
| **acp** | JSON-RPC ACP client (`initialize`, `session/new`, `session/prompt`) plus a keep-alive host | Follow-ups, TUI tool permissions, activity |

Set the default per role in `.dex/project.yaml`:

```yaml
agents:
  implementation:
    runtime: terminal   # acp | terminal | stub
    agent: claude       # claude | codex | pi | cursor | cursor-agent | stub
    command: claude     # optional override of the binary + args
    instructions: .dex/agents/implementation.md
```

Override for one shot:

```bash
dex start MCP-482 --runtime stub
dex start MCP-482 --terminal          # force native terminal
dex start MCP-482 --runtime acp
```

Agent mapping when `command` is omitted:

| `agent` | Binary |
| --- | --- |
| `claude` (default) | `claude` |
| `codex` | `codex` |
| `pi` | `pi` |
| `cursor` / `cursor-agent` | `cursor-agent` |
| anything else | used as the binary name |

## Stub

No harness. Dex writes `.dex/<role>.md`, a small `dex-<task>.md` for implementation/fix, commits, and (for implementation) creates a PR if none exists. Fix resolves demo review threads and passes demo checks. Ticket role writes `.dex/ticket-proposal.{md,json}`. Review inserts a sample finding.

Use it to learn the loop. Do not ship product code with it.

## Terminal

Requires the harness binary on `PATH`. **tmux** is required when Dex starts the agent from the **TUI** (no TTY to hand to Claude). Any terminal emulator works (Ghostty, iTerm, WezTerm, etc.) — tmux is a background session manager, not a terminal app. Dex does **not** open new windows for you.

When tmux is available, Dex:

1. writes `.dex/brief.md` in the worktree
2. creates/replaces a tmux session named `dex:<project>:<task>`
3. launches `<command> -- <prompt>` inside that session

You stay in the Dex cockpit. Open another terminal tab or window and run `dex attach MCP-482` to see Claude. `dex stop MCP-482` kills the session.

**Without tmux:**

| How you start | What happens |
| --- | --- |
| TUI + `--runtime terminal` | Fails with `TERMINAL_UNAVAILABLE` — install tmux or use ACP |
| Shell + `dex start MCP-482 --terminal` | Claude runs in the **current** terminal (foreground) |
| TUI + `--runtime acp` | No tmux; see [ACP](#acp) |

`dex send` is **not** supported on terminal runtime (`SEND_UNSUPPORTED`). Native CLIs already have their own input. Follow-ups belong on ACP.

## ACP

Dex is an ACP **client**. The keep-alive **host** (`src/acp-host.ts`) owns the agent stdio and listens on:

```text
<worktree>/.dex/acp.sock
<worktree>/.dex/acp.json      # transcript
<worktree>/.dex/acp-host.log
```

Handshake uses `protocolVersion: 1`. The host only opens the socket **after** `initialize` and `session/new`, so a leftover `acp.sock` file cannot look ready. Dex waits until a `status` RPC succeeds.

Then:

```bash
dex start MCP-482 --runtime acp
dex send MCP-482 "Also cover the empty-state."
dex permit MCP-482 --allow          # if a tool prompt is parked
dex stop MCP-482
```

From the TUI: start the task, answer the permission overlay, palette **send** for follow-ups, `x` to stop.

`--yes` / `DEX_YES=1` / `CI=true` spawn the host with auto-allow. The TUI deliberately passes `autoAllow: false` so you still see tool prompts.

Without auto-allow, `session/request_permission` is parked until:

- the TUI overlay (`y` / `n` / `Enter`)
- `dex permit <task> --allow|--deny`

`status` and `permission` RPCs are **not** queued behind `prompt`, so the overlay can answer while a turn is in flight. Prompts themselves are serialized so parallel `dex send` cannot interleave on one agent.

Attach on ACP prints the last activity line (there is no tmux pane).

### ACP stub (no binary)

```bash
DEX_ACP_STUB=1 dex start MCP-482 --runtime acp
# or agents.implementation.agent: stub
```

Records a completed handshake file only. No keep-alive socket.

## Roles

| Role | Command | Job |
| --- | --- | --- |
| implementation | `dex start` | Build the ticket in the worktree |
| review | `dex review` | Findings + acceptance vs PR/impl evidence |
| fix | `dex fix` | CI, comments, failing tests |
| ticket | `dex prepare --enrich` | Propose a better ticket; Dex applies with `--apply` |
| test | optional `agents.test` | Extra test agent if you configure one |

Instructions for each role live in `.dex/agents/<role>.md` and are baked into the brief Dex sends.

## Sessions

```bash
dex sessions
dex attach MCP-482
dex stop MCP-482
```

Only one running session per task. Start again after stop, or attach to the one that is live.

## Next

- [TUI](tui.md) — permission overlay and send
- [Configuration](configuration.md) — per-role runtime in `project.yaml`
- [CLI](cli.md) — `start` / `send` / `permit` / `stop`
