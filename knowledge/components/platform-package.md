---
type: Component
title: "packages/platform: the server-side library every app shares"
description: "Module by module, what packages/platform owns: the Adyen TEST client, configuration, profiles, SQLite storage, security and CSRF, HMAC, sanitising, the order state machine, lifecycle rules and per-market data."
status: stable
scope: component-platform
tags: [component, platform, server]
generated:
  by: claude-code/opus-5.6
  at: 2027-01-01T06:56:00Z
sources:
  - resource: ../../packages/platform
    title: "The package, its tests next to each module, and its migrations"
  - resource: ../../packages/platform/shopper.ts
    title: "shopperReferenceFor: one shopper reference per visitor session (ADR-026)"
  - resource: ../../packages/platform/adyen.ts
    title: "AdyenTestClient, AdyenRequestError and the lazy library load for Bun and Next"
  - resource: ../../packages/platform/base-api.ts
    title: "createPlatformContext, createPlatformApi (Elysia), serveSecurely, selectedSecrets"
  - resource: ../../packages/platform/storage.ts
    title: "Repository, the retention cap and the timeline"
  - resource: ../../packages/platform/state-machine.ts
    title: "mapAdyenResultCode and resolveOrder"
  - resource: ../../packages/platform/security.ts
    title: "Session and CSRF cookies, origin checks, rate limit, headers, Basic Auth"
  - resource: ../../packages/platform/profiles.ts
    title: "The env-backed default profile and profiles sealed with a browser key (ADR-024)"
  - resource: ../../packages/platform/lifecycle.ts
    title: "Per-method capabilities and actionPermissions"
  - resource: ../../packages/platform/modifications.ts
    title: "reconcile, ledgerOf and the webhook outcomes"
  - resource: ../../packages/platform/config.ts
    title: "Environment and .env loading, turbopackIgnore paths, the per-process ephemeral secret"
  - resource: ../../packages/platform/hmac.ts
    title: "Standard-notification and header HMAC verification"
  - resource: ../../packages/platform/feedback.ts
    title: "FeedbackStore: sealed messages and screenshots, the send limits and the disk quota (ADR-037)"
  - resource: ../../packages/platform/feedback-media.ts
    title: "The PNG, JPEG and HEIC checks that keep a screenshot without its metadata"
  - resource: ../../packages/platform/feedback-api.ts
    title: "Digital's feedback send and the console's feedback reader"
  - resource: ../architecture/payment-lifecycle.md
    title: "The order/attempt model the state machine implements"
  - resource: ../architecture/data-model.md
    title: "The tables storage.ts reads and writes"
  - resource: ../../apps/adyen-digital/src/server/api.ts
    title: "How the focus app builds its API on the package: createPlatformApi, then one plugin per flow from src/server/routes"
  - resource: ../../apps/adyen-digital/src/proxy.ts
    title: "Basic Auth and the CSRF cookie applied before the Next.js pages"
---

# packages/platform

## Intent

One server-side library for the Next.js playgrounds digital and styling, run by Bun: every Adyen TEST
call, the SQLite record of what was asked and answered, the HTTP security middleware, webhook HMAC
verification, and the pure functions that derive an order's state, its ledger and what may be done
next. A module belongs here when a second app could plausibly want it. The Bun app
`adyen-agentic-commerce` does not import it
([ADR-012](../decisions/ADR-012-agentic-app-on-bun-and-next.md)); the app ids are `digital` and
`styling` only since 2026-11-15. `base-api.ts` reports Next.js 16.5.3, Elysia 1.4.32, Adyen
Web 6.50.0 and `@adyen/api-library` 32.3.0 in `/api/health`.

Two boundaries are absolute.

- **Server only.** Nothing here may be imported from a client component, with two deliberate
  exceptions: `markets.ts` is pure data and is imported by the digital workbench, and
  `feedback-text.ts` (the feedback topics and message rules) by digital's feedback dialog, so
  neither may ever import anything server-side.
- **TEST only.** `adyen.ts` asserts the TEST environment on every call, and `test-only.ts` refuses a
  LIVE-looking endpoint or profile secret and a client key without Adyen's `test_` mark, never
  repeating the key (`test-only.test.ts`, and `live-address.test.ts` for each spelling of LIVE). There is no switch, flag or configuration
  that reaches LIVE ([ADR-001](../decisions/ADR-001-test-only-enforced-in-code.md)).

## Data sources

| Source                                                          | What is read                                                                                                                          | Owner       | Freshness                                                               |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ----------------------------------------------------------------------- |
| Environment, then `.env` files                                  | Adyen TEST credentials, `PORT`, `PUBLIC_ORIGIN`, `DATABASE_PATH`, `SESSION_SIGNING_SECRET`, `PROFILE_ENCRYPTION_KEY`, Basic Auth pair | operator    | `loadServerConfig()` once per process; a change needs a restart         |
| SQLite file at `DATABASE_PATH`                                  | The tables of [the data model]      (../architecture/data-model.md)                                                                  | this server | WAL; read and written per request, synchronously                        |
| Adyen TEST Checkout API v72                                     | Response JSON, opaque to this package                                                                                                 | Adyen       | per request; 45 s default timeout                                       |
| Webhook deliveries                                              | Standard notification items and raw bodies                                                                                            | Adyen       | per delivery; the default profile's `hmacKey`, a stored profile's later |
| Browser cookie `adyen_key_<appId>_<profileId>`                  | The browser half of a stored profile's sealing key, HttpOnly                                                                          | the browser | per request; never stored by the server                                 |
| `<database folder>/feedback-blobs/<uuid>.enc`                   | Digital's feedback screenshots, sealed with AES-256-GCM, mode 0600 (ADR-037)                                                          | this server | written once per screenshot; removed with its feedback                  |
| `PAYMENT_METHOD_CAPABILITIES`                                   | What Adyen supports per method, plus this account's capture setting                                                                   | this repo   | checked against Adyen's docs 2026-10-10, reviewed at most 92 days apart |
| `markets.ts`, `addresses.ts`, `shopper.ts`, `sessionContext.ts` | Country currency, locale and default amount; TEST shopper fixtures                                                                    | this repo   | static                                                                  |

`config.ts` reads `process.env` first and only then the `.env` files, strips the quotes Docker
leaves on `--env-file` values, and derives `PUBLIC_ORIGIN`, the database path and the default profile
from what it found. Its `process.cwd()` paths carry `/* turbopackIgnore: true */`, so Next's dev
server does not watch the data folder. Without `SESSION_SIGNING_SECRET` the signing secret is
random, one per app per process (kept on `globalThis` under a `Symbol.for` key, so every Next bundle
in the process signs and verifies with the same one). Profiles added at runtime are sealed with
AES-256-GCM under a key HKDF-SHA256 derives from a random key only the saving browser holds and
`PROFILE_ENCRYPTION_KEY` (locally, a key file generated next to the database), so neither the
database nor the environment opens them
([ADR-024](../decisions/ADR-024-profiles-sealed-with-a-browser-key.md)).

## Inputs

`createPlatformContext(appId: AppId)` takes `"digital"` or `"styling"` and
returns lazy `config`, `repository` and `profiles` (opened on first use, so `next build` workers
never open the database together). `createPlatformApi(context)` returns an Elysia instance with the
shared routes; each app chains its own and exports the result's type for Eden.
`serveSecurely(app, context)` is the fetch handler the route files export: the rate limit, Basic
Auth, a body cap (`REQUEST_BODY_MAX_BYTES`, 256 KiB, counted as it arrives, else 413; a compressed body 415 unread; a GET or HEAD body never read), then on `/api/*` the CSRF check and the session cookie, and the security headers on every
answer. Its third argument names upload routes, `{ [path]: { maxBytes, perHour } }`: a POST to one
of them is limited to `perHour` tries per client and must pass the CSRF check before its body is
read, then takes `maxBytes` instead of 256 KiB (digital: `/api/digital/feedback`, 18 MiB, ten an
hour). A route's own `Content-Security-Policy` that starts with `default-src 'none'` is kept over
the pages' one; since Next applies `next.config.ts` headers to API answers too, over the route's,
digital's config ends with a rule giving `ATTACHMENT_SOURCE` (`console-auth.ts`, a feedback
screenshot's path) `ATTACHMENT_POLICY`, `default-src 'none'; sandbox` (`page-headers.test.ts`). `SECURITY_HEADERS` includes the Content-Security-Policy `contentSecurityPolicy` builds
([ADR-035](../decisions/ADR-035-content-security-policy-from-adyens-list.md)): Adyen's recommended
list plus what the pages need, `'unsafe-eval'` in `next dev` only; each app's `next.config.ts`
sends the same headers on its pages (`security.test.ts` "the Content-Security-Policy"). It also
includes `Strict-Transport-Security: max-age=31536000`, one year without `includeSubDomains` or
`preload` (AEI-18; browsers ignore it over plain HTTP, so local dev is unaffected; `security.test.ts`
"every answer, refused ones too", `page-headers.test.ts`). `render.yaml` gives the static
landing the same header, live only after a Blueprint sync
([Docker and Render](../operations/docker-and-render.md#render)).

### Entry points, module by module

| Module                                            | Inputs                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `adyen.ts`                                        | `new AdyenTestClient(ProfileSecrets, httpClient?)`, then one method per endpoint: `sessions`, `paymentMethods`, `payments`, `paymentDetails`, `createPaymentLink`, `getPaymentLink`, `paymentMethodsBalance`, `createOrder`, `cancelOrder`, `capture`, `cancel`, `refund`. Payloads are `Record<string, unknown>` built per endpoint; calls that create or modify take an `idempotencyKey: string`. Query params are supported and unused since `GET /sessions` was dropped. |
| `base-api.ts`                                     | `createPlatformContext(appId)` (its `analytics` and `consoleSessions` open on first use); `createPlatformApi(context, consoleFigures?)` adds `POST /api/activity` (204, or 400 for any other body) and the console routes; `countTest(context, request)` counts a test for the visitor and never fails a payment; `visitOf(request)`; `selectedSecrets(context, request)` reads the non-secret `X-Profile-Id` header and opens that profile with the request's browser key, falling back to `default`, and returns `{ id, secrets }`; `cookiesOf(request)`.                                                                                                                                                                                                                                                          |
| `config.ts`                                       | `loadServerConfig(appId)`; `unquoteEnvValue(value)`; `restoreDevEnvFile(values, env?)`, which under `bun run dev:*` (`AEION_DEV_ENV_FILE` set by `tools/dev/bun-app.ts`) takes again as written each value of the app's `.env` that holds a `$` and that the shell did not set, since Next's hot env reload expands `$`; it does nothing unless `NODE_ENV` is `development` and the launcher named the shell's keys. Required fields: `apiKey`, `merchantAccount`, `clientKey`. A client key must start with `test_`. `consolePassword` is `CONSOLE_PASSWORD` when it has 16 characters or more, otherwise undefined and there is no console (ADR-036).                                                                                                                                                                                                                                            |
| `analytics.ts`                                    | `new Analytics(database, now?)` (ADR-036): `record(visit, activity)` for a view or a ping, `transaction(visit)` for a test, `rollover()` (folds finished days into totals, deletes their visitors, paths and salt, and totals past 730 days), `report(rangeDays)`. `parseActivity(body)` accepts `kind`, `path` and `activeSec` only; `countryFrom(cf-ipcountry)`, `isBot(userAgent)`, `normalizePath(path)` (the pathname only; a UUID segment, or one of 16 characters or more holding a digit, becomes `:id`, so a page is counted and never the record it shows). A visitor is `hmac-sha256:daily:<hex>` of the client key and the browser family under the day's salt. A day holds at most 50,000 visitors and 40 paths a visitor, and one visitor adds at most 1,000 pageviews and 300 tests to it (`analytics.test.ts`), so a looping script stays one heavy visitor. The agentic store keeps a copy, held equal by `analytics.test.ts`. |
| `console-auth.ts`, `console-api.ts`               | `ConsoleSessions(database)`: five wrong tries in 15 minutes per client, an 8-hour `pg_console` token stored as `sha256:<hex>`; `passwordMatches` compares SHA-256 digests in constant time. `consoleRoutes(context, figures?)` serves `/api/console/login`, `logout`, `status` and `analytics?range=`; `consoleRefusal(context, request, { signedIn })` answers 404 without a password, 403 for a change without `X-Console: 1` and an `Origin` that is the app's own by the CSRF check's rule (`sameOriginHost`: the public origin or the host the request came to, localhost and 127.0.0.1 being one; no `Origin` is refused), or without a sign-in. Every answer, the 404 and 403 refusals included, carries `X-Robots-Tag: noindex, nofollow` and `Cache-Control: private, no-store`; the cookie is `Secure` when the public origin is HTTPS (`console-api.test.ts`). |
| `feedback-text.ts`, `feedback-media.ts`           | (ADR-037) `FEEDBACK_TOPICS`, the nine topics, `isFeedbackTopic`, `cleanMessage` (NFC, line feeds only, C0 and C1 controls, bidirectional, zero-width and tag characters removed), `messageLength` (code points), `redactMessage` (a 13 to 19 digit run that passes Luhn, grouped or not by spaces, no-break or narrow spaces, dots or dashes, a CVC after its label, `AQE…`, `sk-…`, `gh?_…` and `Basic …` values replaced), `checkMessage` (10 to 4,000 characters). `sniffImage(bytes)` and `sanitizeImage(bytes)`: a PNG walked chunk by chunk and rebuilt with `IHDR PLTE tRNS gAMA cHRM sRGB iCCP IDAT IEND` only, a JPEG walked segment by segment without `APPn` (the ICC profile kept) and `COM`, both at most 8,192 px a side and 40 million pixels with nothing after their end; a HEIC/HEIF with a HEIF major brand (no `avif` among the others), top-level boxes that cover the file exactly and no `<svg`, `<script` or `<!doctype` kept as it is; anything else a `MediaError`. |
| `feedback.ts`, `feedback-api.ts`                  | `new FeedbackStore({ database, blobDir, masterKey, now? })`: `refusalFor(client)`, `submit({ client, topic, text, images })`, `list({ topic?, status? })`, `usage()`, `countNew()`, `setStatus(id, status)`, `delete(id)`, `attachment(id, attachmentId)`. The key is HKDF-SHA-256 of `PROFILE_ENCRYPTION_KEY` (`resolveEncryptionKey`) with info `feedback-at-rest-v1`; a second key, `feedback-client-v1`, tags a sender as `hmac-sha256:feedback-client-v1:<hex>` of its /64 in `feedback_sends`, kept a day. A message is stored `aes-256-gcm:feedback-at-rest-v1:<base64 iv, ciphertext, tag>` and a screenshot as the same bytes in its file, each with associated data naming its row and a 16-byte tag whose length both the sealing and the opening pin, as defence in depth (Bun and Node default to 16 bytes already). `feedbackRoutes(store)` serves `POST /api/digital/feedback` (multipart: `topic`, `message`, `website` the honeypot, `dwellMs`, up to four `screenshots`); `feedbackConsoleRoutes(context, store)` serves `GET /api/console/feedback?topic=&status=`, `PATCH /api/console/feedback/:id` (`{status}`: new, reviewed, archived), `DELETE /api/console/feedback/:id` and `GET /api/console/feedback/:id/attachments/:attachmentId[?download=1]`. |
| `profiles.ts`                                     | `ProfileStore.save(label, secrets)` returns `{ profile, key }`; `listFor(keys)`, `getSecrets(id, keys)`, `getPublic(id, keys)`, `exists(id)`, `delete(id, keys)`, where `keys` maps a profile id to the browser key a request carried. A label is trimmed to 2–80 characters; a profile needs `apiKey`, `merchantAccount`, a `test_` `clientKey` and a hexadecimal `hmacKey`, and only those four are sealed. `PROFILE_KEY_MAX_AGE_SECONDS` is 400 days.                                                                  |
| `storage.ts`, `migrations.ts`, `migrations/`      | `Repository(path)` (`":memory:"` allowed) and its methods: order, session, attempt, payment part, API call, callback, webhook, action, audit and timeline writers, plus the matching readers. For a session renewal: `latestSession(orderId)`, `claimSession(id, from, to)` (true only for the request that moved it), `sessionRefusals(orderId, adyenSessionId)` (HMAC-valid refused AUTHORISATION webhooks filed under that order and naming the session in `additionalData.checkoutSessionId`, once per PSP reference) and `orderMetadata(id)`. For a stored profile's webhooks: `awaitProfileKey(input)` (false at 200 waiting), `awaitingWebhooks(profileId)`, `settleAwaitingWebhook(id, apply)` (takes the item and applies it in one transaction: true once; a throw puts it back) and `forgetAwaitingWebhooks(profileId)`. |
| `security.ts`                                     | `ensureSession(request, jar, signingSecret)`; `ensureCsrfToken(request, jar)` (also used by each app's proxy on page responses). Request cookies `adyen_session`, `adyen_csrf`, `adyen_profile_<appId>`, `adyen_key_<appId>_<profileId>` (`readProfileKeys(jar, appId)` reads ten at most, `MAX_PROFILES_PER_BROWSER`; `writeProfileKey`, `forgetProfileKey`); headers `X-CSRF-Token`, `Origin`, `CF-Connecting-IP`, `X-Forwarded-For`, `Authorization`. `clientAddress(request, remoteAddress?)`, also `shopperIp`; `rateLimiter(maxRequests = 120, windowMs = 60_000)`, keyed by it; `basicAuthChallenge(request, now?)` reads `PLAYGROUND_BASIC_AUTH_USER` and `PLAYGROUND_BASIC_AUTH_PASSWORD` and counts wrong ones per `clientKey` (the address, or its IPv6 /64).                                                                                                             |
| `hmac.ts`                                         | `standardWebhookSigningString(item)`, `calculateStandardHmac(item, keyHex)`, `verifyStandardHmac(item, keyHex?)`, `verifyHeaderHmac(rawBody, signature, keyHex?)`. Keys are hex; signatures are Base64.                                                                                                                                                                                                                                                                                                          |
| `sanitize.ts`                                     | `sanitize(value)` (strings cut at 32 KiB, nesting at depth 16), `mask(value)`, `rejectRawCardData(value)`.                                                                                                                                                                                                                                                                                                                                                                                                       |
| `state-machine.ts`                                | `mapAdyenResultCode(resultCode)` and `resolveOrder(input, now = new Date())`, both below.                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `lifecycle.ts`, `payment-methods.ts`              | `PAYMENT_METHOD_CAPABILITIES`, `capabilitiesFor(method)`, `lifecycleSourceAttempt(attempts)`, `emptyLedger(authorised)`, `actionPermissions(state, paymentMethod, ledger)`; `PAYMENT_METHOD_RULES` holds the editable defaults.                                                                                                                                                                                                                                                                                  |
| `markets.ts`                                      | A country code; returns its currency, locale, a presentable default amount and the zero-decimal currency set. Shared with the styling app.                                                                                                                                                                                                                                                                                                                                                                       |
| `addresses.ts`, `shopper.ts`, `sessionContext.ts` | TEST shopper data per market: address pairs, `shopperReferenceFor(signingSecret, sessionId)`, the dummy email, line items, risk fields, card-funding splits.                                                                                                                                                                                                                                                                                                                                                                      |
| `test-only.ts`                                    | `assertTestOnly(input)`, `profileIsTestOnly(secrets)`, `isTestClientKey(value)`.                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `types.ts`                                        | The shared types: `AppId`, `Amount`, `OrderState`, `AttemptState`, `OrderAggregate`, `SessionState`, `PaymentSessionAggregate`, `AttemptAggregate`, `TimelineEntry`, `PublicProfile`, `ProfileSecrets`, `LifecycleCapabilities`, `ActionPermissions`, `Modification*`, `Ledger`.                                                                                                                                                                                                                                                                            |

### `resolveOrder` input

```text
currentState         OrderState: open | payment_pending | partially_paid | paid | cancelled | expired | failed
totalValue           integer, minor units
expiresAt?           ISO 8601 timestamp
linkStatus?          active | expired | completed | paymentPending
orderClosedWebhook?  { success: boolean }
modificationWebhook? { kind: "capture" | "cancel"; success: boolean }
attempts[]           { id, state: AttemptState, value: minor units, pspReference? }
```

`reconcile(requests: ModificationRequest[], events: ModificationEvent[])` takes this playground's
`lifecycle_actions` rows and the HMAC-valid modification webhooks of one order.
`ledgerOf(authorised, modifications)` takes the minor-unit authorised total and that reconciled
list. `actionPermissions` takes the order state, the Adyen payment method name and the ledger.

`shopperReference` is each visitor's own
([ADR-026](../decisions/ADR-026-shopper-reference-per-visitor-session.md)):
`visitorShopperReference(context, request)` takes the session of the request (`ensureSession` on
the request's shared jar) and returns `shopperReferenceFor(signingSecret, sessionId)`, `shopper-`
and the first 128 bits, in hexadecimal, of HMAC-SHA256 over `shopper-reference:<session id>`. No
route reads a reference from a body. The signed `adyen_session` value is `<id>:<minting time, ms>`;
a session lasts `SESSION_MAX_AGE_SECONDS` (30 days) from its minting, as the cookie's `Max-Age` and
as the age past which `ensureSession(request, jar, signingSecret, now?)` replaces it, so a
visitor's stored cards stay listed for 30 days at most, and for that visitor alone.

## Outputs

- **Adyen client.** The parsed response as `unknown`, or an `AdyenRequestError` carrying
  `statusCode` and optional `errorCode`. An HTTP rejection keeps Adyen's status and message; a
  rejection with no status anywhere becomes 400; a socket failure becomes 502 with
  `Adyen TEST connection failed: …`, so "Adyen refused this" stays distinguishable from "Adyen was
  not reachable".
- **`mapAdyenResultCode`.** `Authorised` → `authorised`; `Received`, `Pending`, `PresentToShopper`,
  `RedirectShopper`, `IdentifyShopper` and `ChallengeShopper` → `pending`; `Refused` → `refused`;
  `Cancelled` → `cancelled`; `Error` → `error`; anything unknown → `created`.
- **`resolveOrder`.** `{ state, paidValue, terminal, reason }`, derived in this order: a settled
  `paid`/`cancelled` stays as it is; a successful CAPTURE gives `paid`, a successful CANCELLATION
  `cancelled`; `ORDER_CLOSED` gives `paid`/`cancelled` by `success`; a completed link with the full
  amount authorised gives `paid`; a passed link or order expiry gives `expired`; some but not all of
  the amount gives `partially_paid`; full amount or any pending attempt gives `payment_pending`;
  otherwise `open`. A refusal never closes an order. Authorised amounts are summed once per PSP
  reference.
- **`actionPermissions`.** `{ capture, cancel, refund }`, each
  `{ allowed, reason, waiting?, maxValue?, partial? }` with `maxValue` in minor units. A request
  Adyen answered `received` reports `waiting` and blocks another of its kind until its webhook
  arrives; a method captured on authorisation reports nothing to capture or cancel and is refunded
  instead.
- **`reconcile` / `ledgerOf`.** The modifications with `status` `pending`, `succeeded`, `failed`,
  `reversed` or `rejected`, and the ledger as minor units: `authorised`, `captured`,
  `capturePending`, `refunded`, `refundPending`, `cancelled`, `cancelPending`.
- **Repository.** Aggregates (`OrderAggregate`, `AttemptAggregate`, `TimelineEntry`), row ids, and
  `{ id, duplicate }` for webhook and action inserts. `timeline(correlationId)` merges API calls,
  frontend callbacks, webhooks and actions oldest first.
- **Profiles.** `PublicProfile` never carries secrets; `getSecrets` returns a copy of the default
  profile's secrets or the stored ones the request's browser key opens. A stored profile that key
  does not open, or that no key names, is neither listed nor used: for that browser it does not
  exist.
- **Shared routes.** `/api/health` and `/healthz`; `/api/bootstrap` (session, profile choice,
  publishable `test_` client key, origin, webhook URL, whether an HMAC key exists; no secret key,
  `first-answer.test.ts`);
  `/api/profiles` (list for this browser; create 201, which sets the key cookie and makes the
  profile the one in use; preferred 404 on a profile this browser cannot open; delete 404 likewise,
  and at once, unaudited, for an id that is no UUID; else the key cookie expires, its waiting
  webhooks go and one `profile.delete` audit row is written, never for a miss);
  `/api/callbacks` (400 without a `correlationId` of ≤ 100 safe characters and an event `name` of ≤ 64, 413 past 16 KiB of sanitized payload, counted in bytes, 404 unless the requesting session made the id, `visitorMade`, else 201; F11, F15);
  `/api/timeline/:correlationId` (in full only for the visitor session `timeline_owners` names as
  the id's maker, `visitorMade`; anyone else gets `withoutVisitorData` payloads).

### Refusals

| Refusal                                                      | Answer                                                           |
| ------------------------------------------------------------ | ---------------------------------------------------------------- |
| Mutating `/api/*` without matching CSRF cookie and header    | 403 `CSRF validation failed.`                                    |
| Mutating `/api/*` with a foreign `Origin`                    | 403 `Cross-origin request rejected.`                             |
| More than 120 requests a minute for one client and path (a path segment over 64 characters counts as one) | 429 `Rate limit exceeded.` with `Retry-After` |
| More than 6,000 requests a minute for one client over all its paths (an IPv6 /64 is one client, for both limits) | 429 `Rate limit exceeded.` with `Retry-After` |
| Missing or wrong Basic Auth credentials, any path but health | 401 with `WWW-Authenticate: Basic realm="Adyen TEST Playground"` |
| Ten wrong Basic Auth passwords from one client (an IPv6 /64 is one) in fifteen minutes | 429 `Too many tries` with `Retry-After` until the window ends, the right password included |
| A LIVE-looking endpoint or secret, or a client key not marked `test_` | `Error`, before any request leaves the process          |
| `PROFILE_ENCRYPTION_KEY` absent on a hosted deployment       | `Error` when a custom profile is saved                           |
| Deleting the environment-backed default profile              | `Error`                                                          |
| A label shorter than two characters                          | `Error`                                                          |
| A profile without the four values, a `test_` client key or a hex HMAC key | `Error`                                             |
| An eleventh profile for one browser                          | 409                                                              |
| An unhandled route error                                     | 500 `{ error, correlationId }`, written to `audit_log`           |
| A feedback: a 4th send in an hour or a 7th in a day from one client, or the 31st of the day in all | 429 with `Retry-After`, before the form is read |
| A feedback past 500 entries or 150 MiB of sealed screenshots | 507 `Feedback is full for now.`; nothing is written              |
| A feedback form that is not multipart                        | 415                                                              |
| A feedback with a filled honeypot, under 2 s of dwell, an unknown or repeated field, a topic off the list, a message out of 10 to 4,000 characters, a fifth file, or a file that is no PNG, JPEG or HEIC | 400 with the reason |
| A feedback screenshot over 4 MiB, or a feedback body over 18 MiB | 413                                                          |
| A feedback that cannot be sealed (no key)                    | 503; nothing is stored in the clear                              |

## Invariants

1. Every Adyen call goes to the TEST host with `environment: TEST` and the profile's API key —
   `packages/platform/adyen.test.ts` "sessions uses the exact Checkout v72 TEST endpoint and TEST
   credentials".
2. An HTTP rejection keeps Adyen's status and message; a socket failure is a 502, not a 500 —
   `packages/platform/adyen.test.ts` "Adyen HTTP errors preserve the upstream status and safe
   message" and "a transport failure is reported as a connection error, not a 500".
3. A refusal never closes a still-valid order, partial tender stays open, and a settled order is
   never reopened — `packages/platform/state-machine.test.ts` "a refused attempt never closes a
   still-valid order", "partial tender remains open for the balance", "a later webhook never reopens
   a settled order".
4. One authorised PSP reference is counted once — `packages/platform/state-machine.test.ts`
   "duplicate authorised PSP references are counted once".
5. `ORDER_CLOSED`, a CAPTURE, a CANCELLATION and link expiry settle an order exactly as stated above
   — `packages/platform/state-machine.test.ts` "ORDER_CLOSED is authoritative for partial payment
   orders", "a successful CAPTURE webhook settles the order as paid", "a failed CAPTURE webhook
   leaves the authorisation where it was", "a successful CANCELLATION webhook cancels the order",
   "effective link expiration closes the order".
6. A received modification stays pending until its webhook; a later failure overturns a success; an
   event this server never asked for still counts — `packages/platform/modifications.test.ts` "a
   received capture is pending until its webhook, then settled by it", "a refused capture and a
   later CAPTURE_FAILED leave nothing captured", "a capture made in the Customer Area still counts,
   from its webhook", "an old request without its PSP reference takes the next event of its kind".
7. A pending request blocks another of its kind, and capture, cancel and refund follow the ledger
   and the method's capabilities — `packages/platform/lifecycle.test.ts` "a received capture blocks
   the next one until its webhook arrives", "Alma and Oney take one partial capture at most", "ANCV
   is refunded once and in full", "methods without separate capture are refunded, never captured or
   cancelled", "PayPal supports separate capture but this account captures it on authorisation".
8. Actions target the latest authorised attempt, never a later refusal —
   `packages/platform/lifecycle.test.ts` "lifecycle actions target the latest authorised attempt,
   not a later refusal".
9. The capability table is re-checked against Adyen's docs at most 92 days after
   `CAPABILITIES_REVIEWED_ON` — `packages/platform/lifecycle.test.ts` "the capability table was
   checked against Adyen's docs within three months".
10. HMAC verification follows the standard notification string, escapes colons and backslashes,
    matches the RFC 4231 vector and rejects any mutation — `packages/platform/hmac.test.ts` the
    three tests in that file.
11. CSRF is a double submit with a same-host Origin check, and a rejected mutation issues no
    cookies, so it cannot replace the token a concurrent bootstrap just set —
    `packages/platform/security.test.ts` "CSRF still rejects a cross-origin POST that carries a
    valid token" and "a rejected POST issues no cookies, so it cannot replace bootstrap's CSRF
    token".
12. Basic Auth, when configured, challenges every path except `/healthz` and `/api/health`; ten
    wrong passwords from one client in fifteen minutes refuse it unread, and the API counts a
    request without the password against the rate limit (F47) —
    `packages/platform/security.test.ts` "Basic Auth, when configured, challenges every path but the
    health checks", "ten wrong Basic Auth passwords refuse the client, its right one included, for
    fifteen minutes" and "the API counts requests without the password against the rate limit".
13. `requestOrigin` follows an Origin only when it equals `PUBLIC_ORIGIN`; a loopback
    `PUBLIC_ORIGIN` (a local run) also follows a same-host Origin. The client address (`clientAddress`, which is
    also `shopperIp` and the key of `rateLimiter`) is `CF-Connecting-IP`, which Cloudflare in front
    of every public Render web service writes over any copy the caller sent; without it the last
    `X-Forwarded-For` entry, the one the nearest proxy appended (Next.js sets the socket's address
    when none came); then the connection. The first entry of a longer chain, which the caller
    writes, never counts, nor does a value that is not an address. The agentic store's `clientIp`
    applies the same rule — `packages/platform/security.test.ts` the three `requestOrigin` tests,
    the four `shopperIp` tests and the three rate limit tests that name the caller.
14. A redelivered webhook and a double-clicked action are harmless by constraint, one PSP reference
    records one payment part, the 70 most recent orders per app are kept, and the timeline carries
    each API call's method and endpoint — `packages/platform/storage.test.ts` "webhooks and
    lifecycle actions are deduplicated idempotently", "one PSP reference records one payment part,
    however often it is reported", "orders beyond the retained cap are purged per app on creation",
    "the timeline gives each API call its method and endpoint". A session's refusals count only
   HMAC-valid refused AUTHORISATION webhooks naming it, once per PSP reference, and a session is
   claimed for renewal once — `packages/platform/storage.test.ts` "session refusals count only
   HMAC-valid refused AUTHORISATION webhooks of that session, once per PSP reference", "a session is
   claimed for renewal once, and the newest session is the one in use".
15. Infrastructure credentials are redacted before persistence and raw PAN/CVC fields are refused
    while Adyen-encrypted fields are accepted — `packages/platform/sanitize.test.ts` both tests.
16. A value quoted by `docker run --env-file` is read without its quotes —
    `packages/platform/config.test.ts` "an env value quoted by `docker run --env-file` is read
    without its quotes".
17. A session keeps its `shopperReference` and two sessions never share one; the reference is 32
    hexadecimal characters that carry no eight characters in a row of the session id, and it
    changes with the secret — `packages/platform/shopper.test.ts` both tests. A
    session keeps its id for 30 days from its minting, then is replaced, and a tampered, foreign or
    undated cookie gets a new one; a visitor keeps one reference across requests and a browser
    without their cookie gets another — `packages/platform/security.test.ts` "a visitor session
    keeps its id for 30 days from its minting, then is replaced", "a tampered, foreign or undated
    session cookie gets a new session", "a visitor keeps one shopper reference, and a browser
    without their cookie gets another"; `packages/platform/apps.integration.test.ts` "digital
    gives each visitor their own shopper reference, for 30 days".
18. Every app answers `/api/health` with `{ status: "ok", environment: "TEST" }` without external
    credentials — `packages/platform/apps.integration.test.ts`.
19. A stored profile opens only with the key of the browser that saved it, never with the database
    and the server key alone nor with the browser key and another server key; it needs the four
    values; only its browser deletes it; profiles sealed under the server key alone are dropped —
    `packages/platform/profiles.test.ts` the five tests. Only that browser lists, chooses and
    deletes it, and a waiting webhook is kept once, applied once, kept on a failed apply and goes
    with its order — `packages/platform/apps.integration.test.ts` "an alias is listed, chosen and
    deleted only by the browser holding its key", `packages/platform/storage.test.ts` "an alias's
    waiting webhook is kept once, applied once, kept on a failed apply and goes with its order".
20. A feedback is sealed at rest, opens only under its key and its own row, and a screenshot keeps
    no metadata: `packages/platform/feedback.test.ts` "a feedback is sealed at rest and read back in
    the console", "another key, a swapped file or a foreign id opens nothing";
    `packages/platform/feedback-media.test.ts` the eight tests. The send limits, the 507 quota that
    writes nothing, and a deletion that removes the files: `feedback.test.ts` "3 an hour and 6 a
    day per client, 30 a day in all", "past 500 entries or 150 MiB of files, a send is refused with
    507 and nothing is kept", "deleting an entry removes its files and hands no send back". The
    route's refusals, its CSRF check before the body and the screenshot's headers:
    `packages/platform/feedback-api.test.ts` the five tests; the message rules:
    `packages/platform/feedback-text.test.ts` the four tests.

## Determinism

**Deterministic** for the functions that decide anything: `mapAdyenResultCode`, `resolveOrder`,
`reconcile`, `ledgerOf`, `actionPermissions`, `capabilitiesFor`, the HMAC helpers, `sanitize` and
the market/shopper fixtures return the same output for the same input. The only clock is
`resolveOrder`'s `now` argument, so expiry is reproducible; UUIDs, nonces and timestamps are written
to the database but never feed back into a derived state.

**Bounded** where input comes from outside: an Adyen response or a webhook payload is opaque JSON,
read only through the fields the state machine, the ledger and the profile store need. An unreadable
body becomes a refusal (`AdyenRequestError`, or `{ parseError: true }` in a stored timeline
payload), never trusted free text.

**Adaptive** is not used: no model, no heuristic and no free-text authority exists in this package.

## Acceptance checks

```bash
bun test packages      # every package test, including apps.integration.test.ts
bun run types          # tsc over packages and tools, then each app
bun run knowledge:check
bun run check          # the full gate: knowledge, links, health, types, tests, builds, SSR, template
```

## Out of scope

- Reaching Adyen LIVE in any way; there is no flag for it.
- Rendering anything: no HTML, no React, no client-component import apart from the pure
  `markets.ts` and `feedback-text.ts`.
- Holding, forwarding or logging PAN, CVC or any raw card field.
- Deciding an outcome: an order's state comes from Adyen's answers and HMAC-valid webhooks only.
- Fetching a session's status from Adyen after the fact.
- Retaining data beyond the 70 most recently updated orders per app.
- Being a product, a reference integration or a PCI control.
