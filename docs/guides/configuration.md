# Configuration

Dex splits config into **project** (checked in with the repo), **workflow** (permissions and gates), and **global** (machine-local). Secrets never go in YAML.

```text
<repo>/
  .dex/
    project.yaml      # providers, agents, tests
    workflow.yaml     # permissions, merge gates, Jira transitions
    agents/*.md       # briefs sent to each role

~/.config/dex/        # or $DEX_HOME
  config.yaml         # theme, default agent
  projects.yaml       # registered project roots
  dex.db              # SQLite
  secrets.json        # unused for Jira; acli owns tokens

~/.local/state/dex/logs/
~/.dex/worktrees/<project-id>/<task-id>/
```

`dex config` prints the resolved paths. `DEX_HOME` relocates all of the above into one directory (tests and CI use this).

## Project: `.dex/project.yaml`

`dex init` writes this. Demo vs live differs mainly in `work.provider`, `github.provider`, and agent `runtime`.

```yaml
version: 1
project:
  name: MCP Profile Hub
  id: mcp-profile-hub
  root: .                         # resolved against the git root
git:
  remote: origin
  base_branch: main
github:
  repo: acme/mcp-profile-hub      # owner/repo; omit if origin is already GitHub
  provider: gh                    # gh | demo
work:
  provider: jira                  # jira | demo
jira:
  site: https://contentstack.atlassian.net
  queue:
    jql: assignee = currentUser() AND statusCategory != Done ORDER BY priority DESC, updated DESC
  fields: [summary, status, priority, assignee, labels, description]
  status_groups:
    ready: [To Do, Ready for Development]
    active: [In Progress]
    review: [In Review]
    done: [Done]
    backlog: [Backlog]
agents:
  default: implementation
  implementation:
    runtime: terminal             # terminal | acp | stub
    agent: claude                 # claude | codex | pi | cursor | cursor-agent | stub
    # command: claude             # optional binary + args as one string
    instructions: .dex/agents/implementation.md
  review:
    runtime: terminal
    agent: claude
    instructions: .dex/agents/review.md
  fix:
    runtime: terminal
    agent: claude
    instructions: .dex/agents/fix.md
  ticket:
    runtime: terminal
    agent: claude
    instructions: .dex/agents/ticket.md
  # test:                         # optional extra test agent
  #   runtime: terminal
  #   agent: claude
  #   instructions: .dex/agents/test.md
tests:
  commands:
    lint: npm run lint
    typecheck: npm run typecheck
    unit: npm test
    # e2e: npm run test:e2e
```

`dex init --demo` sets `work.provider: demo`, `github.provider: demo`, and `runtime: stub` on every role. Live `dex init` uses `jira` / `gh` / `terminal` and fills `tests.commands` from `package.json` scripts (`lint`, `typecheck`, `test`, `test:e2e`).

Point `jira.queue.jql` at the board you actually use. `status_groups` map Jira status names onto Dex's readiness groups.

Agent `command` is a single string (split on whitespace). ACP examples:

```yaml
implementation:
  runtime: acp
  agent: claude
  command: npx -y @zed-industries/claude-agent-acp
```

See [Agents](agents.md) for runtimes, mapping, send, and permit.

## Workflow: `.dex/workflow.yaml`

```yaml
version: 1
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

### Permission modes

| Mode | Meaning |
| --- | --- |
| `automatic` | Dex does it and logs it. |
| `ask` | Needs `--yes`, `DEX_YES=1`, `CI=true`, or a TUI confirm. |
| `human` | Dex will not do it from a flag. You take an explicit command (approve, merge). |
| `disabled` | Off. Dex refuses. |

`--yes` skips **`ask` only**. It does not bypass `human` or `disabled`.

Defaults: git/worktree/PR creation is automatic; Jira transitions and ticket edits are `ask`; merge, close, and release are `human`.

**Merge is special.** After `dex approve` the task is `READY_TO_MERGE`. With `merge_pr: human` (the default), `dex merge` does not prompt again — the approval *is* the human gate. `close_ticket: human` or `automatic` then moves Jira to `on_merge.jira_status`. `close_ticket: ask` needs `--yes`. `disabled` skips the Jira close.

v1 has no `dex release` command; `release: human` is reserved.

### Merge gates

`workflow.require` is folded into derived state. Dex will not reach `READY_TO_MERGE` unless:

- local test evidence is green (`local_tests`)
- PR checks are green (`ci_green`)
- unresolved review conversations ≤ `unresolved_reviews`
- `dex approve` matches the current PR head SHA (`human_approval` + `human_review_required`)

A new push invalidates approval. Approve again.

## Global: `config.yaml`

```yaml
appearance:
  theme: auto          # auto | dark | light | midnight | high-contrast
  reduced_motion: false
defaults:
  agent: claude
  runtime: terminal
# last_project_id: mcp-profile-hub
# jira:
#   site: https://contentstack.atlassian.net
#   email: you@example.com
```

`dex auth jira` records the site/email here after `acli` login. Tokens stay in Atlassian CLI. Restart the TUI after changing theme.

## Credentials

Never put tokens in `.dex/*.yaml`.

| Source | Used for |
| --- | --- |
| `dex auth jira` / `acli jira auth login --web` | Live Jira (browser OAuth; site chosen in the browser) |
| `dex auth jira --email … --token …` | Live Jira (API token + site piped into `acli`) |
| `DEX_JIRA_TOKEN` | Token for the headless login above |
| `gh auth login` | Live GitHub (`gh` CLI) |

`dex doctor` warns when `acli` / Jira auth or `gh` is missing; that is expected for `--demo`.

## Environment

| Variable | Purpose |
| --- | --- |
| `DEX_HOME` | Relocate config, db, logs, secrets, and worktrees into one directory |
| `DEX_YES=1` | Same as `--yes` (confirm `ask` permissions; ACP auto-allow) |
| `CI=true` | Same as `DEX_YES=1` (GitHub Actions sets this) |
| `DEX_NO_TUI=1` | Text dashboard instead of OpenTUI |
| `DEX_ACP_STUB=1` | File-only ACP handshake; no keep-alive socket |
| `DEX_DEBUG=1` | Debug logs under the logs directory |
| `DEX_JIRA_SITE` | Override browse URL / login site (default `https://contentstack.atlassian.net`) |
| `DEX_JIRA_EMAIL` | Email for headless `dex auth jira --token` |
| `DEX_JIRA_TOKEN` | API token piped into `acli jira auth login --token` |
| `XDG_CONFIG_HOME` / `XDG_STATE_HOME` | Standard path overrides when `DEX_HOME` is unset |

TUI start/fix pass `yes` for workflow `ask` actions but **`autoAllow: false`**, so ACP tool prompts still appear in the overlay.
