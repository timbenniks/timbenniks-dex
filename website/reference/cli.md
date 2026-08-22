# CLI reference

Dex is a [citty](https://github.com/unjs/citty) CLI. Run `dex --help` or `dex <command> --help` for flags.

```bash
dex                 # OpenTUI cockpit (TTY) or text dashboard
DEX_NO_TUI=1 dex    # always the text dashboard
```

Most mutating commands accept `--yes` (confirm `ask`-level workflow permissions) and `--json`. `--yes` is also implied by `DEX_YES=1` or `CI=true`. That does **not** bypass `human` or `disabled` permissions.

Positional targets are usually a **task id** (`MCP-482`). `dex pr`, `dex diff`, `dex review`, and `dex fix` also accept a **PR number**. Omit the target and Dex infers from the current branch / worktree, or picks a ready task.

## Setup

| Command | What it does |
| --- | --- |
| `dex init` | Interactive live project: detect git/GitHub/`package.json` tests, write `.dex/` with terminal agents. |
| `dex init --demo --yes --name "MCP Profile Hub"` | Demo Jira/GitHub fixtures, stub agents. |
| `dex init --jira-site <url> --jql "…" --github owner/repo` | Non-interactive live flags. |
| `dex doctor` | Bun, git, `gh` auth, Jira, Claude/Codex/tmux, project config. Warnings only; prints and exits (no TUI). |
| `dex auth jira` | Browser OAuth via `acli jira auth login --web` (site chosen in the browser). |
| `dex auth jira --email <email> --token <token>` | Headless ACLI token login with `--site` (`DEX_JIRA_TOKEN` also works). |
| `dex config` | Resolved paths: config, db, logs, worktrees. |
| `dex projects` | Registered project roots. |
| `dex project [id]` | Current project (providers, root). |

## Queue and next action

| Command | What it does |
| --- | --- |
| `dex tasks` | Jira-shaped queue with **derived** state. |
| `dex prepare [task]` | Agent-readiness score and missing fields. |
| `dex prepare [task] --enrich` | Ticket agent writes a proposal (does not mutate Jira). |
| `dex prepare [task] --enrich --apply --yes` | Dex applies the proposal after a completed ticket-agent run. |
| `dex next` | Highest-value action across the project. |
| `dex status [task]` | One task (omit for the home-style summary). |
| `dex sync` | Refresh Jira + GitHub into SQLite. |
| `dex history [task]` | Timeline events. |

`--enrich --apply` refuses unless the ticket agent `status === completed`. Dex mutates Jira/demo; the agent only proposes.

## The loop

| Command | What it does |
| --- | --- |
| `dex start [task]` | Worktree + branch `dex/<TASK>-<slug>` + implementation agent. Jira → In Progress when permitted. |
| `dex start [task] --runtime stub\|terminal\|acp` | Override the project default. |
| `dex start [task] --terminal` | Force native tmux/CLI runtime. |
| `dex test [task]` | Run `.dex/project.yaml` `tests.commands` in the worktree. |
| `dex review [task\|pr]` | Review agent + acceptance checks vs PR/impl evidence. |
| `dex fix [task\|pr]` | Fix agent for CI, comments, or failing tests. |
| `dex approve <task>` | Record human approval bound to `{ prNumber, headSha }`. |
| `dex merge [task]` | Merge when state is `READY_TO_MERGE`; close Jira unless `close_ticket` is disabled. |

`dex start` with no id picks an `AGENT_READY` task. `dex merge` with no id picks a `READY_TO_MERGE` task.

There is no separate `dex pr` *create* command: the stub implementation agent opens a demo PR; live agents (or you) open the GitHub PR, and Dex **discovers** it. `dex prs` / `dex pr` inspect.

## Pull requests

| Command | What it does |
| --- | --- |
| `dex prs` | Open PRs, CI counts, unresolved conversations. |
| `dex pr [n]` | One PR plus change-stack layers. |
| `dex diff [task\|n]` | Numbered unified diff (syntax-highlighted in the TUI). |

## Agents

| Command | What it does |
| --- | --- |
| `dex sessions` | Running and recent sessions. |
| `dex attach [task]` | Attach tmux session (terminal) in the **current** terminal, or print last ACP activity. |
| `dex send <task> "<message>"` | Follow-up on a **live ACP** session (`SEND_UNSUPPORTED` otherwise). |
| `dex permit <task> --allow\|--deny` | Answer a parked ACP `session/request_permission`. |
| `dex stop <task>` | Kill the running agent for that task. |

Only one running session per task. Details: [Agents](/product/agents).

## Typical scripts

Demo happy path (stub, no credentials):

```bash
dex init --demo --yes --name "MCP Profile Hub"
dex doctor
dex tasks
dex start MCP-482 --runtime stub --yes
dex test MCP-482
dex status MCP-482
dex review MCP-482 --runtime stub
dex approve MCP-482
dex merge MCP-482
```

Demo review / fix path (`MCP-469` already has a PR, failing E2E, open comments):

```bash
dex init --demo --yes
dex fix MCP-469 --runtime stub --yes
dex test MCP-469
dex review MCP-469 --runtime stub
dex approve MCP-469
dex merge MCP-469
```

CI / scripts:

```bash
export DEX_HOME=/tmp/dex-ci
export DEX_NO_TUI=1
export DEX_YES=1
dex init --demo --yes
dex start MCP-482 --runtime stub --json
```
