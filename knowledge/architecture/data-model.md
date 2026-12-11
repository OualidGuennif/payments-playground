---
type: Architecture
title: "Data model: one SQLite file per app, twelve tables, idempotency by constraint"
description: "Where each app stores its data, the twelve tables, which unique constraints make redelivery and double clicks harmless, the per-app retention cap, profile encryption, and what the timeline view merges and shows to whom."
tags: [architecture, sqlite, storage, idempotency]
status: stable
scope: data-model
generated:
  by: claude-code/opus-5.5
  at: 2026-12-11T23:55:00Z
sources:
  - id: schema
    resource: ../../packages/platform/migrations/001_initial.sql
    title: The schema
  - id: storage
    resource: ../../packages/platform/storage.ts
    title: Repository, retention cap, timeline
  - id: profiles
    resource: ../../packages/platform/profiles.ts
    title: Profiles sealed with a browser key
---

# Data model

Each app owns one SQLite database in WAL mode
([ADR-003](../decisions/ADR-003-sqlite-single-instance.md)), opened with `bun:sqlite` on the first
request rather than when the API module loads, so `next build` workers never open it together. The
path is `DATABASE_PATH`, by default `./data/<app>.sqlite` relative to the process's working
directory: `apps/<app>/data/` for the app's dev server, the repository's `data/` when the tests import the APIs, and
`/var/data/` on Render's persistent disk.

## Tables

| Table                | Holds                                                              | Uniqueness                   |
| -------------------- | ------------------------------------------------------------------ | ---------------------------- |
| `sealed_profiles`    | Merchants' own TEST profiles: alias in clear, the rest sealed (AES-256-GCM, [ADR-024](../decisions/ADR-024-profiles-sealed-with-a-browser-key.md)) | id                           |
| `orders`             | One per checkout: flow, amount, state, paid value, expiry, link id | `reference`                  |
| `payment_sessions`   | The Adyen sessions of a Sessions order: the one in use (`created`, `renewing` while claimed), earlier ones `replaced` ([ADR-022](../decisions/ADR-022-sessions-renewal-decided-by-the-server.md)) |                              |
| `attempts`           | One per authorisation try, with PSP reference and refusal reason   |                              |
| `payment_parts`      | One per authorised PSP reference                                   | enforced in code (see below) |
| `api_calls`          | Every Checkout API request and response, redacted, with duration   |                              |
| `frontend_callbacks` | Adyen Web callbacks the workbench reported                         |                              |
| `webhooks`           | Every notification item, with its HMAC verdict                     | `dedupe_key`                 |
| `webhooks_awaiting_key` | A stored profile's items, unverified until its browser brings the key; purged with the order | `dedupe_key`        |
| `lifecycle_actions`  | Capture, cancel and refund requests                                | `idempotency_key`            |
| `audit_log`          | Session creation, profile changes, unhandled errors                |                              |
| `timeline_owners`    | The visitor session each server-minted correlation id was made for | `correlation_id`             |
| `feedback_items`     | Digital only: a feedback's topic, status and message sealed with AES-256-GCM ([ADR-037](../decisions/ADR-037-hardened-feedback-likes-and-setup-presets.md)); 500 at most | id |
| `feedback_attachments` | A feedback's screenshots: kind and sealed size; the bytes are in `<database folder>/feedback-blobs/<id>.enc` | id |
| `feedback_sends`     | One row per accepted feedback, a keyed digest of the sender's /64 and the time, kept a day for the send limits | |
| `app_likes`          | Digital only: the like count per app ([ADR-037](../decisions/ADR-037-hardened-feedback-likes-and-setup-presets.md)) | `app_id` |
| `like_sessions`      | One row per session that liked, known by `sha256:` and the SHA-256 of its id, never the id | `session_hash` |
| `like_clients`       | One row per new like, a keyed digest of the client's /64 and the time, kept a day for the limit of five | |

`feedback.ts` creates the three feedback tables when the store opens, digital's `server/likes.ts`
the three like tables, as `analytics.ts` and
`console-auth.ts` do theirs ([ADR-036](../decisions/ADR-036-privacy-first-analytics-and-console.md)).

`dedupe_key` (`pspReference:originalReference:eventCode:success`) and `idempotency_key` make a
redelivered webhook and a double-clicked action harmless by construction; an item that failed its
HMAC gets the key with `:unverified` added, so a forged copy posted first never shadows Adyen's
signed one, which the ledger reads (`storage.test.ts`). `payment_parts` has no
constraint, so `recordPaymentPart` returns the existing row for the same order, PSP reference and
state.

## Retention

Each app keeps its 70 most recently updated orders; older ones are purged on the next order
creation, with their attempts, parts and sessions (cascade). `api_calls`, `frontend_callbacks` and
`audit_log` keep the rows of every retained order, its newest 50 (`MAX_LOG_ROWS_PER_ORDER`), and
the newest 5,000 others (`MAX_LOG_ROWS`); `timeline_owners` keeps the owner of every retained order
and the newest 5,000 others. So a flood under other ids never erases the timeline of an order its
visitor still has. `webhooks` keeps its newest 5,000 unsigned rows; signed webhooks stay, since the
ledger reads them. It is a playground:
nothing here is a record of anything.

## The timeline

`timeline(correlationId)` merges API calls (with their method and endpoint), frontend callbacks,
webhooks and lifecycle actions for one correlation id, oldest first. The inspector polls it every
2.5 s while open; the Back Office shows it per order. The Advanced flow mints one correlation id for
`/paymentMethods` and another for the order created by `/payments`, so the inspector polls and
merges both.

The id of a new order, and an id the server mints for `/paymentMethods` or a gift card balance, is
claimed for the visitor session that asked for it; an id a request body names is never claimed. That
session reads the id's timeline in full. Anyone else, and everyone for an id with no claim, gets
every key but only shared values (amounts, result codes, references, method types); the rest reads
`[redacted]`. A Back Office modification's reason follows the same rule. Orders made before this
rule have no claim, so their payloads read redacted for everyone: a one-time loss, kept so that no
past visitor gets a claim they did not make.

## Profiles

The default profile comes from environment variables only and cannot be deleted. A profile added in
Settings is sealed under a key derived from two halves: a random key only the saving browser holds
(HttpOnly cookie) and `PROFILE_ENCRYPTION_KEY`, or, locally, a key file generated next to the
database. The server key is required on a hosted deployment; the browser key is never stored, so
the database and the environment together open nothing. Rotating the server key, or losing the
cookie, means recreating the profile. Rows older than the cookie's 400 days are removed when a
profile is saved, and the old `profiles` table (sealed under the server key alone) is dropped at
start.
