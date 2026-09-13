# Environment

| Variable | Purpose |
| --- | --- |
| `DEX_HOME` | Relocate config, SQLite, and workspace files (tests use this) |
| `XDG_CONFIG_HOME` | Default config dir parent (`~/.config/dex`) |
| `DEX_YES` | `1` skips prompts, same as `--yes` |
| `CI` | `true` skips prompts |
| `DEX_DEBUG` | `1` prints stack traces |
| `NO_COLOR` | Disable ANSI colour |

Tokens are not stored. The harness owns Atlassian auth.
