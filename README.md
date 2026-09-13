# Dex

Local memory for a Jira Product Discovery board.

Claude and Codex can already talk to Atlassian. What they drop is the query you always run, the Confluence space, the `Implements` link, who claimed which subtask, and whether they should create an epic or wait. Dex keeps that locally. It recommends options. You decide. The agent writes Jira and Confluence, then records what happened.

Dex does not spawn agents. It never calls `acli`, Jira, or Confluence.

```text
Discovery idea → PRD / TRD → epic → subtask → branch from main
```

Bare `dex` is a menu. Agents should prefer `dex mcp`. The CLI is the same verbs with flags and `--json`. `dex help` is the map. `dex serve` is a localhost board of the cache.

## Install

Needs [Node.js](https://nodejs.org) 22.18 or newer and `git`. No native modules: SQLite comes from `node:sqlite`.

```bash
git clone https://github.com/timbenniks/timbenniks-dex.git
cd timbenniks-dex
npm install
npm link
```

`npm install` builds `dist/`. `npm link` puts `dex` on your PATH. Without the link, run `node dist/cli.js` from the repo, or `npm run dex -- <args>` during development (Node runs the TypeScript in `src/` directly).

## Five-minute demo

```bash
dex setup --demo --yes --name "MCP Profile Hub"
dex doctor
dex ideas
dex status PD-12
dex look ideas
dex serve
```

`dex serve` binds [http://127.0.0.1:8787](http://127.0.0.1:8787). The demo board is enough to see the product without a live Jira site.

| Idea | Maturity | What's already recorded |
| --- | --- | --- |
| `PD-12` | Now | PRD, epic `MCP-100`, Claude claimed `MCP-101` |
| `PD-18` | Now | PRD and TRD, no epic |
| `PD-21` | Next | Thin. Status will recommend a PRD |
| `PD-30` | Later | Backlog only |

`dex status PD-12` should recommend working the open subtask, and also offer wait, add another subtask, or pick a different idea. That list is the product. Dex does not lock you into one next step.

## How a session goes

1. The agent calls `status` (or you run `dex status`).
2. It shows you the recommended option and the others, in plain language.
3. You pick. Skipping or choosing a less mature idea is fine.
4. It calls the matching `look_*` tool, then uses its own Atlassian connection.
5. It calls `record_*` with the keys, urls, DoD, and claims it actually created.
6. `status` again if you want another move.

Look is the playbook. Record is the cache. Status is the advice. If the cache is older than 24 hours, `dex serve` banners that the tree is stale. Refresh it by looking and recording again.

The bundled skill (`skills/dex-discovery/SKILL.md`) is the manual for that loop. `dex setup` copies it to `.claude/skills/dex-discovery/SKILL.md`. Claude Code loads filesystem skills. Connecting MCP gives it the tools; it does not load the skill off the server.

## Wire Claude or Codex

In the repo you want Dex to remember:

```bash
cd /path/to/your/repo
dex setup
```

`dex setup` writes this repo's `.dex/project.yaml` and a shared playbook under Dex home (`workspaces/<board>.yaml`). You need a Discovery JQL, a delivery project for epics, a Confluence space, a git base branch, and a codebase id for this checkout.

Then point the harness at Dex **and** keep its Atlassian connection. Dex will not fetch the board for you.

```bash
claude mcp add dex -- dex mcp
# or, without npm link:
claude mcp add dex -- node /path/to/timbenniks-dex/dist/cli.js mcp
```

Codex is `codex mcp add` with the same command. After that, ask the agent to work a Discovery idea. It should call `status` and wait.

The MCP server is built on the official [`@modelcontextprotocol/sdk`](https://github.com/modelcontextprotocol/typescript-sdk). Tool inputs are validated with zod before your code runs, and tool failures come back as `isError` results with a code and a hint, so the model can read and recover.

## Many repos, one board

The Discovery ideas and epics stay in one Jira project. The git repos do not. Dex treats each checkout as a codebase on the same board.

```bash
# first repo
cd ~/src/profile-api
dex setup --yes --name "MCP Profile Hub" --codebase api --values api

# another repo, same tickets
cd ~/src/profile-website
dex setup --yes --join --workspace mcp-profile-hub --codebase website --values website
```

Tickets get `codebases` when you record them. Map Jira labels or components through the workspace list (`labels=api` → codebase `api`). `status` in the API repo recommends `MCP-101`. In the website repo it recommends `MCP-103` (or a new subtask), and will not tell you to cut `feat/MCP-101-…` here.

Each codebase can also have its own Jira project for epics and subtasks, and its own Confluence space for PRDs. The Discovery board stays shared. `look_epic` and `look_spec` follow this repo's destinations.

`dex record codebase --key MCP-101 --codebase api` attaches a ticket after the fact.

## Configuration

`dex setup` writes a thin file in the repo and the shared board next to the Dex database.

```yaml
# .dex/project.yaml in this git repo
version: 2
workspace: mcp-profile-hub
project:
  name: MCP Profile Hub
  id: mcp-profile-hub
  root: .
codebase:
  id: api
git:
  remote: origin
  base_branch: main
  branch_prefix: feat
```

The workspace file holds JQL, delivery, Confluence, and the codebase map (field + values per repo). Templates land in `.dex/templates/`. Dex has no token store. The harness owns Atlassian auth.

`dex config` prints the resolved paths and the codebase map. `DEX_HOME` moves the database and workspace files (default `~/.config/dex`).

## Commands

| Command | What it does |
| --- | --- |
| `dex` | Interactive menu on a TTY |
| `dex help [topic]` | Agent-oriented help |
| `dex setup [--demo]` | Configure the shared board and this codebase. `--demo` seeds the sample board |
| `dex doctor` | Config checks. Does not test Jira login |
| `dex config` / `dex projects` / `dex codebases` | Resolved config, registered boards, repos on the board |
| `dex ideas` / `dex idea KEY` | Local tree |
| `dex status [KEY]` | Recommended option plus the others |
| `dex look ideas` | JQL and field map |
| `dex look idea --key` | Fetch recipe for one idea |
| `dex look spec --key --kind prd` | Confluence space, title, template, remote-link |
| `dex look epic --key` | Delivery project and Implements recipe |
| `dex look subtask --key --title [--key-hint]` | Parent epic, DoD format, branch name |
| `dex record idea\|ideas\|spec\|epic\|subtask\|dod\|claim\|release\|codebase` | Write the cache |
| `dex forget KEY [--spec prd]` | Remove a key and its children from the cache. Jira is untouched |
| `dex branch KEY TITLE` | Print `feat/KEY-slug` without creating a git ref |
| `dex board` | Text board |
| `dex serve [--port 8787]` | Localhost HTML board |
| `dex mcp` | MCP stdio server |

`--json` works on every command that prints data. `--yes`, `DEX_YES=1`, and `CI=true` skip prompts. Errors are three lines: what failed, a code, what you can do. `DEX_DEBUG=1` adds stack traces.

Parents must exist before children: record the idea before its spec or epic, and the epic before its subtasks. Dex rejects orphans instead of storing them.

MCP tools match the verbs: `look_*`, `status`, `board`, `branch_name`, `record_*`, `forget`. Hosts that read `skill://` resources can load `skill://dex/dex-discovery`.

Releases are listed in [CHANGELOG.md](CHANGELOG.md).

## Branches and claims

Epics do not own a git namespace. Each subtask gets one branch cut from `git.base_branch`:

```text
feat/MCP-101-list-profiles-api
```

Dex computes and stores the name. The harness creates the ref and the PR.

`record_claim` stores who is on a subtask (`claude`, `codex`, `human`, or a free string). `dex serve` shows it on the card. Claims older than eight hours look stale. `record_release` clears them.

Completeness on an idea is the average of four ratios: PRD/TRD present, at least one epic, done subtasks, checked DoD items. A missing epic is zero for delivery, not hidden.

## Docs

The documentation site is VitePress in [`website/`](website/) and is the single source for guides and reference:

```bash
npm run docs:dev
```

Build history lives in [`docs/phases/`](docs/phases/).

## Development

```bash
npm run dex -- status --json   # run src/ directly under Node
npm test                       # vitest
npm run typecheck
npm run lint
npm run build                  # emits dist/
```

Point `DEX_HOME` at a throwaway directory if you want an isolated SQLite file. Tests already do.

MIT. Keep Dex off Atlassian. Tools do the operations. The skill is the manual.
