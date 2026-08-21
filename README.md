# timbenniks-dex

**Local-first AI engineering orchestration TUI.**

`dex` is a terminal UI for orchestrating AI engineering "runs" — tasks that move
through a fixed lifecycle (`queued → running → done`) handled by a named agent
role (`planner`, `coder`, `reviewer`, `tester`). All state is local-first: it
lives in a single JSON file, so there is no server or account to set up.

## Requirements

- Node.js >= 18 (the repo is developed against Node 22)

## Getting started

```bash
npm ci        # install dependencies
npm test      # run the test suite
npm run build # bundle the CLI to dist/
```

## Usage

Run the interactive TUI:

```bash
npm run dev        # from source, via tsx
# or, after building:
npm run build && npm start
```

TUI keybindings: `↑/↓` move · `n` new run · `space`/`↵` advance · `x` delete ·
`r` reload · `q` quit.

The same operations are available as non-interactive subcommands (handy for
scripting and CI):

```bash
dex add "Refactor auth module" --agent coder
dex list
dex advance <id>
dex remove <id>
```

During development you can run the subcommands straight from source:

```bash
npm run dev -- add "Refactor auth module" --agent coder
npm run dev -- list
```

## Data location

State is stored at `$XDG_DATA_HOME/timbenniks-dex/store.json` (falling back to
`~/.local/share/timbenniks-dex/store.json`). Set `DEX_HOME` to point at a
different directory — useful for isolated or project-scoped state.

## Development scripts

| Script              | Purpose                                  |
| ------------------- | ---------------------------------------- |
| `npm run dev`       | Run the CLI/TUI from source with `tsx`   |
| `npm run build`     | Bundle the CLI to `dist/` with `tsup`    |
| `npm start`         | Run the bundled CLI                      |
| `npm run typecheck` | Type-check with `tsc --noEmit`           |
| `npm test`          | Run the test suite with `vitest`         |
