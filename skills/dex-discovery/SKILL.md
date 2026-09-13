---
name: dex-discovery
description: Work a Jira Product Discovery idea through Dex. Use when the user wants board status, a PRD or TRD, an epic, a subtask, or what to do next on the Discovery board.
---

# Work a Discovery idea

Dex is playbook and memory. You already have an Atlassian connection. Dex does not fetch Jira or write Confluence.

Prefer the Dex MCP tools (`dex mcp`). If MCP is not connected, use the CLI with flags and `--json`. Do not open the interactive menu. Pass every argument. `--json` and `--yes` skip prompts. `DEX_YES=1` does the same.

Read `dex help` and `dex help mcp` if you need the map. Humans can run bare `dex` for a menu.

## Loop

1. `status` (MCP) or `dex status --json` / `dex status PD-12 --json`.
2. Show the user the recommended option and the others, in plain language.
3. Wait. Do not invent a default beyond what they said.
4. Call the matching look tool or `dex look … --json`. Follow that recipe with your Atlassian tools.
5. Record what you created or fetched.
6. Status again if they want the next move.

Creating a spec, skipping, or picking a less mature idea is always allowed.

## MCP tools (preferred)

| Tool | What it returns |
| --- | --- |
| `look_ideas` | JQL, fields, codebase map |
| `look_idea` | Fetch recipe for one idea |
| `look_spec` | Confluence space and parent for THIS repo |
| `look_epic` | Delivery Jira project for THIS repo |
| `look_subtask` | Branch from this repo's base branch |
| `branch_name` | `feat/KEY-slug` |
| `status` | Recommendation plus other options |
| `board` | Cached board |
| `record_ideas` / `record_idea` / `record_spec` / `record_epic` | Write the tree |
| `record_subtask` / `record_dod` | Subtask and DoD |
| `record_claim` / `record_release` | Who is on a subtask |
| `record_codebase` | Attach a ticket to a git repo |
| `forget` | Remove a key and its children from the cache. Destructive: confirm with the user first |

`resources/read` `skill://dex/dex-discovery` is this file.

Record parents first: the idea before its spec or epic, the epic before its subtasks. Dex rejects orphans. A failed tool returns `isError` with `{ error, message, hint }`; read the hint and fix the call rather than retrying blindly.

## CLI (when MCP is missing)

Same verbs. Always add `--json` unless the user asked for text.

```bash
dex status --json
dex status PD-12 --json
dex idea PD-12 --json
dex ideas --json
dex board --json
dex look ideas --json
dex look idea --key PD-12 --json
dex look spec --key PD-12 --kind prd --json
dex look epic --key PD-12 --json
dex look subtask --key MCP-100 --title "List profiles API" --json
dex branch MCP-101 "List profiles API" --json
dex record idea --key PD-12 --title "Profile discovery" --maturity Now --json
dex record spec --idea PD-12 --spec prd --title "PRD: …" --url https://example/wiki --json
dex record epic --key MCP-100 --idea PD-12 --title "Profile discovery" --json
dex record subtask --key MCP-101 --epic MCP-100 --title "List API" --dod "tests,docs" --json
dex record dod --key MCP-101 --text tests --done --json
dex record claim --key MCP-101 --agent claude --json
dex record release --key MCP-101 --json
dex record codebase --key MCP-101 --codebase api --json
dex setup --yes --name "Board" --codebase api --delivery MCP --space PROD --values api
```

`dex help look`, `dex help record`, `dex help status`, `dex help setup`.

On a TTY, missing flags open prompts. You are not a TTY user. Pass the flags.

## Many repos

One Discovery board can cover many git repos. `status` here only recommends subtasks tagged for this codebase. Cut the branch in this repo. If the ticket belongs to another repo, say so and stop.

When you fetch Jira, read the configured field (usually labels or components), map values through `look_ideas.codebases`, and record those ids on the subtask.

PRDs and epics are per codebase. `look_spec` and `look_epic` use this repo's Confluence space and Jira delivery project. A sibling repo may use a different space and software project. Do not write this repo's specs into another team's space.

`dex serve` is an optional human overview.

## Do not

- Do not spawn a coding agent through Dex. You are the agent.
- Do not skip the user when status offers more than one option.
- Do not encode a fixed sequence of PRD, then TRD, then epic, then five subtasks.
- Do not use the interactive menu when you can call MCP or pass CLI flags.
