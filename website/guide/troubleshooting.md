# Troubleshooting

Errors always print three lines on purpose:

```text
What failed: …
Why: CODE
What you can do: …
```

Codes are listed in [Errors](/reference/errors).

## Quick fixes

| Symptom | What to try |
| --- | --- |
| `CONFIG_MISSING` | Run `dex init` in the git root. |
| `PERMISSION_ASK` | Re-run with `--yes`, or confirm in the TUI. |
| `PERMISSION_HUMAN` | Take the explicit command (`dex approve`, `dex merge`). `--yes` will not help. |
| `MERGE_NOT_READY` / still `HUMAN_REVIEW` | `dex approve <task>` at the **current** head SHA. |
| `APPROVAL_UNBOUND` | Open or refresh the PR so Dex can see `headSha`, then approve again. |
| Doctor warns about Claude / Jira / `gh` / tmux | Expected for demo or partial setups. tmux is only for TUI + terminal attach. |
| `dex auth jira` fails with ACLI flag errors | Web OAuth is `acli jira auth login --web` only (no `--site`). Token login needs `--email` and `--token`. |
| Native agent exits immediately from the TUI | Install `tmux`, or use `--runtime acp`, or run `dex start --terminal` from a shell. |
| `SEND_UNSUPPORTED` | Follow-ups are ACP-only. Start with `--runtime acp`. |
| `TERMINAL_UNAVAILABLE` | No TTY and no tmux. Install tmux, use ACP, or run from a real terminal. |
| `SESSION_NO_TTY` | Terminal session has no tmux target. Install tmux and restart the agent, or open the worktree and run the harness manually. |
| `AGENT_MISSING` | Put `claude` / `codex` / `pi` / `cursor-agent` on `PATH`, or use `--runtime stub`. |
| `WORKTREE_COLLISION` | That branch is already checked out elsewhere. Attach to the existing task. |
| `SESSION_AMBIGUOUS` | Pass a task id: `dex attach MCP-482`. |
| Want a clean slate | `export DEX_HOME=/tmp/dex-fresh` and `dex init --demo --yes`. |

## Demo vs live mix-ups

If `dex tasks` looks empty on a real repo, you probably still have `work.provider: demo` in `.dex/project.yaml`, Jira JQL matches nothing, or `acli jira auth status` is not logged in (`dex auth jira`).

If PRs never appear, check `github.provider` is `gh`, `gh auth status` is clean, and you ran `dex sync`.

## TUI

| Symptom | What to try |
| --- | --- |
| Text dashboard instead of OpenTUI | You have no TTY, or `DEX_NO_TUI=1`. |
| Theme did not change | Edit `~/.config/dex/config.yaml` `appearance.theme` and **restart** `dex`. |
| ACP overlay never appears | TUI passes `autoAllow: false`. Confirm the session is `runtime: acp` and not `DEX_ACP_STUB=1`. |
| `o` does nothing | Needs `xdg-open` and a PR URL, Jira URL, or worktree path. |

## ACP host

Keep-alive files live in the **worktree**:

```text
<worktree>/.dex/acp.sock
<worktree>/.dex/acp.json
<worktree>/.dex/acp-host.log
```

The socket is opened only after `initialize` and `session/new`. A leftover `acp.sock` file is not treated as ready — Dex waits for a `status` RPC.

`DEX_DEBUG=1` writes verbose logs under the logs directory (`dex config`).

## Isolation

Never debug against your real home if you can avoid it:

```bash
export DEX_HOME=/tmp/dex-debug
export DEX_NO_TUI=1
export DEX_YES=1
dex init --demo --yes
dex doctor
```
