# Contributing

Dex is a Bun TypeScript package. The product is the TUI and CLI under `src/`. This VitePress site lives in `website/`.

## Product

From the repo root:

```bash
bun install
bun test
bun run typecheck
bun run lint
```

Isolate Dex's database from your real home:

```bash
export DEX_HOME=/tmp/dex-dev
export DEX_NO_TUI=1
export DEX_YES=1
bun src/cli.ts init --demo --yes
```

In-repo markdown for GitHub browsing: [`docs/guides`](https://github.com/timbenniks/timbenniks-dex/tree/main/docs/guides). Implementation history: [`docs/phases`](https://github.com/timbenniks/timbenniks-dex/tree/main/docs/phases).

## Documentation site

```bash
cd website
bun install
bun run dev
```

```bash
bun run build      # .vitepress/dist
bun run preview
```

From the Dex repo root (installs website deps automatically):

```bash
npm run docs:dev      # or: bun run docs:dev
npm run docs:build
```

Edit Markdown under `website/`. Config is `website/.vitepress/config.ts`. Please keep command names, YAML keys, and permission behavior matching `src/` — do not document v1.5 features (notifications, metrics product, natural-language shell).

## License

MIT.
