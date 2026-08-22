# Dex

Local-first AI engineering orchestration for the terminal.

Dex is not a coding agent. Agents write the code. Dex runs the rest of the loop: Jira, git worktrees, native harnesses, tests, pull requests, CI, review, and the human gate before merge.

```text
Jira task → readiness → worktree → agent → tests → PR → review → fix → human → merge
```

The TUI is the product. The CLI is the same workflow without a TTY.

## Why Dex exists

Coding agents are good at changing files. They are worse at knowing *which* ticket to take, whether the ticket is even agent-ready, where the worktree lives, whether CI is red, and whether a human has actually approved the PR.

Dex coordinates. It:

- pulls a Jira-shaped queue (live Jira, or a built-in demo)
- scores tickets for agent-readiness and can enrich thin ones
- creates an isolated worktree and branch per task
- launches Claude, Codex, Pi, Cursor Agent, or a stub runtime
- records tests as evidence
- discovers the PR, CI, and review comments
- recommends the next action from that evidence
- refuses to merge until the configured gates, including human approval, are green

State is **derived**, not a field you set. If CI is red, the task is fixing. If gates are green and you have not approved, it is human review.

## Documentation

The full site (prerequisites, install, getting started, TUI, agents, CLI) is VitePress in [`website/`](website/):

```bash
npm run docs:dev          # http://localhost:5173 (auto-installs website deps)
```

GitHub-readable copies: [`docs/guides`](docs/guides). Implementation phase notes: [`docs/phases/README.md`](docs/phases/README.md).

| Guide | Start here if you want to… |
| --- | --- |
| [Getting started](docs/guides/getting-started.md) | Install Dex and walk the demo workflow |
| [How it works](docs/guides/how-it-works.md) | Understand state, evidence, and who mutates what |
| [TUI](docs/guides/tui.md) | Drive Dex from the cockpit |
| [Agents](docs/guides/agents.md) | Choose stub, terminal, or ACP |
| [Configuration](docs/guides/configuration.md) | Project YAML, permissions, credentials |
| [CLI](docs/guides/cli.md) | Command reference |

## Requirements

- [Bun](https://bun.sh) 1.1+
- `git`

For a live project you also want:

- `gh` authenticated (`gh auth login`)
- [Atlassian CLI](https://developer.atlassian.com/cloud/acli/guides/how-to-get-started/) (`acli`) and `dex auth jira`
- a harness binary on `PATH` (`claude`, `codex`, `pi`, or `cursor-agent`)

Optional, depending on workflow:

- **`tmux`** — only if you start **native** agents (`--runtime terminal`) from the **TUI** and want `dex attach` to a background session. Not required for demo, stub, ACP, or `dex start --terminal` from a normal shell. See [Agents](docs/guides/agents.md#terminal).

The **stub** runtime proves the whole loop without any of those.

## Five-minute demo

The demo provider ships MCP Profile Hub fixtures so you can run Dex without Jira or GitHub credentials.

```bash
git clone https://github.com/timbenniks/timbenniks-dex.git
cd timbenniks-dex
bun install
bun link                 # optional: puts `dex` on PATH

dex init --demo --yes --name "MCP Profile Hub"
dex doctor
dex tasks
dex start MCP-482 --runtime stub --yes
dex test MCP-482
dex status MCP-482
dex next
dex
```

`MCP-482` is a ready ticket (profile discovery). `MCP-469` is already in review with a failing E2E and open comments — `dex fix MCP-469 --runtime stub --yes` walks that path.

If there is a TTY, `dex` opens the OpenTUI cockpit. If not (or `DEX_NO_TUI=1`), you get a text dashboard.

## Real project

```bash
cd /path/to/your/repo
dex init                 # interactive, or pass --name / --jira-site / --github
dex auth jira             # browser OAuth via acli (site chosen in the browser)
dex doctor
dex tasks
dex start                # picks a ready task, or pass MCP-123
# TUI + native Claude: install tmux, then dex attach MCP-123 in another terminal window
# TUI without tmux: dex start MCP-123 --runtime acp
# Shell only: dex start MCP-123 --terminal   # runs Claude in the current terminal
```

Project config lives next to the repo:

```text
.dex/
  project.yaml
  workflow.yaml
  agents/
    implementation.md
    review.md
    fix.md
    ticket.md
```

Global state (override with `DEX_HOME`):

```text
~/.config/dex/config.yaml
~/.config/dex/dex.db
~/.dex/worktrees/<project>/<task>/
```

Tokens are never stored in project YAML. See [configuration](docs/guides/configuration.md).

## TUI at a glance

| Key | Action |
| --- | --- |
| `Tab` | Next screen (home, work, PRs, agents, tests, history, projects, settings) |
| `j` / `k` | Move |
| `Enter` / `i` | Inspect detail |
| `d` | Diff (syntax-highlighted when the grammar is bundled) |
| `n` / `p` | Jump findings |
| `s` start · `e` enrich · `f` fix · `r` review · `t` test · `y` approve · `m` merge | |
| `a` attach · `x` stop · `o` open | Agent / worktree / PR |
| `/` | Command palette (`send` for ACP follow-ups) |
| `?` | Cheat sheet |
| `q` | Quit |

ACP tool prompts appear as an overlay (`y` allow, `n` deny). Full map: [TUI guide](docs/guides/tui.md).

## Commands

| Command | Purpose |
| --- | --- |
| `dex` | TUI cockpit, or a text dashboard without a TTY |
| `dex init` | Write `.dex/` project config |
| `dex doctor` | Tooling and integration checks |
| `dex tasks` | Jira / demo work queue |
| `dex prepare [task]` | Agent-readiness score |
| `dex prepare [task] --enrich --apply` | Ticket agent proposes; Dex updates Jira/demo |
| `dex start [task]` | Worktree + branch + agent |
| `dex status [task]` | Derived lifecycle state |
| `dex next` | Highest-value next action |
| `dex test [task]` | Configured local validation |
| `dex prs` / `dex pr [n]` | GitHub PR state |
| `dex diff [target]` | Numbered unified diff |
| `dex review [target]` | Review agent + acceptance checks |
| `dex fix [target]` | Fix CI / comments / tests |
| `dex approve [task]` | Record human approval (bound to the PR head SHA) |
| `dex merge [task]` | Merge a ready PR and close Jira |
| `dex sessions` / `attach` / `send` / `permit` / `stop` | Agent sessions |
| `dex sync` | Refresh Jira + GitHub |
| `dex history` | Timeline |
| `dex auth jira` | Log in to Jira through `acli` (browser OAuth, or `--email` / `--token` for headless) |

Omit a target and Dex infers from the current worktree / branch, or opens a selector.

`--yes` (or `DEX_YES=1`) confirms `ask`-level workflow permissions and auto-allows ACP tool requests. GitHub Actions sets `CI=true`, which Dex treats the same way.

## Development

```bash
bun test
bun run typecheck
bun run lint
npm run docs:dev          # VitePress at http://localhost:5173 (installs website deps automatically)
```

Use `DEX_HOME` to isolate Dex's database from your real `~/.config/dex`.
