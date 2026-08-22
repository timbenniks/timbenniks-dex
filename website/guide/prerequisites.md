# Prerequisites

Dex runs on your machine. Nothing in v1 is a hosted service.

## Required for everything

| Tool | Why |
| --- | --- |
| [Bun](https://bun.sh) 1.1+ | Runtime, package manager, SQLite (`bun:sqlite`), and the `dex` binary |
| [`git`](https://git-scm.com) | Worktrees, branches, and the repo Dex initializes in |

Install Bun:

```bash
curl -fsSL https://bun.sh/install | bash
```

Confirm:

```bash
bun --version   # 1.1 or newer
git --version
```

That is enough for the **demo** and the **stub** runtime. You can walk the full loop without Jira, GitHub, Claude, or tmux.

## Required for a live project

Add these when you leave `--demo` and point Dex at a real repo.

| Tool | Why |
| --- | --- |
| [`gh`](https://cli.github.com) authenticated | Discover PRs, checks, review comments, merge |
| [Atlassian CLI](https://developer.atlassian.com/cloud/acli/guides/how-to-get-started/) (`acli`) | Live Jira queue, edits, comments, transitions |
| A harness on `PATH` | `claude`, `codex`, `pi`, or `cursor-agent` |

Optional for native agents from the TUI:

| Tool | Why |
| --- | --- |
| `tmux` | Keeps terminal-runtime agents alive in the background so you can `dex attach` from another shell. Not required for demo, stub, ACP, or CLI-only `dex start --terminal`. |

```bash
gh auth login
# brew install acli   # or the Linux package — then:
dex auth jira         # browser OAuth (same as acli jira auth login --web)
```

`dex doctor` **warns** when Claude, `acli`, or `gh` are missing. That is expected for the demo. It fails only on hard problems such as a missing Bun or git.

## Optional / ACP

| Tool | Why |
| --- | --- |
| ACP-capable agent CLI | Follow-ups (`dex send`), TUI tool-permission overlay, live `session/update` activity |
| `xdg-open` (Linux) | TUI `o` opens the worktree, PR, or Jira URL |

ACP is not required to use Dex. Use **terminal + tmux** for native CLIs from the TUI, **ACP** for follow-ups without tmux, or **`dex start --terminal` from a shell** with no tmux at all. See [Agents](/product/agents).

## Operating systems

Dex is developed on Linux and macOS.

- Jira tokens live in **Atlassian CLI** (`acli`), not in Dex YAML.
- The TUI `o` key shells out to `xdg-open` on Linux (macOS uses `open`).

## What you do *not* need

- A Dex cloud account
- Cursor API access (MVP does not call it)
- Docker
- A separate database (SQLite lives under `~/.config/dex/dex.db`)

::: tip Demo first
If this is your first run, skip the live column. [Install](/guide/installation) and [walk the demo](/guide/getting-started) with `--runtime stub`.
:::
