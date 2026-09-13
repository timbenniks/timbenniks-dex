# Prerequisites

- [Node.js](https://nodejs.org) 22.18 or newer (SQLite ships with Node, no native build)
- `git`

For a live board you also want a local coding agent (Claude Code or Codex) with its own Atlassian connection, plus Dex on MCP:

```bash
claude mcp add dex -- dex mcp
# or, without npm link:
claude mcp add dex -- node /path/to/timbenniks-dex/dist/cli.js mcp
```

Dex does not need `acli` or a Confluence token. The harness does.
