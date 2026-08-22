# TUI

`dex` with a TTY launches the OpenTUI cockpit. Without a TTY, or with `DEX_NO_TUI=1`, Dex prints a text dashboard instead.

The TUI is the product. Use it as the daily driver; fall back to the CLI in scripts and CI.

## Screens

`Tab` cycles:

| Screen | Shows |
| --- | --- |
| **Home** | Attention list (fixing, failed, blocked, human review) + suggested next |
| **Work** | Full Jira-shaped queue |
| **Pull requests** | Open PRs, change stack, CI, comments |
| **Agents** | Sessions, live ACP activity, parked tool permissions |
| **Tests** | Recent local validation |
| **History** | Timeline events |
| **Projects** | Registered Dex projects |
| **Settings** | Theme, motion, default agent/runtime |

`j` / `k` (or arrows) move the selection. `Enter`, `i`, or `Space` opens **inspect** detail. `Esc` / `i` closes inspect.

## Keys

| Key | Action |
| --- | --- |
| `Tab` | Next screen |
| `j` / `k` | Move selection |
| `Enter` / `i` / `Space` | Toggle inspect |
| `d` | Open the PR diff |
| `n` / `p` | Next / previous finding (jumps in the diff when it is open) |
| `s` | Start the selected task |
| `e` | Enrich (Dex applies the ticket-agent proposal) |
| `f` | Fix |
| `r` | Review |
| `t` | Test |
| `y` | Approve (human, SHA-bound) |
| `m` | Merge |
| `a` | Attach (tmux pane in your current terminal, or last ACP activity line) |
| `x` | Stop the running agent |
| `o` | Open the most relevant target (see below) |
| `/` or `Ctrl+K` | Command palette |
| `?` | Footer cheat sheet |
| `q` / `Ctrl+C` | Quit |

TUI start/fix confirm workflow `--yes` actions (Jira ask-level) but **do not** auto-allow ACP tools. Those go through the permission overlay.

## Command palette

`/` filters by id or label. Enter runs:

- start, enrich, fix, review, test, approve, merge
- diff, attach, **send**, stop, **open**
- sync, quit

**Send** opens a follow-up overlay: type a prompt, Enter dispatches `dex send` to the selected task's running ACP session. Esc cancels. Follow-ups are ACP-only; terminal/stub sessions error with `SEND_UNSUPPORTED`.

## Diff

`d` mounts an OpenTUI `DiffRenderable` with line numbers. Bundled tree-sitter grammars highlight JS/TS/TSX/MD/Zig. Other files stay numbered but unhighlighted.

`j`/`k` move between files when there are several, or scroll the current file. `n`/`p` highlight the current review finding. `d` / `Esc` back to inspect.

## Open (`o`)

Dex picks the most useful target for the current screen:

| Screen | Opens |
| --- | --- |
| **Agents** | The task worktree (`xdg-open` on the path) |
| **Pull requests** / others | PR URL, else Jira URL, else worktree |

Palette **open** uses the same rule.

## ACP overlays

When a keep-alive ACP session raises `session/request_permission` and you did not pass `--yes`:

1. The host parks the request.
2. The TUI polls `.dex/acp.sock` about four times a second.
3. A **Permission** overlay lists allow/deny options.

| Key | Action |
| --- | --- |
| `y` | Allow (first `allow_once` / `allow_always` option) |
| `n` / `Esc` | Deny (cancel) |
| `j` / `k` | Move the highlight |
| `Enter` | Confirm the highlighted option |

From another terminal: `dex permit MCP-482 --allow` or `--deny`.

The agent screen also lists **Permission needed** and live activity (`session/update` lines) without a full Jira refresh.

## Themes

Settings screen reads `~/.config/dex/config.yaml`:

```yaml
appearance:
  theme: dark          # auto | dark | light | midnight | high-contrast
  reduced_motion: false
```

Restart `dex` after changing theme.

## No TTY

```bash
DEX_NO_TUI=1 dex
```

Prints the text dashboard (attention, recommendation, recent events). All other commands work the same.

## Next

- [Agents](agents.md) — stub, terminal, ACP, and the permission overlay
- [CLI](cli.md) — same actions from scripts
- [Configuration](configuration.md) — themes and `DEX_NO_TUI`
