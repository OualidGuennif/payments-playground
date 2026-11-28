---
type: Decision
title: "ADR-026: Each visitor session has its own shopper reference"
description: "Digital and styling send a shopperReference the server derives from the visitor's signed session cookie, which lasts 30 days from its minting; no request names one, a payment link carries none, and a page's first API call goes alone."
tags: [decision, security, sessions, tokenization, cookies]
status: stable
generated:
  by: claude-code/fable-5.2
  at: 2026-11-28T21:23:00Z
sources:
  - id: session
    resource: ../../packages/platform/security.ts
    title: "ensureSession: the signed value carries its minting time; SESSION_MAX_AGE_SECONDS"
  - id: reference
    resource: ../../packages/platform/shopper.ts
    title: "shopperReferenceFor: a keyed digest of the session id"
  - id: request
    resource: ../../packages/platform/base-api.ts
    title: "visitorShopperReference(context, request)"
  - id: builders
    resource: ../../apps/adyen-digital/src/server/requests.ts
    title: "requestBase: the reference on /sessions and /payments, none on /paymentLinks"
  - id: route
    resource: ../../apps/adyen-digital/src/server/routes/shopper.ts
    title: "GET /api/digital/shopper"
  - id: gate
    resource: ../../packages/ui/client.ts
    title: "firstCallAlone: a page's first API call goes alone"
---

# ADR-026: Each visitor session has its own shopper reference

**Context.** Until 2026-11-28 every Sessions, Advanced and styling call sent one
`shopperReference`, `playground-shopper-<Monday's date>`, shared by every visitor for a week. Adyen
lists stored payment methods by shopper reference, so a card one visitor saved was offered to the
next visitor in Drop-in and in the MIT panel, and the MIT route charged under whatever reference
the browser sent. The owner asked (2026-11-28) for a reference attached to the visitor's session
and made by the server, ending within 30 days: he sees the card he saved when he presses New
payment, and never another visitor's.

**Decision.**

- The signed HttpOnly cookie `adyen_session` holds `<session id>:<minting time>`. A session lasts
  30 days from its minting and is never extended: that is the cookie's `Max-Age`, and the server
  replaces a session whose signed minting time is older (`SESSION_MAX_AGE_SECONDS`). A value that
  was tampered with, signed with another secret or carries no minting time, as every session did
  before this change, gets a new session too.
- A visitor's reference is `shopper-` and 32 hexadecimal characters: the first 128 bits of
  HMAC-SHA256, under the signing secret, of `shopper-reference:<session id>`
  (`shopperReferenceFor`). Two sessions never share one, nobody can ask for a reference by naming
  it, and neither Adyen nor the inspector sees the session id.
- No request names a reference. `visitorShopperReference(context, request)` reads the session of
  the request, and digital's `/sessions` (creation and renewal), `/paymentMethods` and `/payments`
  (Advanced, API only, MIT) and styling's `/sessions` send that value. The MIT route no longer
  reads `shopperReference` from its body, and the workbench's field for it is gone.
- `/paymentLinks` sends no `shopperReference`: a link is paid by whoever opens it, and Adyen's page
  lists the stored cards of the reference a link names.
- `GET /api/digital/shopper` answers the visitor's reference, with `Cache-Control: no-store` since
  the answer differs per visitor, so the wiki's guide shows it in the `/sessions` request before a
  session exists. The guide's Drop-in lists the visitor's saved cards
  above the card form, which stays the one open (`openFirstStoredPaymentMethod: false`).
- In the browser a page's first API call goes alone, and the calls made meanwhile wait for its
  OK answer (`firstCallAlone`, used by `apiClient` and `apiFetch`); after a failure or a refusal,
  which can come before a session is made, the next call leads. The first `/api/*` answer a route gives sets
  the session cookie; the workbench sent its bootstrap call and its first `/sessions` together, so on a
  first visit each was given a session and the card was saved under the one the browser dropped.

**Not chosen.** A reference made in the browser or kept in `localStorage`: the owner ruled it out,
and a value one browser sends is a value another can send. The session id itself as the reference:
every request body shown in the inspector and the Back Office would carry it. A cookie set by the
proxy on page responses, which no API call could race: the proxy reads no configuration (its
imports are copied into the standalone build), so it cannot sign, and the server cannot check the
age of an unsigned value. An account per visitor. Deleting a visitor's tokens at Adyen when the
session ends: the server sees no end, and the tokens are TEST data.

**Consequences.** Every session from before this change is replaced on its visitor's next API
call, and the cards saved under the weekly references are listed for nobody. A cleared cookie,
another browser or another device is another visitor. A saved card stays in the TEST account as a
token after its session ends; the playground no longer reaches it, since it accepts no reference
from a request and Adyen answers 422 "PaymentDetail not found" to a token charged under another
reference (seen on TEST, 2026-11-28). The Back Office and the timeline still show every order to
every visitor, with the reference and the token id in its recorded calls: knowing them gives
nothing here. Without `SESSION_SIGNING_SECRET` the secret is random per process, so a restart ends
every session and its reference; Render generates and keeps one. The first-call rule lives in the
browser: a client that sends its first calls together gets two sessions, keeps one and loses sight
of a card saved through the other, and still reaches nobody else's.
