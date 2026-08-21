# State and evidence

There is no `dex set-state IMPLEMENTING`. Task state is **derived** from what Dex can see.

## Evidence Dex uses

- the work item and its Jira status group
- the active worktree
- the latest agent session
- local test runs (newest per command name)
- the linked PR: checks, review conversations, files, head SHA
- review findings (Dex acceptance review, GitHub comments, …)
- a local approval record bound to `{ approved, prNumber, headSha }`

If the PR is red, you are fixing. If an agent is running, you are implementing. If automated gates are green and `human_review_required` is on, you are in human review until `dex approve` matches the current head.

## State machine

| State | Meaning |
| --- | --- |
| `BACKLOG` | Thin or not ready |
| `AGENT_READY` | Readiness score ≥ 70, or Jira status in the `ready` group |
| `IMPLEMENTING` | Implementation agent running (or Jira already In Progress) |
| `VALIDATING` | Impl finished; tests still needed / failing and there is no PR |
| `PR_OPEN` | PR exists; automated gates are not all green |
| `AI_REVIEW` | Review agent running |
| `FIXING` | Failing CI, unresolved comments, or a fix agent |
| `HUMAN_REVIEW` | Automated gates green; human approval still required |
| `READY_TO_MERGE` | Approved at the **current** head SHA |
| `DONE` | PR merged or Jira done |
| `FAILED` | Last agent run failed |
| `BLOCKED` | Explicit block |

## Recommendations

`dex next` walks every snapshot and returns the **lowest priority number** (most urgent):

```text
fix → test → attach → review → human → merge → start → enrich → idle
```

The TUI Home screen is the same ranking: attention list plus the suggested next action.

## Readiness and enrich

`dex prepare` scores the ticket (title, description, acceptance criteria, technical context). Below the threshold, `dex next` recommends enrich.

```bash
dex prepare MCP-482 --enrich           # ticket agent writes a proposal
dex prepare MCP-482 --enrich --apply   # Dex mutates the work item
```

`--apply` refuses unless the ticket agent `status === completed` (`ENRICH_AGENT_PENDING` otherwise). Nested headings inside the ticket body stay inside their section; Dex only stops a brief section at its own brief headings.

## Approval is SHA-bound

`dex approve` stores `{ approved, prNumber, headSha }`. A new push invalidates it. Merge requires derived state `READY_TO_MERGE`, which already encodes the configured `require:` gates (local tests, CI, unresolved reviews, SHA-bound approval).

See [Permissions](/concepts/permissions) for how `merge_pr` and `--yes` interact with that.
