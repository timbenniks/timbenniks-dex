# CLI

Humans: bare `dex` is a menu. Agents: prefer MCP (`dex mcp`). The same verbs work as flags with `--json`. `--yes`, `DEX_YES=1`, and `CI=true` skip prompts.

Run `dex help` for examples. Topics: `look`, `record`, `status`, `setup`, `mcp`. `dex <command> --help` prints the flags.

| Command | Purpose |
| --- | --- |
| `dex` | Interactive menu on a TTY, text list otherwise |
| `dex help [topic]` | Agent-oriented help |
| `dex setup [--demo]` | Configure the shared board and this codebase. `--demo` seeds the sample board |
| `dex doctor` | Config checks |
| `dex config` | Resolved paths and the codebase map |
| `dex projects` / `dex codebases` | Registered boards and repos |
| `dex ideas` | Local tree |
| `dex idea [KEY]` | One idea plus options |
| `dex status [KEY]` | Recommended options. Without a key, the most mature idea |
| `dex look ideas` | JQL playbook |
| `dex look idea --key` | Fetch recipe |
| `dex look spec --key --kind prd\|trd\|spec` | Confluence recipe for this repo |
| `dex look epic --key` | Delivery Jira project for this repo |
| `dex look subtask --key --title [--key-hint]` | Branch + DoD recipe |
| `dex record idea\|ideas\|spec\|epic\|subtask\|dod\|claim\|release\|codebase` | Write the cache |
| `dex forget KEY [--spec prd\|trd\|spec]` | Remove a key from the cache. Subtasks take their claim, epics their subtasks, ideas everything. Asks on a TTY unless `--yes` |
| `dex branch KEY TITLE` | Print the branch name |
| `dex board` | Text board |
| `dex serve [--port 8787]` | Localhost HTML board |
| `dex mcp` | MCP stdio server |

`--json` works on every command that prints data.

## Record flags

| Kind | Required | Optional |
| --- | --- | --- |
| `idea` | `--key --title` | `--maturity --status --rank --url --codebase` |
| `ideas` | `--file ideas.json` | |
| `spec` | `--idea --spec --title` | `--url --page-id` |
| `epic` | `--key --idea --title` | `--status --codebase` |
| `subtask` | `--key --epic --title` | `--status --dod a,b --codebase` |
| `dod` | `--key --text` | `--done` |
| `claim` | `--key --agent` | `--note` |
| `release` | `--key` | |
| `codebase` | `--key --codebase` | |

Parents must exist first: idea before spec or epic, epic before subtask. Inputs are validated; a bad `--spec` or a malformed ideas file fails before anything is written.
