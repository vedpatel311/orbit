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
  requires a custom header on writes (CSRF). No CORS headers are ever sent. Another site, or another
  program on localhost, can't read the API through the browser either.
- A strict CSP; page content is structured JSON rendered by React, and unsafe link schemes are
  removed when saving.
- Uploads: allowed types only, checked against file signatures, size-limited, stored by hash. User
  file names never become paths. SVG and other active types are download-only.
- Errors and logs don't include submitted content; database errors are logged without their values.

## Backups

A zip with an online SQLite snapshot, every referenced upload and a manifest of checksums. Each one
is verified right after writing. Restoring verifies again, then swaps folders and keeps the old data.
A backup is made automatically before any migration of existing data.
`services/backup_schedule.py` makes the regular ones and deletes only old ones it made itself.

## Speed

`search_rows` maps each item to its row in the search index, because FTS5 can only find a row by its number
or by words. `Database.tune` lets SQLite look at the data once an hour; without that it picks slow indexes
once there are thousands of tasks. `evaluations/speed_eval.py` measures the common requests.

## Agents, automations and living pages

- **Agents** (`services/agents.py`) are bounded runs: they gather sources with a fixed set of tools that
  only read, then write. Fetched text is always data, never instructions, and links can only be ones the
  user wrote. Proposed tasks wait to be accepted. No tool runs commands or code.
- **Automations** (`services/automations.py`, `causes.py`) note a cause in the same transaction as the
  change that caused it. An action and the note that it is done are stored together, so a retry never
  repeats one. What automations and agents make starts no automation.
- **Living pages** (`services/living.py`) mark each block Orbit writes with a fingerprint of its text. A
  block that no longer matches was changed by the user and is kept.
- Two background workers do this work: one runs agents one at a time, the other keeps the clock. Neither
  holds the write lock while the model works.
- Upgrades run with link enforcement off, as SQLite advises for rebuilding tables, and are rolled back
  if they would break a link.

## Databases

`services/databases.py`: columns and views are data (JSON) in one row, records keep their values by
column id. Every value is checked against its column on the way in. A design from the model is only a list
of known column types, never code. Filtering and sorting happen in the browser (`databases/logic.ts`).

## Learning from answers

`services/learning.py` keeps each accepted or dismissed connection with a few facts about the two pages, and
fits a small logistic regression. It decides the order of suggestions only with 30 answers or more, and only
if it beats likeness alone on answers it held back. `evaluations/feedback_eval.py` measures it with a pretend
user, where the gain was small.

## Files

A file is stored under the hash of its content, so the same file is kept once. `files.step` reads new files in
the background and puts their text in the search index; Office files are unpacked with a size limit and a
parser that refuses entity tricks. A file that a page, canvas or waiting inbox item shows can't be deleted.

## Canvas

A canvas is one row with its cards and links as JSON and a version, saved as a whole after each change; a
save based on an old version is refused. Frames own nothing: a card belongs to the frame that its middle lies
in. `services/canvas_help.py` numbers the cards for the model and gets numbers back, so it can't change what
a card says. The browser lays the result out (`canvas/layout.ts`) as one step that can be undone.

