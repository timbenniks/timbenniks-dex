# How Dex works

Two surfaces, one core.

1. **Look.** Dex prints the JQL, Confluence recipe, Implements link, and branch name. The harness executes.
2. **Record.** The harness reports keys, urls, DoD, and claims. Dex stores them in SQLite.
3. **Status.** Dex rolls up completeness and returns a recommended option plus others. The skill says ask the human.

Dex does not spawn agents, create worktrees, or merge PRs.

## Completeness

Per idea, four ratios averaged:

- Specs: PRD and TRD present
- Delivery: at least one epic
- Work: done subtasks / all subtasks
- DoD: checked items / all items

A missing epic is zero delivery, not hidden.

## Branches

Each subtask gets `feat/KEY-slug` cut from `git.base_branch`. Epics do not own a git namespace.

## Claims

`record_claim` stores who is on a subtask (`claude`, `codex`, `human`, or a free string). `dex serve` shows it. Claims older than eight hours are marked stale.
