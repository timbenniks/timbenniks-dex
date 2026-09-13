# What is Dex?

Dex is a local CLI and MCP server for a Jira Product Discovery board.

It is not a coding agent. Claude or Codex stay in your terminal. They already have an Atlassian connection. Dex tells them where to look, remembers what they found, and offers the next options. You decide.

```text
Discovery idea → PRD/TRD → epic → subtask → branch from main
```

`dex serve` shows the cached board: maturity columns, completeness, epics, DoD, and which agent claimed which subtask.
