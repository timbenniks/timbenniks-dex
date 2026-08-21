# What is Dex?

Dex is local-first AI engineering **orchestration** for the terminal.

It is not a coding agent. Agents write the code. Dex runs the rest of the loop: Jira, git worktrees, native harnesses, tests, pull requests, CI, review, and the human gate before merge.

```text
Jira task → readiness → worktree → agent → tests → PR → review → fix → human → merge
```

The TUI is the product. The CLI is the same workflow without a TTY.

## Why it exists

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

## Who mutates what

| Actor | Allowed to |
| --- | --- |
| **Coding agent** | Edit the worktree, run tests, talk over ACP or a tty |
| **Dex** | Create worktrees/branches, launch agents, run configured test commands, talk to `gh` / Jira **after** a ticket agent proposes, merge when gates say so |
| **You** | Approve, merge (default), and anything marked `human` in `workflow.yaml` |

Ticket enrichment is the important split: the ticket agent **proposes** a structured patch. Dex applies it to Jira (or the demo provider) only with `--apply`, and only if that agent run completed. Dex does not let the coding agent edit Jira directly.

## What Dex is not

- **Not a model.** It does not generate the implementation itself (except the tiny **stub** runtime for tests and demos).
- **Not a replacement** for Claude or Codex permission UIs. ACP `session/request_permission` is forwarded to the TUI overlay or `dex permit`.
- **Not v1.5.** No notification daemon, no metrics product, no natural-language shell. The TUI and CLI are the v1 interface.

## Next

You need [Bun](https://bun.sh) and git. See [prerequisites](/guide/prerequisites), then [install](/guide/installation).
