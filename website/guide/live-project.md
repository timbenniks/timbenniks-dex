# Live project

```bash
cd /path/to/your/repo
dex setup
```

`dex setup` asks for the board, this codebase, and how Jira labels or components map here. A second repo on the same tickets uses `--join --workspace <board-id>`.

Edit `.dex/project.yaml` if you prefer files:

- `discovery.project` and `discovery.jql`
- `discovery.maturity_field` and `maturity_order` (board columns)
- `delivery.project`
- `confluence.space`
- `git.base_branch` (`main` or `development`)

`dex setup` copies `skills/dex-discovery/SKILL.md` to `.claude/skills/dex-discovery/`.

Ask the agent to `look_ideas`, fetch with Atlassian, then `record_ideas`. Dex never pulls Jira itself.
