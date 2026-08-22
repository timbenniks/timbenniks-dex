# First live project

Leave the demo fixtures and point Dex at the repository you actually work in.

You need the [live column of prerequisites](/guide/prerequisites): `gh` auth, `acli`, and a harness binary (`claude` by default). **`tmux` is optional** — only for native agents started from the TUI. Use ACP or a plain shell if you prefer not to install it.

## Initialize in the repo

```bash
gh auth login
cd /path/to/your/repo
dex init
```

Interactive `dex init` asks for a project name and whether to use demo fixtures. Choose **no** for live Jira/GitHub.

Non-interactive:

```bash
dex init --yes --name "My App" \
  --jira-site https://contentstack.atlassian.net \
  --github your-org/your-repo \
  --jql "project = MCP AND statusCategory != Done"
```

Live init writes:

- `work.provider: jira` (Dex shells out to `acli`, not REST)
- `jira.site: https://contentstack.atlassian.net` unless you pass `--jira-site`
- `github.provider: gh`
- agent `runtime: terminal` / `agent: claude`
- `tests.commands` from `package.json` scripts (`lint`, `typecheck`, `test` → `unit`, `test:e2e` → `e2e`)
- GitHub repo from `origin` when you omit `--github`

## Log in to Jira

Dex does not store a Jira token. [Atlassian CLI](https://developer.atlassian.com/cloud/acli/guides/how-to-get-started/) does.

```bash
dex auth jira
# same as: acli jira auth login --web
# (site is chosen in the browser — do not pass --site on the web flow)
```

Headless / CI (uses `--site`, `--email`, and `--token` together):

```bash
dex auth jira --email you@example.com --token "$DEX_JIRA_TOKEN"
# optional: --jira-site https://contentstack.atlassian.net on dex init / in config.yaml
```

Tokens never go in `.dex/*.yaml`. `dex doctor` checks `acli` and `acli jira auth status`.

## Tune the queue

Edit `.dex/project.yaml`:

```yaml
jira:
  site: https://your-site.atlassian.net
  queue:
    jql: assignee = currentUser() AND statusCategory != Done ORDER BY priority DESC, updated DESC
```

Point `jql` at the board you actually use. `status_groups` map Jira status *names* onto Dex readiness groups (`ready`, `active`, `review`, `done`, `backlog`).

## Doctor, then a ticket

```bash
dex doctor
dex tasks
dex prepare MCP-123                    # readiness score
dex prepare MCP-123 --enrich --apply --yes
dex start MCP-123 --terminal           # native Claude (tmux if started from TUI)
# open another terminal tab/window, then:
dex attach MCP-123                     # attaches the tmux session in *that* shell
```

Dex does **not** open a terminal window for you. From the TUI, tmux keeps Claude running in the background; you open Ghostty, iTerm, or any emulator yourself and run `dex attach`.

From a normal shell (no TUI), `dex start MCP-123 --terminal` runs Claude in the **current** window — no tmux required.

Thin tickets (low `dex prepare` score) should be enriched before start. The ticket agent **proposes**; `--apply` is how Dex mutates Jira.

## Typical live loop

```bash
dex start MCP-123 --yes
dex test MCP-123
# agent (or you) opens the GitHub PR on the task branch
dex sync
dex review MCP-123
dex fix MCP-123 --yes          # if CI or comments are red
dex approve MCP-123
dex merge MCP-123
```

There is no `dex pr` *create* command for live GitHub. The stub runtime opens a **demo** PR. Live agents (or you) open the GitHub PR; Dex **discovers** it via `gh`.

## ACP or tmux

Pick one pattern for live agents from the **TUI**:

| Pattern | Needs tmux? | Attach |
| --- | --- | --- |
| **terminal** runtime | Yes (practically) | `dex attach` → tmux pane in your terminal |
| **acp** runtime | No | TUI overlay + `dex send`; attach shows last activity |
| **`dex start --terminal` from a shell** | No | Claude runs in that shell (no attach) |

### ACP (no tmux)

```yaml
# .dex/project.yaml
agents:
  implementation:
    runtime: acp
    agent: claude
    command: npx -y @zed-industries/claude-agent-acp
```

Then `dex start MCP-123`, answer the overlay (`y`/`n`), and `/` → **send** for follow-ups. Details: [Agents](/product/agents).

## Next

- [Permissions](/concepts/permissions) — what `--yes` actually skips
- [Configuration](/reference/configuration) — full YAML
- [Troubleshooting](/guide/troubleshooting)
