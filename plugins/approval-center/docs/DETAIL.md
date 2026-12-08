# Approval Center — P1 design and verification

## Goal

Give a Bot a way to put a small set of proposed actions in front of the user, let the user decide each item independently, and give the Bot a structured, auditable result. A decision is never an execution: the page records the user's choice, and the Bot decides what to do next.

## Scope

In scope:

- 1–20 items per batch;
- per-item approve / reject / request changes;
- a required comment for request changes;
- revision and payload-hash checks;
- SQLite persistence across restarts;
- a right-sidebar list page;
- five Bot tools for submitting, revising, clarifying, cancelling, and reading.

Out of scope for P1:

- Inbox and group Approval Island integration (P2 upstream extension points);
- batch-level approve-all;
- executing approved actions;
- automatic Bot wake-up;
- cross-Bot aggregation.

## Components

| File | Responsibility |
| --- | --- |
| `index.js` | Host entry; imports `defineTool` and exports `inject`/`apply`. |
| `src/plugin.js` | Wires the store, tools, and authenticated HTTP route into Cordis. |
| `src/store.js` | SQLite schema, validation, state machine, revisions, payload hashes, audit events. |
| `src/tools.js` | The five Bot-facing tools. There is deliberately no `approval_decide` tool. |
| `src/http.js` | Same-origin JSON API for the page: health, snapshot, decide. |
| `client.js` | Browser bundle: registers the sidebar tab and renders the review page. |
| `test/` | Store, HTTP, plugin-registration, and manifest tests. |
| `scripts/smoke.mjs` | Six acceptance checks over the real HTTP handler and SQLite file. |
| `docs/INSTALL.md` | Installation and user-approval requirements. |

The page uses the public `sidebarRightTabs` and `slots` APIs. It is not a Host-served HTML page and does not use an iframe. The Host owns the authoritative state; the browser polls a read-only snapshot and posts decisions.

Actionable batches open by default. For MR authorization payloads, the page places `mrn`, the complete `headSha`, `ciRunId` / `ciVerdict`, `testerVerdict`, and `evidenceRef` directly before the decision controls. HTTP(S) evidence references become external links with opener isolation; other references remain plain text. The complete `payloadHash` remains available in the payload details. Generic approvals without these fields keep the original layout.

## Data model

SQLite tables:

- `batches`: id, schema version, title, description, revision, mode, status, origin (`bot_id`, `room_id`, `work_id`, `session_id`), timestamps.
- `items`: id, batch id, position, title, summary, risk, payload hash, payload JSON, status, decision, comment, decision timestamp, decision actor.
- `events`: append-only audit rows for submit, revise, clarify, cancel, and decision, with revision, actor JSON, and data JSON.

`payloadHash` is SHA-256 over canonical JSON of `{ title, summary, risk, payload }`. Canonical JSON sorts object keys recursively. A decision sends the hash the user saw; if the stored hash differs, the decision fails with `stale_payload`.

The payload is limited to 32 KiB; request bodies are limited to 64 KiB. Secrets should not be put in a payload.

## State machine

Item statuses: `pending`, `approved`, `rejected`, `changes_requested`.

Batch statuses: `pending`, `changes_requested`, `approved`, `rejected`, `cancelled`.

Rules:

- Every successful decision increments the batch revision.
- Any `changes_requested` item makes the batch `changes_requested`.
- All items approved makes the batch `approved`.
- All items decided with at least one rejection makes the batch `rejected`.
- A terminal batch (`approved`, `rejected`, `cancelled`) cannot be decided or revised.
- An already decided item cannot be decided again.
- `changes_requested` requires a non-empty comment.
- `revise` only accepts `pending` or `changes_requested` items; it resets those items to `pending` and increments the revision.
- `cancel` requires a reason and closes a non-terminal batch.

Every decision is checked in this order: batch exists, revision matches, batch is open, item exists, item is pending, payload hash matches. The check and the write happen inside `BEGIN IMMEDIATE`.

## Bot tools

- `approval_submit`: title, optional summary, 1–20 items, optional origin ids. Returns batch id, revision, status, item ids, and payload hashes.
- `approval_revise`: batch id, expected revision, full replacement content for selected items.
- `approval_clarify`: batch id, optional item id, question. Adds an event; it is not a decision.
- `approval_cancel`: batch id, expected revision, reason.
- `approval_show`: batch id or recent list; returns decisions, revisions, hashes, and events.

There is no Bot tool that records a user decision. A Bot cannot approve its own request.

## HTTP API

All routes are under `/approval-center/api` and are wrapped by `ctx.connection.requestRejection(req)`. A missing or invalid browser authentication gets 401/403 before the handler runs. This rejection mechanism has been verified by source inspection and unit tests; the end-to-end unauthenticated `curl` response remains to be recorded after installation into a real profile.

- `GET /health` → `{ ok: true, schemaVersion: 1 }`.
- `GET /snapshot?limit=50` → recent batches with items and events.
- `GET /snapshot?batchId=...` → one batch.
- `POST /decide` → JSON body with `batchId`, `itemId`, `decision`, `comment`, `expectedRevision`, `expectedPayloadHash`.

Error mapping:

| Code | HTTP |
| --- | --- |
| `not_found` | 404 |
| `comment_required` | 422 |
| `too_large` | 413 |
| `stale`, `stale_payload`, `already_decided`, `batch_closed` | 409 |
| `invalid` | 400 |
| unexpected | 500 |

Unexpected errors are logged to stderr only; response bodies do not include internals.

## Security and concurrency

- The decision path exists only in the authenticated same-origin HTTP handler. It is not registered as a model tool.
- The page sends the revision and payload hash it displayed. A stale window cannot overwrite a newer decision.
- `BEGIN IMMEDIATE` serializes the revision check and write. Two simultaneous decisions at the same revision produce one success and one `stale`.
- The sidebar page uses design tokens (`--dsw-alias-*`) and the public slot API; it does not import another Harness client package at runtime.
- Runtime logs use `console.error` (stderr). The lint script rejects `console.log` in runtime files.

## Verification

`npm test` covers:

- submission and payload hashes;
- three independent decisions and the structured receipt;
- simultaneous decisions;
- restart persistence;
- empty comment rejection;
- revision invalidation;
- approved-item immutability;
- terminal batches;
- cancel and clarify;
- payload mismatch;
- HTTP status mapping and malformed requests;
- plugin registration, route prefix, and authentication rejection;
- manifest and client-bundle static checks;
- rendered MR identity, complete head SHA, CI/Tester verdicts, evidence-link safety, and default batch expansion.

`npm run smoke` runs the six acceptance checks:

1. submit a 3-item batch, decide each through HTTP, and read the structured result with `approval_show`;
2. two simultaneous decisions at revision 1: one success, one `stale`;
3. empty request-changes comment: `comment_required`;
4. after revise, the old revision is `stale` and the new revision is accepted;
5. an already approved item cannot be changed;
6. a pending batch survives the parent process closing its server and store, followed by an independent Node.js process reopening the same database.

The browser page itself is not driven by a browser automation tool in this environment. The client bundle is syntax-checked and rendered with a small React test double to verify field order, links, and expansion; visual behavior must be checked once in a real DSH Web session after the updated plugin is installed.
