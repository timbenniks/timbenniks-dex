# Phase: admin editing in `dex serve`

Status: planned, not started. Decided 2026-09-13.

## Goal

Let a human edit the local cache from the browser the way an admin would: fix a typo in an idea, move a subtask to another epic, clear a stale claim, attach a codebase, delete a mistaken record. Today the only write paths are the CLI, MCP, and `dex forget`.

## Decisions

- **Typed forms, not a raw cell editor.** Every write goes through the same `Dex` methods and `src/schemas.ts` zod schemas that MCP uses. Parents must exist, spec kinds are validated, subtasks get a branch. A read-only raw table viewer is fine for inspection; raw editing is out of scope.
- **Opt-in.** `dex serve --admin`. Without the flag the board stays exactly as it is: read-only, no POST routes registered at all.
- **Gate every write.** A per-run CSRF token (random, generated at startup) is embedded in every form as a hidden field and checked on every POST. The `Origin` header, when present, must be `http://127.0.0.1:<port>` or `http://localhost:<port>`. The existing `Host` check stays. Requests failing any check get 403 and nothing runs.
- **No framework, no build step.** Server-rendered HTML from `src/serve.ts`, `application/x-www-form-urlencoded` POSTs, redirect back to the board after a write (303). Same styling as the current board.

## Surface

| Route | Method | Does |
| --- | --- | --- |
| `/admin` | GET | Table of contents: counts per entity, link to each list |
| `/admin/ideas`, `/admin/epics`, `/admin/subtasks`, `/admin/specs`, `/admin/claims`, `/admin/codebases` | GET | List with edit links and a "new" form |
| `/admin/<entity>/<key>` | GET | Edit form pre-filled from the DB |
| `/admin/<entity>` | POST | Create or update through `Dex.record*` |
| `/admin/<entity>/<key>/delete` | POST | `Dex.forget` (idea, epic, subtask) or `deleteSpec`, `clearClaim` |
| `/admin/meta` | GET/POST | `lastIngestAt` and any other meta key |
| `/admin/raw/<table>` | GET | Read-only dump of any table in the SQLite file, for inspection |

Field-level rules come from `schemas.ts`. Validation errors render back into the form with the zod issue next to the field (reuse `formatIssues`).

## Implementation notes

- Add `serveBoard(dex, port, { admin: boolean })`. Keep the read-only handler untouched; branch into an `admin.ts` handler only when the flag is set.
- Parse form bodies with `new URLSearchParams(body)`. Cap body size (64 KB is plenty).
- Codebases and DoD are multi-value: comma-separated text field, split with the existing `parseCodebases`.
- Moving a subtask to another epic is just `recordSubtask` with a new `epicKey` (the DB upsert already updates `epic_key`).
- `Dex` needs nothing new except possibly `recordCodebaseEntry` if editing the codebase map is wanted; that writes YAML, not SQLite, so consider leaving codebases read-only in the first cut.
- The board page gets an "Admin" link in the header when the flag is on.

## Tests

- Routes 404 when `--admin` is off, including POSTs.
- POST without the token, with a wrong token, or with a foreign `Origin` gets 403 and changes nothing.
- Create, edit, move (subtask to another epic), delete for each entity, asserting through `dex.db`.
- Validation error re-renders the form with the message.
- Existing `serve.test.ts` keeps passing unchanged.

## Definition of done

`dex setup --demo --yes`, `dex serve --admin`, then in the browser: rename PD-12, move MCP-102 under a new epic, clear the claim on MCP-101, delete PD-30, and see each change in `dex ideas`. Without `--admin`, `/admin` is 404.
