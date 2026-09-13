# Dex phases

Onboarding lives in VitePress ([`website/`](../../website/)). This page is implementation history.

v1 was an agent launcher (Jira queue, worktrees, ACP, TUI, merge gates). That surface is gone.

v2 is the current product:

| Slice | Status |
| --- | --- |
| Domain types, SQLite tree, demo seeder | done |
| Playbook config (`look_*`) | done |
| Record ideas, specs, epics, subtasks, DoD, claims | done |
| Per-subtask branches from `git.base_branch` | done |
| `status` options, never a single mandate | done |
| Filesystem skill + MCP stdio | done |
| CLI mirrors | done |
| v1 teardown | done |
| `dex serve` localhost board | done |
| Docs rewrite | done |
| Node runtime, official MCP SDK, `dex forget`, hardening (0.2.0) | done |
| [Admin editing in `dex serve --admin`](admin-ui.md) | planned |

## Definition of done

`dex setup --demo --yes` then:

1. `dex ideas` shows PD-12, PD-18, PD-21, PD-30
2. `dex status PD-12` recommends a subtask plus other options
3. `dex look ideas` prints JQL
4. `dex serve` shows the cached board and Claude on MCP-101
5. `dex mcp` answers `tools/list` and `status`
6. Help does not mention `tui` or `start`
