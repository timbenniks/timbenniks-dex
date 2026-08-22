# Errors

Dex errors print three lines:

```text
What failed: …
Why: CODE
What you can do: …
```

Use the **Why** code at the terminal and in this table. Everyday recovery steps: [Troubleshooting](/guide/troubleshooting).

## Config and project

| Code | Typical cause |
| --- | --- |
| `CONFIG_MISSING` | No `.dex/project.yaml` / `workflow.yaml`. Run `dex init`. |
| `CONFIG_INVALID` | YAML failed the Zod schema. The hint lists the fields. |
| `PROJECT_UNKNOWN` | That project id is not registered. `dex projects`. |
| `PROJECT_AMBIGUOUS` | Several projects match. Pass an id. |
| `GIT_NOT_A_REPO` | `dex init` needs a git root. |

## Work and GitHub

| Code | Typical cause |
| --- | --- |
| `JIRA_SITE_MISSING` | Live Jira provider with no site URL. |
| `JIRA_JQL_MISSING` | Empty queue JQL. |
| `ACLI_MISSING` | Install [acli](https://developer.atlassian.com/cloud/acli/guides/how-to-get-started/). |
| `JIRA_AUTH` | Run `dex auth jira` or `acli jira auth login --web`. For token login, pass `--email` and `--token` together (with site). |
| `JIRA_ACLI` | `acli` failed. Check JQL, the issue key, and `acli jira auth status`. |
| `JIRA_TRANSITION_UNAVAILABLE` | Status name is not a valid transition for that issue. |
| `GITHUB_GH` | `gh` failed (auth, network, or repo). |
| `WORKTREE_COLLISION` | Branch already checked out in another worktree. |

## Tasks and merge

| Code | Typical cause |
| --- | --- |
| `TASK_UNKNOWN` | Unknown task id. `dex tasks`. |
| `TASK_NONE_READY` | No `AGENT_READY` task for bare `dex start`. Pass an id. |
| `TASK_ALREADY_ACTIVE` | An agent is already running for that task. `dex attach` or `dex stop`. |
| `FIX_NONE` / `REVIEW_NONE` | Nothing to fix or review. |
| `DIFF_NO_PR` / `MERGE_NO_PR` | No linked pull request yet. |
| `ENRICH_AGENT_PENDING` | `--apply` before the ticket agent completed. |
| `APPROVAL_UNBOUND` | No PR head SHA to bind. Sync / open the PR first. |
| `MERGE_NOT_READY` | Not `READY_TO_MERGE`. Often you still need `dex approve`. |
| `MERGE_NONE` | No mergeable task for bare `dex merge`. |

## Permissions

| Code | Typical cause |
| --- | --- |
| `PERMISSION_ASK` | Re-run with `--yes` or confirm in the TUI. |
| `PERMISSION_HUMAN` | Take the explicit human command. `--yes` will not help. |
| `PERMISSION_DISABLED` | That action is off in `workflow.yaml`. |

## Agents and ACP

| Code | Typical cause |
| --- | --- |
| `RUNTIME_UNSUPPORTED` | Not `stub`, `terminal`, or `acp`. |
| `AGENT_MISSING` | Harness binary not on `PATH`. |
| `TERMINAL_UNAVAILABLE` | TUI + terminal runtime but no tmux. Install tmux, use ACP, or `dex start --terminal` from a shell. |
| `SESSION_UNKNOWN` / `SESSION_AMBIGUOUS` | Pass a task id. |
| `SESSION_NO_TTY` | No tmux session to attach. Install tmux and restart, or use ACP / run the harness in the worktree. |
| `SEND_UNSUPPORTED` | Follow-ups are ACP-only. |
| `ACP_STDIO` / `ACP_NO_SESSION` / `ACP_HOST` | Agent did not speak ACP, or the keep-alive host is down. |
| `PERMIT_AMBIGUOUS` | `dex permit` needs exactly one of `--allow` or `--deny`. |
