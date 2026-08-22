# Environment

Dex reads these variables. None of them belong in committed YAML.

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
| `XDG_CONFIG_HOME` | Config dir parent when `DEX_HOME` is unset (default `~/.config`) |
| `XDG_STATE_HOME` | Logs parent when `DEX_HOME` is unset (default `~/.local/state`) |

`dex config` prints the resolved paths.

## `DEX_HOME`

Tests, CI, and experiments should always set this:

```bash
export DEX_HOME=/tmp/dex-playground
dex init --demo --yes
```

Everything then lives under that directory:

```text
$DEX_HOME/config.yaml
$DEX_HOME/projects.yaml
$DEX_HOME/dex.db
$DEX_HOME/secrets.json
$DEX_HOME/logs/
$DEX_HOME/worktrees/<project-id>/<task-id>/
```

Without `DEX_HOME`, worktrees stay at `~/.dex/worktrees` even though config lives in `~/.config/dex`.

## Yes / CI

`--yes`, `DEX_YES=1`, and `CI=true` are equivalent:

- skip `ask` workflow permissions
- auto-allow ACP `session/request_permission`

They do **not** skip `human` or `disabled`. The TUI still passes `autoAllow: false` even when it confirms Jira `ask` actions.

## Default (no override)

```text
~/.config/dex/config.yaml
~/.config/dex/dex.db
~/.local/state/dex/logs/
~/.dex/worktrees/
```
