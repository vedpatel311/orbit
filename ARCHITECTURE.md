# Architecture

```
Browser / installed PWA ── http://localhost:8765 ── one Python process (Uvicorn, 127.0.0.1 only)
                                                      LocalGuard     host, origin, header checks
                                                      app/api        /api/v1 routes, typed schemas
                                                      app/services   business logic, transactions
                                                      SQLite (WAL) + FTS5, uploads folder
                                                      frontend/dist  the built interface
```

## Data flow: saving a page

1. The editor changes; `PageSaver` waits 700 ms and sends one `PUT` naming the version it edited.
2. `pages.save` takes the write lock and refuses with 409 if the version moved on.
3. In one transaction it stores a revision (at most one per 5 minutes), the blocks, the derived
   plain text, the search index row and the outgoing page links.
4. If the server can't be reached, or the window closes, the edit is a draft in localStorage and is
   reapplied next time. If the page changed meanwhile, the draft becomes a separate page.

## Data model (migration 0001)

`pages` (tree through `parent_id` + `position`, block JSON in `content`, derived `plain_text`,
`version`), `page_revisions`, `page_links` (explicit links only), `files` (metadata; bytes are
stored under their SHA-256), `settings` (JSON by key), `search_index` (FTS5, keyed by kind + id).

Migration 0002 adds `projects`, `milestones`, `tasks` (subtasks through `parent_id`, board order in
`position`), `task_dependencies`, `task_pages` and `project_pages`, `task_completions` (what undo
restores), `tags` and `entity_tags`, `calendar_events` and `activity`.

Dates without a time are stored as plain dates, so they never shift with the time zone. Repeats are
RRULEs from a supported subset, expanded on request in the event's own time zone, so a 9:00 meeting
stays at 9:00 across daylight saving. Completing a repeating task moves it to its next date.

Trash is a soft delete: `deleted_root_id` records which deletion trashed a page, so restoring
brings back exactly that set. Tables for later modules arrive with those modules.

## Security boundaries

- Listens on 127.0.0.1. `LocalGuard` checks Host (DNS rebinding), Origin, `Sec-Fetch-Site`, and
  requires a custom header on writes (CSRF). No CORS headers are ever sent.
- A strict CSP; page content is structured JSON rendered by React, and unsafe link schemes are
  removed when saving.
- Uploads: allowed types only, checked against file signatures, size-limited, stored by hash. User
  file names never become paths. SVG and other active types are download-only.
- Errors and logs don't include submitted content.

## Backups

A zip with an online SQLite snapshot, every referenced upload and a manifest of checksums. Each one
is verified right after writing. Restoring verifies again, then swaps folders and keeps the old data.
A backup is made automatically before any migration of existing data.

## Planned: AI and agents (Phases 3 and 4)

Ollama behind a provider interface; embeddings computed in process and stored in SQLite; background
jobs that never hold the write lock during inference; agents as bounded loops over allowlisted,
schema-validated tools, with approvals for changes. Fetched text is always data, never instructions.
