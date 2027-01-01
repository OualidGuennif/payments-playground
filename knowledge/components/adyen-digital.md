---
type: Component
title: "adyen-digital: online checkout playground"
description: "Pages, API routes and client components of the online checkout playground (Sessions, Advanced, API only, MIT, Pay by Link) and the Back Office that correlates what each flow produced."
tags: [component, digital, api, nextjs]
status: stable
scope: component-adyen-digital
generated:
  by: claude-code/opus-5.6
  at: 2027-01-01T00:03:00Z
sources:
  - resource: ../../apps/adyen-digital
    title: "The Next.js app: pages, Elysia API, client components"
  - resource: ../../apps/adyen-digital/src/proxy.ts
    title: "Proxy: optional Basic Auth and the CSRF cookie on page responses"
  - resource: ../../apps/adyen-digital/src/server/api.ts
    title: "The Elysia app composed from one plugin per flow, and the Eden App type"
  - resource: ../../apps/adyen-digital/src/server/routes
    title: "One Elysia plugin per flow: sessions, advanced, partial payments, pay by link, MIT, API only, back office, webhooks"
  - resource: ../../apps/adyen-digital/src/server
    title: "Server helpers: request bodies, order recording, payments, webhook items, input parsing"
  - resource: ../../apps/adyen-digital/src/app/layout.tsx
    title: "Root layout: theme script and the stylesheets of src/styles in cascade order"
  - resource: ../../apps/adyen-digital/next.config.ts
    title: "Next.js configuration: standalone build, security headers, tracing excludes"
  - resource: ../../apps/adyen-digital/src/components/workbench/FlowWorkbench.tsx
    title: "Checkout and inspector client component: state, AdyenCheckout mount, retry, layout"
  - resource: ../../apps/adyen-digital/src/app
    title: "Pages and the route handlers for /api, /healthz and /webhook"
  - resource: ../../apps/adyen-digital/src/components
    title: "Client components by area: workbench, inspector, back-office, settings"
  - resource: ../../apps/adyen-digital/src/checkout
    title: "One module per flow (sessions, advanced with partial payments, api-only, pay-by-link, mit), method configuration, Sessions reload restore"
  - resource: ../../apps/adyen-digital/README.md
    title: "Environment variables and quick start"
---

# adyen-digital

## Intent

Online checkout against Adyen TEST that demonstrates five integration paths (Sessions, Advanced, API
only, MIT and Pay by Link), with a Back Office that correlates every callback, API call and webhook
an order produced. It is deployed at `https://digital.payments-playground.com` and listed as Ready
in the [README](../../README.md) since 2026-10-10 (commit `8678cc9`); what is verified today is in
[current/digital-status.md](../current/digital-status.md).

## Data sources

| Source                                                                                  | What is read                                                                                                 | Owner      | Freshness                |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ---------- | ------------------------ |
| Adyen TEST Checkout API v72 (`packages/platform/adyen.ts`)                              | session, payment methods, payment, details, order, balance, payment-link and modification answers            | Adyen      | per request              |
| Standard webhooks, `POST /webhook`                                                      | AUTHORISATION, CAPTURE, CAPTURE_FAILED, CANCELLATION, REFUND, REFUND_FAILED, REFUNDED_REVERSED, ORDER_CLOSED | Adyen      | asynchronous, on arrival |
| SQLite at `DATABASE_PATH` (default `./data/digital.sqlite`)                             | orders, sessions, attempts, parts, API calls, callbacks, webhooks, actions, audit                            | this app   | immediate, WAL           |
| Environment and stored profiles                                                         | TEST credentials, `PUBLIC_ORIGIN`, profile encryption key; a stored profile's browser key (HttpOnly cookie)  | operator   | boot, on profile change  |
| `packages/platform/markets.ts`                                                          | 36 markets: currency, locale, default amount; zero-decimal currencies                                        | repository | static                   |
| `packages/platform/payment-methods.ts`, `lifecycle.ts`, `packages/ui/paymentMethods.ts` | per-method capabilities, link and partial-order validity, installment countries                              | repository | static                   |
| Browser (Adyen Web 6.50.0 and the client components)                                   | shopper choices, Adyen Web callbacks, `redirectResult`                                                       | browser    | per event                |
| [current/digital-status.md](../current/digital-status.md)                               | what was verified, at which level                                                                            | docs       | per verification         |

## Inputs

**Pages** (`apps/adyen-digital/src/app`).

| Route                                                         | Accepts                                                                                                                         |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `/`                                                           | nothing; the wiki's boarding pass, then flow tiles grouped as checkout and beyond checkout (`checkout/flows.ts`)                                             |
| every page                                                    | `?feedback=1`, and optionally `&topic=` one of the nine feedback topics, opens the Feedback dialog once (on that topic), then both leave the address (`history.replaceState`), so a reload does not reopen it ([ADR-037](../decisions/ADR-037-hardened-feedback-likes-and-setup-presets.md)) |
| every page                                                    | `?season=winter`, `spring`, `summer` or `autumn` previews that season's ambience; any other value is ignored ([ADR-029](../decisions/ADR-029-digital-seasonal-ambience.md)) |
| `/sessions`, `/advanced`, `/api-only`, `/mit`, `/pay-by-link` | the flow id in the path; `?integration=dropin` or `component` on the two flows that offer both, which wins over the integration this browser last used there (without it, that one, else Drop-in); any other flow is 404 |
| `/back-office`                                                | `?orderId=<order id>`, which selects that order in the list                                                                     |
| `/settings`, `/wiki`, `/wiki/tips`, `/disclaimer`              | nothing; `/wiki/payments` and `/wiki/technical` answer a 307 to `/wiki/tips` (`next.config.ts`, [ADR-027](../decisions/ADR-027-digital-wiki-ten-implementation-tips.md)) |
| `/result`                                                     | `?orderId=<order id>` (a UUID, else no order: `lib/order-id.ts`) and optionally `?redirectResult=...` (Sessions: also `?sessionId=...`); the `returnUrl` of every payment |

**API requests.** Shared routes from `packages/platform/base-api.ts`: `GET /api/health`,
`GET /healthz`, `GET /api/bootstrap`, `GET /api/profiles`, `POST /api/profiles`
(`{label, secrets}`), `POST /api/profiles/preferred` (`{profileId}`), `DELETE /api/profiles/:id`,
`POST /api/callbacks` (`{correlationId, name, payload?, occurredAt?}`),
`GET /api/timeline/:correlationId`, `POST /api/activity` (`{kind, path, activeSec?}`, a page's
view or visible seconds, 204) and the console's `POST /api/console/login` (`{password}`),
`POST /api/console/logout`, `GET /api/console/status` and `GET /api/console/analytics?range=`
([ADR-036](../decisions/ADR-036-privacy-first-analytics-and-console.md)). Feedback
([ADR-037](../decisions/ADR-037-hardened-feedback-likes-and-setup-presets.md),
`@suite/platform/feedback-api.ts`, its store opened by `server/context.ts` beside the database):
`POST /api/digital/feedback` (multipart: `topic`, `message`, `website`, `dwellMs`, up to four
`screenshots`; 201, or the refusals the platform doc lists), and for the console
`GET /api/console/feedback?topic=&status=`, `PATCH /api/console/feedback/:id` (`{status}`),
`DELETE /api/console/feedback/:id` and `GET /api/console/feedback/:id/attachments/:attachmentId`
(`?download=1` for a download). `serveSecurely` gives the send its 18 MiB cap and ten tries an hour
per client, and the API route exports `PATCH` for the status. The like (ADR-037, `server/likes.ts`,
`server/routes/likes.ts`): `GET /api/digital/likes` and `POST /api/digital/likes` (no body) both
answer `{count, liked}` for the visitor's own session; a POST past five new likes a day from one
client answers 429 with `retry-after`, the count and `liked`. Sessions, payments
(Advanced and API only, each `/payments` call), MIT and payment links each count a TEST for the
visitor once their order exists (`countTest`). Digital routes:

| Route                                                                 | Fields read from the body (or query)                                                                                                   | Calls Adyen                                      |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `POST /api/digital/sessions`                                          | `flow` (default `sessions-dropin`), `amount`, `countryCode`, `shopperLocale`, `installments`, `allowedPaymentMethods`, `nativeThreeDS` | `/sessions`                                      |
| `POST /api/digital/orders/:id/sessions`                               | the same fields but `amount`: the order's amount, reference and expiry are used                                                        | `/sessions`, only when the renewal is due        |
| `POST /api/digital/payment-methods`                                   | `amount`, `countryCode`, `shopperLocale`, `shopperEmail`, `correlationId`, `shopperConversionId`, `order`                              | `/paymentMethods`                                |
| `POST /api/digital/payments`                                          | `orderId`, `flow`, `amount`, `countryCode`, `shopperLocale`, `shopperEmail`, `nativeThreeDS`, `paymentMethod`, `browserInfo`, `order`  | `/payments`                                      |
| `POST /api/digital/payments/details`                                  | `correlationId`, `details`, `paymentData`                                                                                              | `/payments/details`                              |
| `POST /api/digital/orders/:id/redirect-result`                        | `redirectResult`                                                                                                                       | `/payments/details`                              |
| `POST /api/digital/api-only`                                          | same as `/payments`, after the raw-card and encrypted-value check                                                                      | via `/api/digital/payments`                      |
| `POST /api/digital/mit`                                               | `amount`, `storedPaymentMethodId`, `recurringProcessingModel`                                                                          | `/payments` (`ContAuth`)                         |
| `GET /api/digital/shopper`                                            | none: answers `{ shopperReference }`, the visitor's own, with `Cache-Control: no-store`                                                | none                                             |
| `POST /api/digital/payment-links`                                     | `amount`, `countryCode`, `shopperLocale`, `validityHours`, `reusable`, `description`, `requiredShopperFields`                          | `/paymentLinks`                                  |
| `GET /api/digital/payment-links/:orderId`                             | the order id in the path                                                                                                               | `GET /paymentLinks/{id}`                         |
| `POST /api/digital/gift-card-balance`                                 | `correlationId`, `amount`, `paymentMethod`                                                                                             | `/paymentMethods/balance`                        |
| `POST /api/digital/partial-orders`                                    | `amount`                                                                                                                               | `/orders`                                        |
| `POST /api/digital/partial-orders/:id/cancel`                         | `order`                                                                                                                                | `/orders/cancel`                                 |
| `POST /api/digital/orders/:id/actions/:action`                        | `Idempotency-Key` header; optional `amount` for capture and refund                                                                     | `/payments/{psp}/captures`, `cancels`, `refunds` |
| `GET /api/digital/orders`, `GET /api/digital/orders/:id`              | none, and the order id on the detail route                                                                                             | none                                             |
| `POST /webhook`                                                       | a standard notification, single item or `notificationItems`                                                                            | none                                             |
| `GET /api/digital/config`, `GET /api/digital/webhooks/:correlationId` | the correlation id in the path                                                                                                         | none                                             |

Shapes the routes rely on:

- `amount: {value, currency}`; `value` is an integer in minor units from 1 to 100000000, `currency`
  an ISO 4217 code defaulting to `EUR`. Anything else is refused with 400.
- `countryCode` is ISO alpha-2 and defaults to `FR`; `shopperLocale` defaults to `en-US`;
  `shopperEmail` is resolved server-side; `billingAddress` and `deliveryAddress` are built by
  `buildCheckoutAddresses` (`packages/platform/addresses.ts`), and `deliveryAddress` sends postal
  fields only across all endpoints (no `firstName` or `lastName`).
- `/sessions`, Advanced `/payments` and `/api-only` each send a fixed two-key `metadata` object
  (`{ playground: "adyen-digital", flow: "sessions" | "advanced" | "api-only" }`).
- `order` is Adyen's `{orderData, pspReference}` pair; only those two fields are trusted, and a
  payment into it may not exceed the order (400 "A partial payment cannot exceed its order."). After
  a partial payment, `/payment-methods` takes it too.
- `allowedPaymentMethods`, when sent, is a list of 1 to 40 payment method types (letters, digits
  and `_`, 50 characters at most): `/sessions` sends exactly that list. Anything else is refused
  before the order is created (`allowedMethodsFrom`), never dropped, since a dropped list would
  open the checkout to every method. The wiki's demo sends the seven card brands.
- `nativeThreeDS` is on unless it is exactly `false`; then both `/sessions` and `/payments` send
  `nativeThreeDS: "disabled"` and the scenario chip reads "3DS redirect" (owner, 2026-10-15).
- `POST /payments` forwards only an allowlist of `state.data` beside the payment method: `riskData`,
  `installments`, `socialSecurityNumber`, `shopperName`, `telephoneNumber`, `dateOfBirth`. It also
  reads `storePaymentMethod`, `shopperInteraction`, `recurringProcessingModel` and a
  `shopperConversionId` minted by `/payment-methods`.
- `validityHours` is clamped to 1 hour through 70 days; `description` is cut to 280 characters;
  `requiredShopperFields` defaults to `["shopperEmail", "billingAddress", "deliveryAddress"]`.
- The workbench labels orders `sessions-<integration>`, `advanced-<integration>` and `api-only-pci`;
  the server adds `pay-by-link`, `mit` and `partial-payment`.
- `storedPaymentMethodId` is required for MIT (400 "storedPaymentMethodId is required.");
  `recurringProcessingModel` is `Subscription` or `UnscheduledCardOnFile`.
- `shopperReference` is never read from a body. `/sessions` (creation and renewal),
  `/paymentMethods` and `/payments` (Advanced, API only, MIT) send the visitor's own, which the
  server derives from the signed session cookie (`visitorShopperReference`, 30 days from the
  session's minting), so Drop-in and the MIT panel list only the cards that visitor saved, and a
  token is charged only under the reference of the visitor asking. `/paymentLinks` sends none: a
  link is paid by whoever opens it
  ([ADR-026](../decisions/ADR-026-shopper-reference-per-visitor-session.md)).
- `redirectResult` is a single-use string; `details` is Adyen's action payload.
- An action's `amount` is an integer from 1 to what the permission allows, and the full amount when
  the method does not support partials.

**Browser callbacks.** The workbench, and the wiki's demo for its Sessions run, send Adyen Web callbacks to `POST /api/callbacks` under the
current run's correlation id: `onChange`, `onSubmit`, `beforeSubmit`, `onAdditionalDetails`,
`onActionHandled` (Sessions and Advanced, shown only), `onPaymentCompleted`, `onPaymentFailed`,
`onOrderUpdated`, `onError`, `onBinLookup`, `onBinValue`, `onBrand`; Advanced also reports `onBalanceCheck`, `onOrderRequest`, `onOrderCancel` and
`onPaymentMethodsRequest`, and the API-only Custom Card reports `onLoad`, `onConfigSuccess`,
`onBrand` and `onValidationError`. Gift-card details arrive encrypted, and `/paymentMethods/balance`
is Advanced's `onBalanceCheck`. Card callbacks are configured on `card`, `scheme` and `storedCard`,
where Adyen Web reads them. Only Adyen Web callbacks are recorded: the playground no longer posts
its own responses (`sessionCreated`, `backendPaymentResponse`, `paymentLinkCreated`, `mitResponse`).

**Scenario fields.** The settings sheet edits country (36 markets), locale, currency, amount (shown
in major units, sent in minor units), the integration (Drop-in or Components), Native 3DS for
Sessions and Advanced, and the credential profile; Pay by Link adds validity (1 h, 24 h, 7 d, 30 d,
70 d) and reusable, MIT adds the saved method (the visitor's own cards), the recurring model and an
optional token. Installments are offered by market (BR, MX, JP), not by a switch.

**Saved setups** ([ADR-037](../decisions/ADR-037-hardened-feedback-likes-and-setup-presets.md),
`checkout/setup-persistence.ts`, `components/workbench/SetupPresets.tsx`). Every edit of the
country, locale, currency, amount, integration, component, Native 3DS, validity, reusable and
recurring model is kept in `localStorage` under `adyen-digital:setup:last:v1`, per flow, with the
last market any flow used; the workbench reads it once before its first render (it renders in the
browser only), so a reload or a redirect return opens on that setup and the first `/sessions`
call already carries it. A flow with no setup of its own takes that last market over the defaults
(the market the browser's languages suggest). A part-paid Sessions order resumed after a reload
still takes back the settings its session was made with. The settings sheet's footer has "Reset
to defaults" beside Done: it forgets the last setups and keeps the saved ones. Only an edit is
written: the setup a page opens on, and the defaults Reset applies, are not (a first visit to Pay
by Link would otherwise hand its default market to every flow). "Saved setups" beside the
scenario chip (with their count) opens a sheet of its own: first the current settings as the chip
says them, a name offered for them (the country, the integration, "3DS redirect"; 40 characters,
once per flow) and Save; then the saved setups, 15 at most (`adyen-digital:setup:presets:v1`),
this flow's first, each with Load (it applies and closes the sheet; "Open in <flow>" for another
flow's, which opens that flow on it), Overwrite (with the current settings) and Delete (asked once
more). Nothing else is stored: no profile, key or answer from Adyen. Each field read back must be one the sheet offers (one of the 36 markets, their locales
and currencies, a positive whole amount, the validity choices, a method type of letters, digits,
`_`, `.` and `-`), else the whole setup is dropped; storage that cannot be read or written leaves
the defaults (`setup-persistence.test.ts`).

Every mutation under `/api/*` needs the CSRF double-submit token (`packages/ui/client.ts` adds it)
and, when several profiles exist, `X-Profile-Id`, which names a stored profile only for the browser
holding its key; any other browser gets the default profile
([ADR-024](../decisions/ADR-024-profiles-sealed-with-a-browser-key.md)). `returnUrl` and the 3DS `origin` follow the
browser's same-host `Origin`
([ADR-008](../decisions/ADR-008-redirects-follow-the-browser-origin.md)).

## Outputs

**Pages.**

| Page                                                          | What it renders                                                                                                                                                                                                  |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`                                                           | the wiki's boarding pass ([ADR-028](../decisions/ADR-028-digital-home-wiki-boarding-pass.md)): its name with the season in it ("Winter boarding pass" from `useSeason`, "Boarding pass" until the page mounts) in its top left corner, under it a TEST to LIVE route that is decoration, a dashed arc from one board to the other, and keeps moving softly (every 8 s a small airliner flies the arc from TEST to LIVE on a small swell, drawing a green line behind it, and LIVE's board lights up as it lands) until the footer's "Hide ambience" or reduced motion stops it (it starts only once the page's script runs, `data-loop` in `WikiPass.tsx`, since only the script can stop it), two links, "Check-in here" to `/wiki` and "Onboarding" to `/wiki/tips` (owner, 2026-11-29), and the drawn barcode strip with an EAN-13 number printed small under it across its whole width (`home/barcode.ts`: since 2026-12-05 the reader's own date and time to the minute plus the check digit, updated each minute, and 2026112900647 on the server and until the page's script runs; in GS1's range for a store's own use); then the flow tiles, grouped as checkout and beyond checkout, on the page column (1140 px at most, UI policy page width), centred between header and footer                                                      |
| `/sessions`, `/advanced`, `/api-only`, `/mit`, `/pay-by-link` | `src/app/[flow]/page.tsx` answers the bootstrap in-process; `FlowWorkbench` renders in the browser only, its first market coming from the browser                                                               |
| `/back-office`                                                | orders in plain words, search and filters, detail with capture/cancel/refund and the reason an action is refused                                                                                                 |
| `/settings`                                                   | the Connection card (profile, merchant account, client key, webhook HMAC key set or not, webhook URL to copy, a note recommending OAuth 2.0 for webhooks in production), then Standard and this browser's own profiles, and a full-width "Add your own TEST credentials" button that opens the form: alias (a pseudonym), merchant account, API key, client key, HMAC key (all required), each with where to find it, under a note on how they are sealed whose last paragraph (browser-only, lost with its cookies, post-quantum key exchange) is in bold |
| `/wiki`                                                       | the guide ([ADR-025](../decisions/ADR-025-digital-wiki-guide-notes-and-story.md)): a live Sessions demo the reader starts (`components/wiki/LiveDemo.tsx`, `demo.ts`). "Start a session" creates one order and a session for France, €42.00, Drop-in, `allowedPaymentMethods` `cartebancaire, visa, mc, amex, discover, diners, cup`; nothing starts on load, and Adyen Web is imported only then (`demoCheckout.ts`). The page's `h1`, "The Guide", is heard by a screen reader and not drawn, since the header names the page (owner, 2026-11-29); the guide has no visible title or lead. Two panes side by side, with one top, one bottom and one padding, and no header row (their names and the count of steps done stay for screen readers), and the inspector across the page under both (one column under 900 px); side by side the panes open at the card form's height (742 px), so starting a session does not lengthen the page, and the inspector is 600 px tall: a coach of five steps (session, card, Pay, result, webhook), each a name, right after it the side that runs it (Front-end or Back-end), and one or two short sentences; the coach and the request are white with green accents in the light theme, like the inspector, and Adyen navy in the dark one (the stage tokens, mapped to the page's own by day); the five sharing the pane's height (on one column, once the script runs, only the current step keeps its text), ticked by its real event with what Adyen answered (`demoProgress`; after Try again the callbacks already listed stop counting, by id; the last step is ticked by the AUTHORISATION webhook that answers the attempt, read from what the webhook says and not from when it arrived: the success one for a paid attempt, and for a failed attempt the refusal after those of the session's earlier failed attempts, in the order Adyen dates them (`eventDate`), since two refusals can be delivered out of order; a webhook stamped before the current `/sessions` call is ignored); the workbench's checkout card, which before the start shows the main fields of the `/sessions` body, uncovered line by line (`demoRequest`: the merchant account of the profile in use, the amount, the reference and the return URL on the page's own origin, both ending in an ellipsis until the order exists, the visitor's own `shopperReference`, which the page asks `GET /api/digital/shopper` for once loaded (its only call before the start, ADR-026) and shows as `shopper-…` until then, the country and the seven brands), under its last line the "Start a session" button, a pill with a play mark and three rings, and under that a till receipt of what Adyen says of itself (`AdyenFacts.tsx`, `ADYEN_FACTS`: uptime, volume, currencies, local payment methods, banking licences and two lines, each read on adyen.com's home page on 2026-11-28, which the receipt links to; "Adyen" is set in type, not as a logo); once the session starts, Adyen's TEST card with a switch for the result to see (Authorised, 3D Secure, Refused) and its values to copy, Drop-in with the cards this visitor saved listed above the card form, which stays the one open, then the workbench's `ResultCard` in the middle of the pane (same Try again and renewal as the workbench, without its "Open in Back Office" button); and the workbench's `FlowInspector`, which cannot be closed here and shows no progress pills. The pane the current step is about has a green edge. When the webhook URL is local the webhook step says Adyen cannot reach it. Under it, "Where to go next": four rows on the same two columns (owner, 2026-11-29: Adyen's "Build your integration" and standard integration pages, Adyen's Test Cards Chrome extension on the Chrome Web Store, and the tips). The page answers the bootstrap in-process and passes only the profile, the client key and the webhook URL to the browser. Without scripts every step's text shows and the demo says it needs JavaScript |
| `/wiki/tips`                                                  | "Implementation tips" ([ADR-027](../decisions/ADR-027-digital-wiki-ten-implementation-tips.md)): ten tips from `components/wiki/tips.ts` in an ordered list, each a title of one line (its number is said to a screen reader and shown only by the rail), sometimes a short paragraph, lines to copy or a region list, and its links (new tab, `noopener noreferrer`, the host said to screen readers); tip 02's title is four ideas in one line's room, each flipping to the next, with a pause button in the tip's corner, and a list of four lines without script or under reduced motion (a screen reader hears the four once); tips 04 and 08 each carry a small original drawing in their corner, hidden from screen readers (`GapSign.tsx`, a comic caption reading "Mind the gap" over a platform's edge; `Sage.tsx`); tip 09 keeps its rules and its table of Adyen Web hosts in a disclosure the reader opens; tip 10's card has tip 08's colours, and its title is set in the monospace stack behind a prompt. Beside them a sticky rail, `aria-hidden`, shows the number of the tip being read as a rolling two-digit numeral with an upright progress line next to it, three numerals tall; under 900 px it is a slim bar pinned to the top, its line lying flat, clear while it rests under the header and frosted glass once pinned (owner, 2026-11-29: no band under the header), and it pins only once the page's script runs (`is-live`), since only the script marks it pinned and moves its numeral; there each tip is as tall as its words, its links stand one per line, and tips 04 and 08 carry their drawing on its own line above the title. From 900 px up the first tip starts about a fifth of the window's height down, so the page opens with it near the middle and tip 02 still shows at the window's foot (owner, 2026-11-29). Tip 03 also links to the suite's styling playground. Then, well clear of the last tip, the owner's note: his words on coding agents as one quote, his name right after it, with one link, then a sentence on security whose three OWASP links and twelve sources wait in a disclosure; and the bonus: the bodies of `POST /sessions` and `POST /payments`, each in a disclosure, printed from `buildSessionRequest` and `buildPaymentRequest` with placeholder values (`server/samplePayloads.ts`), and a line on `deliverAt` for travel and reservations, "mandatory for scheme compliance". A soft green light follows a mouse over the page, behind its text (`PointerGlow.tsx`), and now and then a faint shooting star crosses behind it (`ShootingStars.tsx`, three streaks in CSS on cycles of 19, 31 and 43 s; the footer's "Hide ambience" removes them and reduced motion never draws them). The page ends on a glass disc that links back to its top (`BackToTop.tsx`, `#top`, named "Back to top" for screen readers). Its `h1` is the tips' title, heard by a screen reader and not drawn, since the header names the page. The tips link only to the hosts in `TIP_LINK_HOSTS`; tip 09 prints live host names as text and links to none |
| `/result`                                                     | `RedirectReturn`: with a `redirectResult` and a `sessionId` (Sessions) it creates AdyenCheckout from that session id and calls `submitDetails`, showing `onPaymentCompleted`/`onPaymentFailed` while the order waits for its webhook ([ADR-023](../decisions/ADR-023-sessions-redirect-completed-by-adyen-web.md)); a reload shows that answer again from the tab's `sessionStorage` until a newer settled attempt is stored; with a `redirectResult` alone (Advanced) the server submits it to `/payments/details` and settles the order; without one it polls the order (10 times, 3 s apart); `redirectResult` and `sessionId` are removed from the URL |
| `/disclaimer`                                                 | the TEST-only disclaimer                                                                                                                                                                                         |
| `/console`                                                    | 404 without a `CONSOLE_PASSWORD` of 16 characters or more; else the sign-in, then the Analytics tab (`components/console/DigitalConsole.tsx`, the shared view of `packages/ui`, with the count of new feedback among its figures) and the Feedback tab (`ConsoleFeedback.tsx`): topic and status filters, the screenshots' disk use against 150 MB and the entries against 500, then each feedback newest first, its message as plain text in `pre-wrap` (a React text node: no HTML, no Markdown, no link), its screenshots as thumbnails that open larger in a dialog (a HEIC the browser cannot draw shows "Apple HEIC image" and a download), buttons to mark it new, reviewed or archived, and Delete, which asks once more; never indexed nor cached (`next.config.ts`), never counted |
| every page's header                                           | a like in the capsule, before Feedback (`components/LikeButton.tsx`): a heart and the count, which reads "–" until the server answers, `aria-pressed` once liked; the first like fills the heart green and, unless the reader asked for reduced motion, the heart pops and 22 small green hearts burst around it, then fall past the bottom of the window, and their layer is removed (GSAP, transforms and opacity); there is no unlike, and a refusal puts the count back and says why to screen readers. Then a Feedback button in the capsule, before the theme (an icon alone under 760 px, its word still said to screen readers), opening a modal `<dialog>` (`components/FeedbackModal.tsx`; the page behind is inert, Escape or a click on the backdrop closes it): the topic (the nine of ADR-037), the message with its count against 4,000, up to four PNG, JPEG or HEIC screenshots with previews and a remove button, a field people never see (the honeypot), and Send, which waits until two seconds have passed since the dialog opened; a refusal shows the server's reason, a success thanks the sender |

`FlowWorkbench` is one row on top: the flow as a rounded badge (the page's `h1`), a scenario chip
(flag, market, amount, integration) that opens the configuration sheet and Saved setups beside it,
then Test cards and Inspector at the right; then the checkout, with the inspector beside it (under
it on a phone). Under 760 px the badge and the chip each span a line and the three pills share the
next; the inspector's filters share the panel's width, the search takes a line and its tools the
next, and under 480 px its four steps sit two by two (owner, 2026-12-12: nothing cut off). While the inspector shows, the whole page (header groups,
column, footer) takes the wide column, 1240 px at most; every other page keeps the 1140 px column,
whose edges the header groups and the footer share. Switching flow goes through Home. It holds the state and
mounts Drop-in, a single Component or the API-only Custom Card (the page's own form since
2026-12-05, `.card-form` in `checkout.css`: card number with the detected network's logo, expiry
date and security code on one row, then the name; the wrappers show the focus, the valid tick and
the error Adyen Web reports for each Secure Field, whose text takes the page's tokens at mount);
what each flow sends lives in one
module per flow in `src/checkout` (`sessions.ts`, `advanced.ts` with the partial-payment callbacks,
`api-only.ts`, `pay-by-link.ts`, `mit.ts`), and the Pay by Link and MIT forms are their own
components. Sessions, Advanced and API only start on load, and
every scenario or theme change restarts the checkout 500 ms later. A run counter stops a slow
superseded start from mounting a second checkout, and callbacks are reported under the current run's
correlation id (a ref, not render state). In the dark theme the issuer's 3DS challenge frame sits on
a white panel (its page has dark text and no background), and on a phone it takes the card's width
instead of Adyen's fixed 390 px. On API only the challenge opens in a popup over the page's own
card form (owner, 2026-12-05; `src/checkout/threeds-popup.ts`): Adyen Web's own `handleAction`
unmounts the form and draws the issuer's page in its place, so the page creates the `threeDS2`
action itself (`createFromAction` with the form's props) and mounts it outside the form, the
invisible device fingerprint in a hidden holder and the challenge in a modal on the body, on a
white card in both themes over a dimmed page that does not scroll. The issuer is asked for the
largest EMV 3DS window the screen holds with the popup's margins (`challengeWindowSize`: 500 × 600,
else 390 × 400, else the whole screen, which a phone gets). There is no close button: the issuer's
page has its own way out. The popup says "Confirming with your bank…" once the challenge posts
back, and closes on the `/payments/details` answer unless it is another 3D Secure step
(`staysInThreeDS`), on an error, and when the form is unmounted; any other action keeps Adyen
Web's behaviour. Tests: `src/checkout/flow-helpers.test.ts` "the 3D Secure popup"; the DOM is not
unit-tested (seen in a browser at 1440 px, light and dark, and at 375 px: Authorised, and Refused
after the simulator's Cancel). The whole-screen window is the issuer's white page
(`--color-issuer-page`), and while it shows the page under it is white and hidden too
(`.threeds-full` on `<html>`): iOS Safari showed the dark page as a band between the popup and
the keyboard (owner, 2026-12-06; not seen on an iPhone since). Because the form stays mounted
during 3D Secure, it takes one payment at a time (owner, 2026-12-06: a second tap on Pay made a
second order in production): `api-only.ts` wraps the checkout's `onSubmit`, `onAdditionalDetails`
and `onError`, a `singleFlight` drops any submit while a payment is under way, and the button is
disabled and reads "Processing…" from the tap until a rejected request or an error frees the
form; an answered payment replaces the form with its result. Test: `flow-helpers.test.ts` "one
payment at a time"; seen in a browser at 375 px and 1440 px (four clicks, one order). The result
card replaces the checkout once a payment ends, is scrolled to the top of the screen unless it
already shows, and takes the focus (`src/lib/bring-into-view.ts`, owner, 2026-12-06: a phone was
left on the inspector); the guide's demo does the same with its checkout when "Start a session"
is pressed. Test cards open in a sheet. Partial payments (a gift card, then a card): `onOrderUpdated` is
recorded and, with Components, shows a "Partial payment … paid · … left to pay" banner and mounts
the card for the rest (Drop-in shows its own); Advanced also implements `onBalanceCheck`,
`onOrderRequest`, `onOrderCancel` and `onPaymentMethodsRequest`, and sends each payment's share
(`checkout/partial.ts`: a gift card pays what its balance covers, the next method the rest). After
a refused, cancelled or failed payment the result card has one button, with no "New payment"
beside it (a new order from the browser would go round the server's renewal decision): "Try again"
remounts on the same AdyenCheckout instance, so the session (with its latest `sessionData`) and any
gift card order survive; once the session expired (`14_0423`, or past its expiry) or the server
refused a renewal (409), it reads "Start a new checkout" and starts a new order and session. Only an
`onPaymentFailed` whose `resultCode` is `Refused` counts toward the five a session takes
(`countsAsRefusal`); after the fifth, or a `14_0422` answer, "Try again" asks the server for a new
session on the same order
(`POST /api/digital/orders/:id/sessions`, [ADR-022](../decisions/ADR-022-sessions-renewal-decided-by-the-server.md)):
while it answers 202 the checkout shows "Waiting for Adyen to confirm the refusals (n/5)" and asks
again every 2 s; a 201 mounts the new session, a 409 shows the server's reason, and after 60 s
the wait ends with an error that names the missing webhooks, never with a session. A Sessions
checkout that is part paid survives a reload (`checkout/session-restore.ts`): `onOrderUpdated`
(Adyen Web 6.48+) hands over the latest `sessionData`, which is kept in the tab's `sessionStorage`
with the session id, its expiry, the correlation id, what is paid and left, and the settings the
session was made with; a later refusal's `sessionData` replaces it, and so does, on `pagehide`,
what the live checkout holds (`checkout.session.data` and its order): Drop-in's "Supprimer" cancels
the order through the session and calls no merchant callback, so without that a reload showed the
removed gift card as paid again. The next start, a reload included, takes those settings back and
mounts Adyen Web on `session: { id, sessionData }` instead of creating a session. Its setup answer
carries the order, but Adyen Web 6.50.0 prices the checkout before reading it (Pay showed the full
amount), so the workbench applies that order again with `checkout.update({ order })` and the
shopper pays only what is left. The entry is dropped once the payment completes, the session
closes or expires, nothing is left part paid when the page is left, the settings change, "New
payment" is chosen, or the restore fails (a new session then starts). The inspector
is open from the start (owner, 2026-10-10), polls the timeline every 2.5 s ("Live") and follows new
events until the reader scrolls up; a burst of events that makes the list taller does not stop it.

`BackOffice` shows metrics (Authorised, Captured, Refused, Not paid), search by reference or PSP
reference, state filters, orders nobody tried to pay hidden by default, 12 per page with "Show
more", refresh every 4 s; the selected order's timeline is read again with each refresh and
right after a capture, cancel or refund, whose API call does not change the order's own date
(owner, 2026-12-06). The detail holds `LifecyclePanel.tsx`: a warning when the account captures
the method manually, the ledger (authorised, captured, refunded, pending), capture and refund with
an editable amount where partial is allowed, a disabled "Waiting for the ... webhook" button while
one is awaited, why the other actions are refused, and every capture, cancel and refund with its
outcome, PSP reference and Idempotency-Key. `ProfileManager` is the Connection card, then add,
select and delete this browser's TEST profiles; saving one makes it the profile in use, and the
choice follows the browser across pages until Standard is chosen again. `RedirectReturn` is the `/result` client component.

The wiki's motion is GSAP (`lib/gsap.ts`, registered once for the app). The tips use `useActiveStep.ts` (one
ScrollTrigger per tip, the reading line at 52 % of the window, 42 % under 900 px): the script writes
the active tip's index on the list, and CSS alone rolls the numeral and lights the tip's title.
GSAP adds a progress line that follows the scroll (down beside the numeral, across in a phone's
bar), an entrance for each tip still below the window
(the title rises behind a mask, then the rest), and three slow rises of tip 08's card when it
becomes the one being read, under five seconds in all. Tip 10's card rises once, in CSS, and stays
up while it is the tip being read. Tip 02's title flips in CSS too (`wk-flip` in `wiki-tips.css`,
only with scripting and without reduced motion): every 2.6 s one line leaves, then the next arrives.
That loop has no end, so the tip's corner holds a pause button. Between two lines the title is
empty for a moment, so a pause takes hold only once a line is fully shown, 0.8 s later at most
(`FlipTitle` in `JourneyTips.tsx`), and never freezes an empty title. At the page's end the arrow of the
way back up rises and settles three times each time it comes into view, about four seconds in all.
Tip 10's title is written one
character at a time when it comes into view (`write` in `JourneyTips.tsx`: the script hides the
characters, then shows them in turn), and its caret blinks three times in CSS and stays.
`PointerGlow.tsx` moves the page's light under a mouse with `quickTo`, as the pass does, never for a
finger or under reduced motion. The guide has a CSS entrance (owner, 2026-11-28, after adyen.com and
bfcm.adyen.com; keyframes in `wiki.css`, so it runs from the first paint and without script): the
panes and the steps rise, the request is uncovered line by line, the receipt feeds out of its slot
and its figures roll in, and the button rings three times; every run ends and reduced motion gets
none. Script motion answers the reader: a ticked step pops and draws its check, the next step's text
and the form or the result card rise in, and the receipt tilts under a mouse. The front page's pass
([ADR-028](../decisions/ADR-028-digital-home-wiki-boarding-pass.md)) follows the receipt: a CSS
entrance in `home.css` (the paper feeds out of its slot; one run), then the plane's endless 8 s
flight along the arc from TEST to LIVE (the `/` row above), which "Hide ambience" replaces with one
climb from TEST to the arc's apex, and a
script that turns each board tile through a few letters (`components/home/flaps.ts`) and tilts the
paper three degrees at most under a mouse. `useReveal.ts` hides, then raises on scroll, only the
rows still below the window when the script runs, and measures again when the page's height changes.
Entrances ease with expo-out. With reduced motion or before hydration nothing is hidden.

Behind every page the shared `SeasonalAmbience` (`packages/ui/SeasonalAmbience.tsx`, mounted by
`DigitalLayout`, [ADR-029](../decisions/ADR-029-digital-seasonal-ambience.md)) draws the season in
light snow on one canvas (22 flakes on a phone, at most 110) settling into a low drift at the foot
of the page, under the content and out of a pointer's way. The
season is `seasonIdFor` of the browser's day (`packages/ui/seasons.ts`, a month ahead of the
calendar), read after the page mounts. The footer's "Hide ambience" removes the layer and keeps the
choice in `localStorage["playground-ambience"]`; reduced motion shows neither the layer nor the
switch. The front page's pass takes its name from the same season. The footer's pill reads
"Sandbox". The tips page's shooting stars read the same switch (`useAmbienceHidden`).

Every page, the front page included, carries the same header (owner, 2026-11-29): one centred
glass capsule that `DigitalLayout` fills through `AppShell`'s `nav` (`components/Layout.tsx`):
Home, Wiki (`/wiki`), Implementation (`/wiki/tips`) and Styling & CSS
(`https://styling.payments-playground.com`, a new tab, said so to screen readers), then the theme
button and settings; the names and the order are the owner's. The Back Office is not in the bar:
the front page's tile leads to it. The section being read is marked `aria-current="page"`; the
tips page passes `/wiki/tips` so that it, and not the guide, is the one marked. Under 760 px the
sections fold into a menu named after the page being read ("Menu" on a page that is none of
them). The wiki pages have no title or tabs of their own, and the footer no longer links to the
styling playground.

A visitor with no stored theme gets the dark one, whatever the system prefers (owner, 2026-11-29):
the root layout renders `<ThemeScript first="dark" />`. A stored choice still wins, and the header's
theme button stores one: each press turns to the next of auto (the system's theme), light and dark.

**JSON responses.**

- `201`: `/sessions` and `/orders/:id/sessions` `{correlationId, order, session}`; `/payments`
  `{correlationId, attemptId, result, resolution}`; `/payment-links`
  `{correlationId, order, paymentLink}`; `/partial-orders` `{correlationId, order, adyenOrder}`;
  `/mit` `{correlationId, result, resolution}`; `/api-only` proxies the `/payments` answer.
- `200`: `/payment-methods` `{correlationId, shopperConversionId, paymentMethodsResponse}`;
  `/payments/details` `{correlationId, result, resolution}`; `/redirect-result`
  `{correlationId, result, resolution}` or `{alreadySettled: true, result, resolution}`;
  `GET /payment-links/:orderId` `{paymentLink, resolution}`; `/gift-card-balance`
  `{correlationId, result}`; `/partial-orders/:id/cancel` `{correlationId, result}`; `/orders`
  `{orders}`; `/orders/:id`
  `{order, attempts, timeline, ledger, modifications, capabilities, permissions}` (the timeline's
  payloads and each modification's reason in full only for the order's maker); `/config`
  `{countries, paymentMethodRules, capabilities}`; `/webhooks/:correlationId` `{waiting, entries}`.
- `202`: `/orders/:id/actions/:action` `{actionId, idempotencyKey, result}`; `/webhook`
  `[accepted]`, also when an item for an order made under a stored profile is kept to be verified
  later; `/orders/:id/sessions` `{waiting: true, refusals, limit: 5}` while fewer than five
  refusals of the current session have arrived, or while another request is renewing it.

`/sessions` creates the order and its session row; `/orders/:id/sessions` adds a session row to the
order and marks the previous one `replaced` (one order, many sessions, one in use); `/payments` creates an order unless `orderId`
names one, and always an attempt; a named order must be a `/partial-orders` order this visitor made under the selected profile, else 404 "Order not found."; `/payments/details` and `/redirect-result` confirm only an order this visitor made, else 404 (invariant 13); `/payment-links`, `/partial-orders` and `/mit` create an order,
MIT also an attempt; `/orders` lists each order with its attempts and permissions.

`resolution` is the derived `{state, paidValue}` of the order; `session` is Adyen's session object,
and the order and its session row both expire after 25 minutes (`expiresAt`, owner, 2026-10-16).
`/payments/details` settles the attempt `/payments` left pending on the order Adyen's answer
names (`orderOfAnswer` in `src/server/orders.ts`): the browser names an order, and when the
answer's `merchantReference` is another digital order's, made by the same visitor under the same
profile, the call is filed and the attempt settled there, the response carries that order's id, and
an answer naming any other order, known or not, is refused with 409, its call filed
under `unmatched:<what the answer names>`, which is never an order's id, so it is on no order's timeline. A webhook item finds its order by its exact `merchantReference`, then,
for a capture, cancel or refund asked here, by the order named in the modification's reference
(`capture-<order reference>`), then by the PSP reference, and by payment link id only when none
of those signed fields names an order: the HMAC does not cover `additionalData`, so a signed item
sent again with another order's link id stays on its own order (`correlateWebhook` in
`src/server/webhook-items.ts`; tests in `packages/platform/apps.integration.test.ts`, "a
capture's webhook goes to the order that asked for it", "a 3D Secure answer is stored on the
order Adyen names" and "a signed item sent again with another order's link id stays on its own
order"). `/redirect-result` (Advanced
only: a Sessions order is refused, its redirect is Adyen Web's to submit) settles or creates one:
the attempt `/payments` left waiting, else the one the payment's webhook already stored, else a new
one. Only a reload of the same `redirectResult` answers `alreadySettled`, from the stored outcome,
without resubmitting; the order's older settled attempts never answer for a new redirect
(`src/server/redirect-return.test.ts`). A `GET /payment-links/:orderId` re-derives the order from the link status.
`/partial-orders` is Advanced's `onOrderRequest`: it creates the server order every payment of the
split goes into. `/partial-orders/:id/cancel` is Advanced's `onOrderCancel` (Drop-in's "Supprimer"
on a paid gift card); like a payment into an order, it answers 404 to anyone but the visitor who made
the order.

**Refusals.** 400 for a bad amount or currency, an unsupported action, an amount outside the
permission, a partial amount on a method that takes only the full one, raw card data, a missing
`redirectResult`, a missing `order` pair, a missing MIT token or reference, and an API-only body
without Adyen-encrypted values or a token. 413 for a body over 256 KiB, 415 for a compressed one. 401 for a webhook item whose HMAC does not match the
default profile's key and whose order was not made under a stored profile, or whose stored profile
already has 200 items waiting (the whole delivery is refused so Adyen retries). 403 for a CSRF failure or a cross-origin request. 404
for an unknown order, correlation id or payment link, for a confirmation of an order this visitor did
not make or whose profile this browser cannot open, and for an unknown flow page. 409 for a
duplicate action still in flight, no authorised payment, a refused permission (the reason is in
`error`), a confirmation or a redirect that belongs to another order, a redirect of a Sessions order, and a session renewal for an order that is not
a Sessions order, was made under another profile, has no session, or is paid, pending, part paid,
cancelled or expired. 429 above 120 requests a minute on one path or 6,000 on all of a client's (an IPv6 /64 is one), and for
fifteen minutes after ten wrong Basic Auth passwords from one client. 500 is
`{error, correlationId}` and writes an audit row.

**Persisted rows.** `orders` (reference `digital-<epoch ms>-<id prefix>`), `payment_sessions`,
`attempts`, `payment_parts`, `api_calls`, `frontend_callbacks`, `webhooks` (deduplicated on
`pspReference:originalReference:eventCode:success`, an unsigned item under a key of its own and
stored as `eventCode`, `pspReference`, `merchantReference` and `success` cut to 80 characters,
never its body, ten such rows a delivery at most, F8, F13),
`lifecycle_actions` (unique `idempotency_key`)
and `audit_log`. Each app keeps its 70 most recently updated orders; older ones are purged on the
next order creation; log rows keep their newest 5,000 ([data model](../architecture/data-model.md)).

**Shared pieces (`components/`).** `status.ts` gives plain-language labels: `payment_pending` reads
"Authorised, awaiting capture", or "Captured" when the method captures on authorisation (refund
already allowed); an authorised payment reads Authorised, Capture requested, Partially captured,
Captured, Refund requested, Partially refunded, Refunded or Cancelled from its ledger.
`Timeline.tsx` shows only what Adyen produced (Adyen Web callbacks, Checkout API calls, webhooks);
Back Office action rows and older playground rows are left out. Every `onChange` is its own row,
summarised by what moved since the previous one (`onChangeDiff.ts`); rows carry the time since the
first event, HTTP status, duration and result, with filters and counts, search over names and
payloads, Copy all, Export (JSON file) and Clear. The detail has Request/Response (API; Response
opens first), each in its own colour (request blue, response green, red on an error) with a header
naming the direction and HTTP status, Changes/Payload (`onChange`), coloured JSON with long values
folded, Copy JSON and Copy cURL (`curl.ts`, API key left to `$ADYEN_API_KEY`, endpoint and body
single-quoted, a lifecycle endpoint recorded with its PSP reference encoded). `POST /api/callbacks`
stores any payload, so a row it cannot read says "unreadable payload" (`rowOf`), and a detail that
cannot be drawn says so on its own; neither takes the page down. `onChangeDiff.ts`,
`curl.ts` and `read.ts` are the pure parts, with tests. `Sheet.tsx`, `ResultCard.tsx`,
`TestData.tsx`, `FlowIcon.tsx` (one icon per flow, for the checkout badge) and `flows.ts` complete
the set. Markets are 36 countries with their own currency, locale and default amount
(`packages/platform/markets.ts`); installments are offered in BR, MX and JP.

## Invariants

1. **TEST only.** `packages/platform/test-only.ts` rejects any environment but `test`, a LIVE host
   and a client key not marked `test_`; `packages/platform/adyen.test.ts` ("sessions uses the exact Checkout
   v72 TEST endpoint and TEST credentials") pins the endpoint and credentials.
2. **Secrets stay server-side.** `GET /api/bootstrap` returns profile metadata, the publishable
   `clientKey` only when it starts with `test_`, and never the API, HMAC or bearer secrets
   (`packages/platform/base-api.ts`); `packages/platform/sanitize.test.ts` proves credentials are
   redacted before persistence.
3. **An order's state comes from Adyen's answers and HMAC-valid webhooks, never from the browser.**
   `packages/platform/state-machine.test.ts` ("a successful CAPTURE webhook settles the order as
   paid", "a later webhook never reopens a settled order"); the server writes an order's state only
   through `settleAttempt` and `resolveAndStore` (`apps/adyen-digital/src/server/orders.ts`), and
   `/webhook`'s AUTHORISATION branch (`src/server/routes/webhooks.ts`) writes the attempt before the
   same derivation.
4. **A refusal ends an attempt, not an order.** `packages/platform/state-machine.test.ts` ("a
   refused attempt never closes a still-valid order"); the workbench's retry keeps the session and its
   gift card order (`src/components/workbench/FlowWorkbench.tsx`), and a reload resumes a part-paid Sessions
   order only under the settings it was made with and before it expires
   (`apps/adyen-digital/src/checkout/session-restore.test.ts`).
5. **Request bodies are built per endpoint; `state.data` is never forwarded wholesale.**
   `apps/adyen-digital/src/server/requests.ts` (`requestBase`, `FORWARDED_STATE_DATA`) and
   `packages/platform/adyen.ts`; `packages/platform/adyen.test.ts` pins the session endpoint, the
   balance endpoint and upstream error handling.
6. **Money is integer minor units.** `amountFrom` in `apps/adyen-digital/src/server/input.ts` accepts 1 to
   100000000; `packages/platform/markets.test.ts` ("zero-decimal currencies are never given
   fractional minor units") and `apps/adyen-digital/src/checkout/partial.test.ts` pin the rest.
7. **Only HMAC-valid webhook items are processed; one invalid item refuses the delivery.**
   `packages/platform/hmac.test.ts` ("standard webhook HMAC accepts the signed item and rejects
   mutation"); `apps/adyen-digital/src/server/routes/webhooks.ts` returns 401 and records the verdict.
   An item for an order made under a stored profile waits, unapplied, until a `/api/digital/*`
   request from the browser holding that profile's key verifies it with the profile's HMAC key
   (`settleAwaitingWebhooks` in `src/server/webhook-items.ts`, run first by `src/server/api.ts`) —
   `packages/platform/apps.integration.test.ts` ("an alias's webhook waits, unapplied, until its
   browser brings the key").
8. **A capture, cancel or refund is idempotent per key, and a request awaiting its webhook blocks
   another of its kind.** `packages/platform/lifecycle.test.ts` ("a received capture blocks the next
   one until its webhook arrives"); `apps/adyen-digital/src/server/routes/back-office.ts` returns 409 or the stored request.
9. **A partial payment never exceeds its order, and goes only into the visitor's own.** `createPayment` in `apps/adyen-digital/src/server/payments.ts` refuses it with 400,
   and answers 404 for an `orderId` that `mayContinue` refuses: not a `partial-payment` order, not
   made by this visitor, or made under another profile (`apps/adyen-digital/src/server/payments.test.ts`;
   `packages/platform/apps.integration.test.ts` "a payment, a renewed session or a cancel goes only
   into an order its own visitor made", which also pins that a refused one asks Adyen nothing);
   `apps/adyen-digital/src/checkout/partial.test.ts` ("a gift card pays what its balance covers,
   anything else pays the rest") and `packages/platform/state-machine.test.ts` ("partial tender
   remains open for the balance").
10. **Raw card data is refused; only Adyen-encrypted values or tokens pass.** `rejectRawCardData` in
    `packages/platform/sanitize.ts`, tested by `packages/platform/sanitize.test.ts` ("raw PAN and
    CVC are rejected while Adyen encrypted fields are accepted"); `/api-only` checks again before
    proxying.
11. **Digital `/sessions`, Advanced `/payments` and `/api-only` send fixed two-key `metadata` and
    omit recipient names from `deliveryAddress`.** `buildSessionRequest` and `buildPaymentRequest`
    in `apps/adyen-digital/src/server/requests.ts`, pinned by `apps/adyen-digital/src/server/api.test.ts`.
12. **A Sessions order gets a new session only when Adyen's own refusal webhooks for its current
    session reach five, and never two at once.** `renewalDecision` in
    `apps/adyen-digital/src/server/session-renewal.ts`, pinned by
    `apps/adyen-digital/src/server/session-renewal.test.ts` ("four refusals wait, the fifth
    renews", "a settled or expired order is never renewed", "a session being renewed makes the
    next request wait", "an order that is not a Sessions order of this profile, or has no session,
    is refused"); `packages/platform/storage.test.ts` ("session refusals count only HMAC-valid
    refused AUTHORISATION webhooks of that session, once per PSP reference", "a session is claimed
    for renewal once, and the newest session is the one in use");
    `packages/platform/apps.integration.test.ts` ("digital refuses to renew the session of an
    unknown order"; "a payment, a renewed session or a cancel goes only into an order its own
    visitor made":
    anyone but the order's maker gets 404). The browser's wait ends in an error, never a session, after 60 s —
    `apps/adyen-digital/src/checkout/session-renewal.test.ts`, which also pins that only a
    `Refused` `onPaymentFailed` counts and when the one button renews or starts over.
13. **A payment's confirmation is written only to an order of the visitor who started it, and Adyen is
    asked with the profile that order was made under.** `/payments/details` and `/redirect-result`
    share one gate, `confirmationClient` in `apps/adyen-digital/src/server/payments.ts`: the order has
    a recorded maker, this visitor, and a recorded profile this browser opens, whichever profile is
    selected; else 404 and Adyen is asked nothing. When Adyen's answer names another order,
    `orderOfAnswer` accepts it only from the same visitor under the same profile. A return that
    arrives in another browser is refused, because another browser is another visitor
    ([ADR-026](../decisions/ADR-026-shopper-reference-per-visitor-session.md)), and only Adyen's
    webhook can then settle the order. `packages/platform/apps.integration.test.ts` ("a payment's
    confirmation goes only into an order its own visitor made", "a confirmation is stored only on an
    order this visitor made under the same profile", "a confirmation asks Adyen with the key of the
    order's own profile, whichever is selected", "an order takes no confirmation without a recorded
    maker and a profile this browser opens").

## Determinism

`deterministic`. Every page, JSON body, stored row and order state is produced by code from the
request and the recorded Adyen answers; there is no model and no free text. The pure parts
(`resolveOrder`, `partial.ts`, `session-restore.ts`, `session-renewal.ts` on both sides, `onChangeDiff.ts`, `curl.ts`, `read.ts`) are pinned by tests, and the
same recorded attempts and webhooks always derive the same state. Adyen's own answer and the moment
a webhook arrives are external input: a payment whose webhook never arrives stays `open` or
`payment_pending` until the event does.

## Acceptance checks

```bash
bun test packages apps/adyen-digital      # platform, integration and digital helper tests
bun run --cwd apps/adyen-digital typecheck
bun run build:digital                     # next build, standalone output
python3 tools/knowledge/doc-links
```

The build fails on a type or import error; `packages/platform/apps.integration.test.ts` answers
`/api/health` without credentials, refuses a POST without the CSRF token with no cookie issued,
refuses a webhook whose HMAC matches no profile with 401, shows a stored profile only to the
browser holding its key, and keeps a stored profile's webhook until that browser comes back, all
through the exported `handle`.

Not automated: the browser paths. A person runs `bun run dev:digital` (:8001) with TEST credentials
and completes Sessions (Drop-in and Components), Advanced with a 3DS challenge, a redirect method
back through `/result`, a Back Office capture/refund whose webhook arrives, Native 3DS off, a gift
card partial payment, MIT, Pay by Link and API only. Webhooks need a public URL locally
([runbook](../operations/webhooks-without-a-tunnel.md)); the evidence and level of each past run are
in [current/digital-status.md](../current/digital-status.md).

## Out of scope

- Production use, LIVE endpoints or real credentials: `packages/platform/test-only.ts` refuses them.
- PCI scope: raw PAN and CVC are refused; only Adyen-hosted encrypted fields and stored tokens are
  accepted.
- A certified or reference integration: the README disclaimer applies.
- Chargebacks and disputes: no workflow; the ledger covers capture, cancel and refund events only.
- `GET /sessions/{id}` polling: never called, because Adyen does not update the status it returns.
- Renewing the session of an expired or part-paid Sessions order: a new checkout starts instead.
- User accounts and roles: a merchant's own profile belongs to the browser that saved it
  ([ADR-024](../decisions/ADR-024-profiles-sealed-with-a-browser-key.md)); the Back Office lists
  every order, whoever made it.
- Webhooks authenticated with OAuth 2.0: Settings recommends it for production only.
