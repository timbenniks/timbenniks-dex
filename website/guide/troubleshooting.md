# Troubleshooting

**Empty ideas.** The cache is empty until a harness records. Run `dex look ideas`, fetch with Atlassian, then `dex record ideas --file ideas.json`.

**Stale board.** `dex serve` banners when ingest is older than 24 hours. Record again.

**Skill missing.** `dex setup` copies it to `.claude/skills/dex-discovery/SKILL.md`. Claude Code loads filesystem skills, not live MCP skills.

**Doctor fails on JQL.** Set `discovery.jql` via `dex setup`. Dex will not invent a query.

**`EPIC_UNKNOWN` or `IDEA_UNKNOWN` on record.** Parents must be recorded first. Record the idea, then the epic, then subtasks.

**`PROJECT_AMBIGUOUS`.** You are outside any repo with `.dex/` and more than one board is registered. `cd` into a repo, or pass the id: `dex project <id>`.

**Port in use.** `dex serve --port 8788`.

**Which Node?** Dex needs Node 22.18 or newer for `node:sqlite`. `node --version` to check.

**Stack traces.** Set `DEX_DEBUG=1`.
