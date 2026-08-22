# Dex documentation site

VitePress site for Dex. Public docs: what Dex is, prerequisites, install, getting started, concepts, TUI, agents, and reference.

## Develop

```bash
cd website
bun install
bun run dev
```

Opens at [http://localhost:5173](http://localhost:5173).

## Build

```bash
bun run build
bun run preview
```

Output: `website/.vitepress/dist`.

From the Dex repository root (after `cd website && bun install` or `npm install`):

```bash
npm run docs:dev
npm run docs:build
```
