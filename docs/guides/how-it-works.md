# How Dex works

Dex coordinates. Agents execute. Jira and GitHub are sources of evidence, not a second brain.

If you have not run Dex yet, start with [Getting started](getting-started.md).

## The loop

```text
Jira task
  → readiness (and optional enrich)
  → worktree + branch
  → agent (stub / terminal / ACP)
  → local tests (evidence)
  → PR discovery (gh or demo)
  → CI + review comments
  → fix agent if needed
  → Dex review vs acceptance criteria
  → human approve (SHA-bound)
  → merge + close ticket
```

You can drive every step from the TUI or the CLI. The TUI is the intended product surface.

## Who mutates what

| Actor | Allowed to |
| --- | --- |
| **Coding agent** | Edit the worktree, run tests, talk over ACP or a tty |
| **Dex** | Create worktrees/branches, launch agents, run configured test commands, talk to `gh` / Jira **after** a ticket agent proposes, merge when gates say so |
| **You** | Approve, merge (default), and anything marked `human` in `workflow.yaml` |

Ticket enrichment is the important split: the ticket agent **proposes** a structured patch. Dex applies it to Jira (or the demo provider) only with `--apply`, and only if that agent run completed. Dex does not let the coding agent edit Jira directly.

## Evidence, not a status field

Task state is derived from what Dex can see:

- the work item and its Jira status group
- the active worktree
- the latest agent session
- local test runs (newest per command name)
- the linked PR: checks, review conversations, files, head SHA
- review findings (Dex acceptance review, GitHub comments, …)
- a local approval record bound to `{ approved, prNumber, headSha }`

There is no `dex set-state IMPLEMENTING`. If the PR is red, you are fixing. If an agent is running, you are implementing. If automated gates are green and `human_review_required` is on, you are in human review until `dex approve` matches the current head.

## State machine

```text
BACKLOG          thin or not ready
AGENT_READY      score ≥ 70 or Jira "ready" group
IMPLEMENTING     implementation agent running
VALIDATING       impl finished, tests still needed / failing with no PR
PR_OPEN          PR exists, automated gates not all green
AI_REVIEW        review agent running
FIXING           failing CI, unresolved comments, or a fix agent
HUMAN_REVIEW     automated gates green, human approval still required
READY_TO_MERGE   approved at the current head SHA
DONE             PR merged or Jira done
FAILED / BLOCKED agent failed, or an explicit block
```

`dex next` walks every snapshot and returns the **lowest priority number** (most urgent) recommendation: fix → test → attach → review → human → merge → start → enrich → idle.

## Readiness and enrich

`dex prepare` scores the ticket (title, description, acceptance criteria, technical context). Below the threshold, `dex next` recommends enrich.

```bash
dex prepare MCP-482 --enrich           # ticket agent writes a proposal
dex prepare MCP-482 --enrich --apply   # Dex mutates the work item
```

`--apply` refuses unless the ticket agent `status === completed`. Nested headings inside the ticket body stay inside their section; Dex only stops a brief section at its own brief headings.

## Worktrees

Each start creates (or reuses) an isolated worktree:

```text
~/.dex/worktrees/<project-id>/<task-id>/
```

With `DEX_HOME` set, that becomes `$DEX_HOME/worktrees/<project-id>/<task-id>/`.

The branch name comes from the task. Stub agents commit in that worktree. Native/ACP agents run with `cwd` set there. Stop/attach/send all key off the task id.

## Pull requests and approval

Dex discovers PRs with `gh` (or the demo host). Head SHA is stamped from the worktree when GitHub does not provide it.

`dex approve` stores `{ approved, prNumber, headSha }`. A new push invalidates it. Merge requires derived state `READY_TO_MERGE`, which already encodes the configured `require:` gates (local tests, CI, unresolved reviews, SHA-bound approval).

`merge_pr: human` (the default) means `--yes` is not a substitute for `dex approve`. Once the task is ready, `dex merge` does not prompt again. `merge_pr: ask` needs `--yes`; `disabled` refuses.

On merge, Dex moves the Jira ticket to `workflow.transitions.on_merge.jira_status` when `close_ticket` is `human` or `automatic`. `ask` needs `--yes`. `disabled` leaves the ticket where it is.

## Errors

Failures print three lines:

```text
What failed: …
Why: CODE
What you can do: …
```

That is intentional. Dex should never dump a stack and leave you guessing the next command.

## What Dex is not

- Not a model. It does not generate the implementation itself (except the tiny **stub** runtime for tests/demos).
- Not a replacement for Claude/Codex permission UIs. ACP `session/request_permission` is forwarded to the TUI overlay or `dex permit`; `--yes` auto-allows.
- Not v1.5: no notification daemon, no metrics product, no natural-language shell. The TUI and CLI are the v1 interface.

## Next

- [TUI](tui.md) — screens and keys
- [Agents](agents.md) — stub, terminal, ACP
- [Configuration](configuration.md) — YAML and permissions
- [CLI](cli.md) — command reference
