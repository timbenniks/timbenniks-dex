# Dex

Local-first AI engineering orchestration for the terminal.

Dex is not a coding agent. Dex coordinates the work around coding agents: Jira, git worktrees, native harnesses, tests, pull requests, CI, review, and human approval.

```text
Jira task → readiness → worktree → agent → tests → PR → review → fix → human → merge
```

## Requirements

- [Bun](https://bun.sh) 1.1+
- `git`
- `gh` (for real GitHub)
- `tmux` (for native Claude sessions)
- A Jira API token (for real Jira)

Claude Code (`claude`) is optional until you start real implementation runs. The built-in **stub** runtime proves the workflow without a harness.

## Quick start (demo)

The demo provider ships the spec's MCP Profile Hub fixtures so you can walk the vertical slice without Jira or GitHub credentials.

```bash
git clone <this-repo>
cd timbenniks-dex
bun install
bun link        # optional: puts `dex` on your PATH

# in any git repository (or this one)
dex init --demo
dex              # TUI, or a text dashboard if there is no TTY
dex tasks
dex start MCP-482 --runtime stub
dex test MCP-482
dex status MCP-482
dex prs
dex fix MCP-469 --runtime stub
dex next
dex doctor
```

## Real project

```bash
dex init
dex auth jira --site https://your-site.atlassian.net --email you@example.com --token "$JIRA_TOKEN"
dex tasks
dex start MCP-482 --terminal    # launches Claude in tmux
dex attach MCP-482
```

Project config lives in `.dex/`:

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

Global state:

```text
~/.config/dex/config.yaml
~/.config/dex/dex.db
~/.dex/worktrees/<project>/<task>/
```

Override the home directory with `DEX_HOME` (used by tests and CI).

## Commands

| Command | Purpose |
| --- | --- |
| `dex` | TUI cockpit (text dashboard if no TTY). Enter detail · `d` diff · `a` attach · `x` stop · `o` open PR/ticket/worktree · `/` palette (`send` for ACP follow-ups) · `n`/`p` findings |
| `dex init` | Write project config |
| `dex doctor` | Tooling and integration checks |
| `dex tasks` | Jira / demo work queue |
| `dex prepare [task]` | Agent-readiness scoring |
| `dex prepare [task] --enrich --apply` | Ticket agent proposes; Dex updates Jira/demo |
| `dex start [task]` | Worktree + branch + agent |
| `dex status [task]` | Derived lifecycle state |
| `dex next` | Highest-value next action |
| `dex test [task]` | Configured local validation |
| `dex prs` / `dex pr [n]` | GitHub PR state |
| `dex diff [target]` | PR diff with line numbers |
| `dex review [target]` | Review agent + acceptance checks |
| `dex fix [target]` | Fix CI / comments / tests |
| `dex approve [task]` | Record human approval |
| `dex merge [task]` | Merge a ready PR and close Jira |
| `dex sessions` / `attach` / `send` / `permit` / `stop` | Native and ACP agent sessions |
| `dex sync` | Refresh Jira + GitHub |
| `dex history` | Timeline |
| `dex auth jira` | Store a Jira token (Keychain on macOS) |

Menus first: omitting a target opens a selector or infers context from the current worktree / branch.

## What you still need for production use

Demo mode is complete. A live project needs:

1. **Jira** site, account email, and API token (`dex auth jira`)
2. **GitHub** via `gh auth login`
3. **Claude Code** (or another harness) on `PATH` for `--terminal`
4. **tmux** so native sessions survive the TUI
5. Optional **Codex** / **Pi** / **cursor-agent** on PATH (`agents.*.agent` in project.yaml)
6. A real repo with `.dex/project.yaml` pointing at that Jira JQL and GitHub repo

Tokens are never stored in project YAML.

## Development

```bash
bun test
bun run typecheck
bun run lint
```

Architecture notes and phase status: [`docs/phases/README.md`](docs/phases/README.md).
