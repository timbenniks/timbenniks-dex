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
| Jira API token | Queue + transitions (`dex auth jira`) |
| `tmux` | Native Claude/Codex/Pi sessions that survive the TUI |
| A harness on `PATH` | `claude`, `codex`, `pi`, or `cursor-agent` |

```bash
gh auth login
# then: dex auth jira --site https://your-site.atlassian.net --email you@example.com --token "$JIRA_TOKEN"
```

`dex doctor` **warns** when Claude, Jira, or `gh` are missing. That is expected for the demo. It fails only on hard problems such as a missing Bun or git.

## Optional / ACP

| Tool | Why |
| --- | --- |
| ACP-capable agent CLI | Follow-ups (`dex send`), TUI tool-permission overlay, live `session/update` activity |
| `xdg-open` (Linux) | TUI `o` opens the worktree, PR, or Jira URL |

ACP is not required to use Dex. Terminal + tmux is the default live runtime. See [Agents](/product/agents).

## Operating systems

Dex is developed on Linux and macOS.

- **macOS** stores Jira tokens in Keychain.
- **Linux / Windows** stores them in `~/.config/dex/secrets.json` (mode `600`).
- The TUI `o` key currently shells out to `xdg-open`.

## What you do *not* need

- A Dex cloud account
- Cursor API access (MVP does not call it)
- Docker
- A separate database (SQLite lives under `~/.config/dex/dex.db`)

::: tip Demo first
If this is your first run, skip the live column. [Install](/guide/installation) and [walk the demo](/guide/getting-started) with `--runtime stub`.
:::
