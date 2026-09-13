# Configuration

`dex setup` writes this repo's `.dex/project.yaml` and a shared workspace playbook (JQL, delivery, Confluence, codebase map).

```yaml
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

Each codebase lists the Jira field values that mark its tickets (`labels: [api]`). It can also set its own delivery Jira project and Confluence space. Subtasks store those ids. `status` in this checkout only recommends work tagged for this codebase. `look_spec` / `look_epic` use this repo's destinations.

Templates live in `.dex/templates/prd.md` and `trd.md`. The skill lives in `.claude/skills/dex-discovery/SKILL.md`.
