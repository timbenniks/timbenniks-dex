# Permissions and gates

Workflow permissions live in `.dex/workflow.yaml`. They decide what Dex may do without you, what it asks for, and what only a human command can do.

## Modes

| Mode | Meaning |
| --- | --- |
| `automatic` | Dex does it and logs it. |
| `ask` | Needs `--yes`, `DEX_YES=1`, `CI=true`, or a TUI confirm. |
| `human` | Dex will not do it from a flag. You take an explicit command. |
| `disabled` | Off. Dex refuses (`PERMISSION_DISABLED`). |

`--yes` skips **`ask` only**. It does not bypass `human` or `disabled`.

## Defaults

```yaml
permissions:
  create_branch: automatic
  create_worktree: automatic
  commit: automatic
  push: automatic
  create_pr: automatic
  jira_comment: automatic
  jira_transition: ask
  jira_edit: ask
  resolve_review_comment: ask
  merge_pr: human
  close_ticket: human
  release: human
```

Git / worktree / PR creation is automatic. Jira transitions and ticket edits are `ask`. Merge, close, and release are `human`.

v1 has no `dex release` command; `release: human` is reserved.

## Merge is special

After `dex approve` the task is `READY_TO_MERGE`.

| `merge_pr` | What `dex merge` does |
| --- | --- |
| `human` (default) | No second prompt. The approval *is* the human gate. |
| `ask` | Needs `--yes`. |
| `automatic` | Merges once state is ready. |
| `disabled` | Refuses. |

`--yes` is **not** a substitute for `dex approve` when `merge_pr` is `human`.

Closing Jira after merge:

| `close_ticket` | After a successful merge |
| --- | --- |
| `human` or `automatic` | Transition to `on_merge.jira_status` (default `Done`) |
| `ask` | Needs `--yes` |
| `disabled` | Leave the ticket where it is |

## Merge gates (`workflow.require`)

These are folded into derived state. Dex will not reach `READY_TO_MERGE` unless:

- local test evidence is green (`local_tests`)
- PR checks are green (`ci_green`)
- unresolved review conversations ≤ `unresolved_reviews`
- `dex approve` matches the current PR head SHA (`human_approval` + `human_review_required`)

```yaml
workflow:
  human_review_required: true
  require:
    local_tests: true
    ci_green: true
    unresolved_reviews: 0
    human_approval: true
  transitions:
    on_start: { jira_status: In Progress }
    on_pr_created: { jira_status: In Review }
    on_merge: { jira_status: Done }
```

A new push invalidates approval. Approve again.

## TUI vs CLI `--yes`

TUI **start** and **fix** confirm workflow `ask` actions (Jira transitions) but pass **`autoAllow: false`** to ACP, so tool prompts still appear in the overlay.

CLI `--yes`, `DEX_YES=1`, and `CI=true` confirm `ask` permissions **and** auto-allow ACP tool requests. Use that in scripts, not as your daily TUI default.

Full YAML: [Configuration](/reference/configuration).
