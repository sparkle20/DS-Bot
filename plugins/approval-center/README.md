# Approval Center

P1 prototype of a revocable, item-by-item approval queue for DS Bot. A Bot submits a batch; the user reviews each item in a right-sidebar page; the Bot reads the structured decisions back with `approval_show`.

This package is intentionally standalone. It does **not** integrate with the Inbox or the group Approval Island, and it is not installed in a live profile by this branch.

## What is included

- Five Bot tools: `approval_submit`, `approval_revise`, `approval_clarify`, `approval_cancel`, `approval_show`.
- A Host-side SQLite store (`node:sqlite`, no external database).
- An authenticated same-origin JSON API under `/approval-center/api`.
- A right-sidebar page registered through the public `sidebarRightTabs` and `slots` APIs.
- Per-item decisions: approve, reject, or request changes with a required comment.
- `expectedRevision` and `payloadHash` checks on every decision.
- Idempotent MR submission retries, keyed by origin and each item's `mrn` / `headSha`.
- Explicit retryable `database_busy` errors when SQLite lock waits time out.
- Unit tests and a seven-check smoke script.

The page is a review surface only. It does not execute the approved action; execution remains the Bot's responsibility after it reads the decision.

## Quick start

```sh
cd plugins/approval-center
npm ci
npm test
npm run lint
npm run smoke
```

`npm run smoke` starts an ephemeral HTTP server and SQLite database under `/tmp`; it does not touch a DSH profile or the live database.

## Install

See [docs/INSTALL.md](docs/INSTALL.md). Installation modifies a DSH profile and executes Host code, so it needs the user's explicit approval and Full access. This prototype must not be installed into the live profile as part of development.

## Data

By default the database is `$DSH_HOME/plugin-data/approval-center/approvals.db`. The plugin config accepts `dataDir` to override the directory. The database uses WAL mode and `BEGIN IMMEDIATE` for decisions.

## Design notes

See [docs/DETAIL.md](docs/DETAIL.md) for the state machine, API contract, security model, and acceptance matrix.
