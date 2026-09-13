# Changelog

All notable changes to Dex. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versions follow [SemVer](https://semver.org/).

## [Unreleased]

## [0.2.0] - 2026-09-13

Runtime change: Dex now runs on Node.js 22.18 or newer and installs with npm. Bun is no longer required or supported.

### Added

- `dex forget KEY [--spec prd|trd|spec]` and the MCP `forget` tool. Removes a key from the local cache; subtasks take their claim, epics their subtasks, ideas everything under them. The CLI asks for confirmation on a TTY. Also in the interactive menu.
- MCP server on the official `@modelcontextprotocol/sdk`. Tool inputs are zod schemas (`src/schemas.ts`) shared with the CLI; tool failures return `isError` results with `{ error, message, hint }`.
- Input validation for every `record` command and for `record ideas --file`, which now fails before writing and writes in a single transaction.
- `dex config` shows resolved paths and the codebase map. `dex <command> --help` prints flags per command.
- New flags: `look subtask --key-hint`, `record idea --rank`, `record claim --note`, `record spec --page-id`.
- Error codes `INPUT_INVALID`, `FILE_MISSING`, `EPIC_UNKNOWN`, `KEY_UNKNOWN`, `CODEBASE_UNKNOWN`, `PORT_IN_USE`, `SKILL_MISSING`.
- Tests: MCP through a real SDK client, CLI as a child process, the interactive menu through injected streams, serve routes, config precedence, DB migration.

### Changed

- `dex init` is gone. `dex setup --demo` is the single bootstrap and seeds the sample board.
- `record_spec`, `record_epic`, and `record_subtask` reject unknown parents instead of storing orphans.
- Read commands (`status`, `ideas`, `board`, `look_*`) no longer write to `projects.yaml` or the database.
- Invalid `.dex/project.yaml` reports `CONFIG_INVALID` with the failing field instead of a raw validation dump.
- CLI errors always print the three-line format and exit 1. `DEX_DEBUG=1` adds stack traces.
- `dex serve`: spec links are only rendered for `http(s)` URLs, requests with a non-loopback `Host` header get 403, and the page reloads only when the board changed.
- `dex status` without a key says which idea it focused on.
- Version is read from `package.json`.
- Documentation lives in `website/` only; `docs/guides/` was removed as a duplicate.

### Removed

- Bun runtime, `bun.lock`, and Bun-specific APIs (`bun:sqlite`, `Bun.serve`, `Bun.file`, `Bun.spawn`).
- Dead modules: `process.ts`, `log.ts`, the unused `Logger`, the stale inline copy of the skill, the mascot.
- `XDG_STATE_HOME` logs directory (nothing wrote to it).

### Fixed

- SQLite `NOT NULL` errors leaking to users on malformed bulk ideas.
- Unknown spec kinds being accepted by `look spec` and `record spec`.
- Partial writes when a bulk record failed halfway.
- Stored `javascript:` URLs rendering as clickable links on the board.

## [0.1.0]

First Bun-based release: look, record, status, board, MCP over a hand-rolled JSON-RPC loop.

[Unreleased]: https://github.com/timbenniks/timbenniks-dex/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/timbenniks/timbenniks-dex/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/timbenniks/timbenniks-dex/releases/tag/v0.1.0
