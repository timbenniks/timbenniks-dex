# Installation

Dex is a Bun TypeScript package in this repository. There is no separate npm publish yet — you run it from source.

## Clone and install

```bash
git clone https://github.com/timbenniks/timbenniks-dex.git
cd timbenniks-dex
bun install
```

## Put `dex` on your PATH

```bash
bun link
dex --help
```

`package.json` exposes `"bin": { "dex": "./src/cli.ts" }`, so `bun link` makes the `dex` command available globally for your user.

## Without linking

From the repo:

```bash
bun src/cli.ts --help
# or
bun run dex --help
```

The rest of these docs assume `dex` is on your PATH. Substitute `bun src/cli.ts` anywhere you see `dex`.

## Check the environment

```bash
dex doctor
```

Doctor prints version, Bun, git, `gh` auth, Jira, Claude, Codex, tmux, ACP, and whether a `.dex/project.yaml` exists. Missing harnesses are **warnings**, not failures.

JSON:

```bash
dex doctor --json
```

## Where Dex stores data

After the first command, Dex creates machine-local files (not in your git repo):

```text
~/.config/dex/config.yaml
~/.config/dex/projects.yaml
~/.config/dex/dex.db
~/.config/dex/secrets.json      # unused for Jira; acli owns tokens
~/.local/state/dex/logs/
~/.dex/worktrees/<project>/<task>/
```

Project config **is** in the repo, after `dex init`:

```text
.dex/project.yaml
.dex/workflow.yaml
.dex/agents/*.md
```

Override the machine-local tree with `DEX_HOME` (tests and CI should always do this):

```bash
export DEX_HOME=/tmp/dex-playground
dex doctor
dex config          # prints resolved paths
```

See [environment](/reference/environment) for the full list.

## This documentation site

From the repo:

```bash
cd website
bun install
bun run dev         # http://localhost:5173
```

Build:

```bash
bun run build
bun run preview
```

Root shortcuts (after `cd website && npm install` or `bun install`):

```bash
npm run docs:dev
npm run docs:build
```

## Next

[Getting started](/guide/getting-started) — `dex init --demo` and the MCP-482 / MCP-469 walkthrough.
