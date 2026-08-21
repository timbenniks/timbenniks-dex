# How it works

Dex coordinates. Agents execute. Jira and GitHub are sources of **evidence**, not a second brain.

If you have not run Dex yet, start with [Getting started](/guide/getting-started).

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

You can drive every step from the [TUI](/product/tui) or the [CLI](/reference/cli). The TUI is the intended product surface.

## Who mutates what

| Actor | Allowed to |
| --- | --- |
| **Coding agent** | Edit the worktree, run tests, talk over ACP or a tty |
| **Dex** | Create worktrees/branches, launch agents, run configured test commands, talk to `gh` / Jira **after** a ticket agent proposes, merge when gates say so |
| **You** | Approve, merge (default), and anything marked `human` in `workflow.yaml` |

The ticket agent **proposes** a structured patch. Dex applies it to Jira (or the demo provider) only with `--apply`, and only if that agent run completed. Coding agents never edit Jira directly.

## Worktrees

Each `dex start` creates (or reuses) an isolated worktree:

```text
~/.dex/worktrees/<project-id>/<task-id>/
```

With `DEX_HOME` set, that becomes `$DEX_HOME/worktrees/<project-id>/<task-id>/`.

The branch is `dex/<TASK-ID>-<slug>` from the ticket title. Stub agents commit in that worktree. Native and ACP agents run with `cwd` set there. Stop, attach, and send all key off the task id.

If the branch is already checked out in another worktree, Dex raises `WORKTREE_COLLISION` instead of clobbering it.

## Pull requests

Dex **discovers** PRs with `gh` (or the demo host). There is no live `dex pr create`. The stub implementation agent opens a demo PR; live agents (or you) open GitHub PRs on the task branch.

Head SHA is stamped from the worktree when GitHub does not provide it. That SHA is what `dex approve` binds to.

On merge, Dex moves the Jira ticket to `workflow.transitions.on_merge.jira_status` when `close_ticket` is `human` or `automatic`. `ask` needs `--yes`. `disabled` leaves the ticket where it is.

## Paths

```text
<repo>/
  .dex/                 # committed project config
~/.config/dex/          # machine-local (or $DEX_HOME)
~/.dex/worktrees/       # isolated checkouts
```

`dex config` prints the resolved paths. Full map: [Configuration](/reference/configuration).

## Errors

Failures print three lines:

```text
What failed: …
Why: CODE
What you can do: …
```

Dex should never dump a stack and leave you guessing the next command. See [Errors](/reference/errors) and [Troubleshooting](/guide/troubleshooting).
