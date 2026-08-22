# Getting started

Dex is a local coordinator for AI engineering work. This guide gets you from clone to a finished demo loop, then onto a real Jira/GitHub project.

You need [Bun](https://bun.sh) 1.1+ and `git`. Claude, `gh`, Jira, and `tmux` are optional until you leave the demo.

## Install

```bash
git clone https://github.com/timbenniks/timbenniks-dex.git
cd timbenniks-dex
bun install
bun link                 # optional: puts `dex` on PATH
```

Without `bun link`, run `bun src/cli.ts` from the repo (same flags). With `npm run dex`, insert `--` before subcommands: `npm run dex -- init --demo --yes --name "…"`. The rest of this guide assumes `dex` is on your PATH.

```bash
dex doctor
```

Doctor **warns** when Claude, Jira, `gh`, or tmux are missing. That is expected for the demo. Failures are things like a missing Bun or git. Subcommands such as `dex doctor` print and **exit** — they do not launch the TUI.

## Walk the demo

Pick any git repository — this one is fine. Dex writes `.dex/` next to the repo and keeps machine-local state under `~/.config/dex` (SQLite) and `~/.dex/worktrees` (isolated checkouts). Override all of that with `DEX_HOME`.

```bash
dex init --demo --yes --name "MCP Profile Hub"
```

`--demo` uses in-process Jira/GitHub fixtures (MCP Profile Hub). `--yes` skips the interactive setup prompts.

You should now have:

```text
.dex/project.yaml
.dex/workflow.yaml
.dex/agents/implementation.md
.dex/agents/review.md
.dex/agents/fix.md
.dex/agents/ticket.md
```

### 1. See the queue

```bash
dex tasks
```

Five tickets ship with the demo. Two matter for the walkthrough:

| Ticket | Why it is there |
| --- | --- |
| **MCP-482** Profile discovery | Ready work. Structured description, no PR yet. |
| **MCP-469** Profile metadata endpoint | Already in review: failing E2E, open comments. |

The others (OAuth errors, session keepalive, audit redaction) fill out a realistic board so `dex next` has something to rank.

### 2. Start ready work

```bash
dex start MCP-482 --runtime stub --yes
```

Dex will:

1. create a worktree at `~/.dex/worktrees/<project-id>/MCP-482`
2. create branch `dex/MCP-482-profile-discovery`
3. run the **stub** implementation agent (writes a small markdown file, commits, opens a demo PR)
4. record the session in SQLite

`--runtime stub` does not need Claude. `--yes` confirms workflow `ask` permissions such as the Jira transition to In Progress.

### 3. Validate and inspect

```bash
dex test MCP-482
dex status MCP-482
dex prs
dex next
```

`status` prints the **derived** state — not a field you set. `next` is the highest-value action across the project.

### 4. Fix a messy PR

```bash
dex fix MCP-469 --runtime stub --yes
dex test MCP-469
dex review MCP-469 --runtime stub
dex status MCP-469
```

The stub fix agent resolves demo review conversations and marks checks passed. After local tests and Dex review, the task should land in **human review**.

```bash
dex approve MCP-469
dex merge MCP-469
```

`dex approve` binds your OK to the current PR head SHA. A new push makes that stale; approve again.

Merge is a **human** permission by default. `--yes` is not a substitute for `dex approve`. Once the task is `READY_TO_MERGE`, `dex merge` merges the PR and (by default) moves the ticket to Done.

### 5. Open the TUI

```bash
dex
```

Tab through **Home → Work → Pull requests → Agents**. `j`/`k` move, `Enter` inspects, `d` opens the diff, `/` is the command palette, `q` quits.

Full map: [TUI](tui.md).

## First live project

In the repository you actually work in:

```bash
gh auth login
cd /path/to/your/repo
dex init
dex auth jira             # browser OAuth via acli (site chosen in the browser)
```

`dex init` without `--demo` writes `work.provider: jira` (backed by `acli`), `jira.site: https://contentstack.atlassian.net`, and `github.provider: gh`. It detects `origin` as the GitHub repo and maps `package.json` scripts (`lint`, `typecheck`, `test`, `test:e2e`) into `tests.commands`.

Then:

```bash
dex doctor
dex tasks
dex prepare MCP-123                 # readiness score; thin tickets want enrich
dex prepare MCP-123 --enrich --apply --yes
dex start MCP-123 --terminal        # native Claude (tmux if started from TUI)
# open another terminal, then: dex attach MCP-123
```

Or skip tmux from the TUI with ACP (`--runtime acp`), or run `dex start MCP-123 --terminal` from a normal shell with no tmux.

Point `jira.queue.jql` in `.dex/project.yaml` at the board you actually use. The default is the current user's unfinished issues.

ACP keep-alive (follow-ups, TUI permission overlay) is documented in [Agents](agents.md).

## Isolated Dex home

Tests and experiments should not touch your real `~/.config/dex`:

```bash
export DEX_HOME=/tmp/dex-playground
dex init --demo --yes
```

Config, SQLite, logs, secrets, and worktrees then all live under that directory. CI does the same with `DEX_NO_TUI=1` and `DEX_YES=1`.

## If something looks wrong

| Symptom | What to try |
| --- | --- |
| `CONFIG_MISSING` | Run `dex init` in the git root. |
| `PERMISSION_ASK` | Re-run with `--yes`, or confirm in the TUI. |
| `MERGE_NOT_READY` / still `HUMAN_REVIEW` | `dex approve <task>` at the current head SHA. |
| Doctor warns about Claude / Jira / `gh` / tmux | Expected for demo or partial setups. tmux is only for TUI + terminal attach. |
| `dex auth jira` fails with ACLI flag errors | Web OAuth is `acli jira auth login --web` only (no `--site`). Token login needs `--email` and `--token`. |
| Native agent exits immediately from the TUI | Install tmux, use `--runtime acp`, or run `dex start --terminal` from a shell. |
| `SEND_UNSUPPORTED` | Follow-ups are ACP-only. Start with `--runtime acp`. |
| Want a clean slate | `export DEX_HOME=/tmp/dex-fresh` and `dex init --demo --yes`. |

Errors always print three lines: **what failed**, **why** (a code), **what you can do**.

## Next

- [How it works](how-it-works.md) — evidence and the state machine
- [TUI](tui.md) — daily driver
- [Configuration](configuration.md) — YAML, permissions, secrets
- [CLI](cli.md) — every command
