# Dex phases

Onboarding and product docs: VitePress in [`website/`](../../website/) (GitHub copies in [guides](../guides/getting-started.md)). This page is the implementation history.

Build incrementally. The first milestone is the vertical slice:

```text
Jira task → worktree → Claude/stub session → tests → PR → CI/review → fix → human review
```

| Phase | Name | Status |
| --- | --- | --- |
| 0 | Foundation | done |
| 1 | Config + storage | done |
| 2 | Jira queue | done (live Jira + demo provider) |
| 3 | Git + worktrees | done |
| 4 | Native agent sessions | done (tmux/Claude + stub) |
| 5 | GitHub + PR state | done (`gh` + demo) |
| 6 | Tests + evidence | done |
| 7 | Task state machine | done |
| 8 | TUI cockpit | done (OpenTUI; text dashboard without TTY) |
| 9 | Fix / review workflows | done (acceptance evidence from PR/impl, SHA-bound approval) |
| 10 | Polish | done (palette, inspector, themes, merge) |
| 11 | v1 runtimes | done (ACP adapter + Codex/Pi command mapping) |
| 12 | Change stack | done (heuristic PR architecture walk) |
| 13 | PR diff view | done (`dex diff`, numbered unified diff) |
| 14 | TUI detail + OpenTUI diff | done (work/PR detail screens, DiffRenderable, finding jump) |
| 15 | ACP JSON-RPC | done (initialize / session/new / session/prompt over stdio) |
| 16 | Diff syntax highlighting | done (OpenTUI SyntaxStyle + tree-sitter filetypes) |
| 17 | ACP keep-alive | done (`dex send` ACP-only, serialized host RPCs, live socket wait) |
| 20 | TUI agent session | done (stop, live activity, send overlay, contextual open) |

## Definition of done for this milestone

A developer can run `dex init --demo` and then:

1. see Jira-shaped tasks
2. start a ready task
3. get an isolated worktree and branch
4. run a stub or native agent
5. run local tests and keep evidence
6. see the PR Dex discovered
7. notice failing CI / review comments
8. run fix
9. see **human review** once automated gates are green

ACP JSON-RPC (`initialize`, `session/new`, `session/prompt`), keep-alive `dex send`, TUI permission prompts for `session/request_permission`, agent activity from `session/update`, change-stack review, ticket enrichment mutations, extra agent adapters, dedicated work/PR detail, and an OpenTUI diff view with syntax highlighting shipped in v1.

## Checklist (run at the end of each phase)

- [x] DRY module boundaries (`WorkProvider`, `GitHostProvider`, `AgentRuntime`)
- [x] Concise CLI output with what/why/next on errors
- [x] SQLite migrations from day one
- [x] No secrets in YAML
- [x] State derived from evidence, not a manual field
- [x] Vertical workflow covered by tests
