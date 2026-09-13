# Contributing

```bash
npm install          # also builds dist/
npm test             # vitest
npm run typecheck
npm run lint
npm run dex -- status --json   # run src/ directly under Node
npm run docs:dev
```

`npm run check` runs typecheck, lint, and tests together. CI runs the same on Node 22 and 24.

Use `DEX_HOME` to isolate the database; the tests do this for every fixture. Keep Dex off Atlassian. Tools do operations. The skill is the manual.

Source layout: `src/cli.ts` (commands), `src/dex.ts` (the API the CLI and MCP share), `src/mcp.ts` (MCP server on the official SDK), `src/schemas.ts` (input validation shared by both), `src/db.ts` (SQLite via `node:sqlite`), `src/config.ts` (project and workspace YAML).
