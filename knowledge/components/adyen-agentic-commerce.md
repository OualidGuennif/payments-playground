---
type: Component
title: "adyen-agentic-commerce: a store any AI agent can buy from, paid on Adyen TEST"
description: "Bun app (Next.js 16, Elysia, Eden): a fashion store over UCP 2026-08-25 (REST and MCP) behind PAP 1.0 sign-in, with accounts, Drop-in, agent payments on a saved card and a conversational checkout on Adyen's hosted page, on Adyen TEST."
tags: [component, agentic, pap, ucp, mcp, checkout, bun]
status: draft
scope: component-adyen-agentic-commerce
generated:
  by: claude-code/opus-5.6
  at: 2027-01-02T10:47:00Z
verified:
  - at: 2026-12-12
    check: "AEI-13 code replay: 4 new reuse cases fail on 239b639, pass fixed; dropping expiry or PKCE fails its case; 119 oauth, 1296 app tests pass (2 customers timeouts pass at 30 s); types, biome ci, docs:links, knowledge-check, repo:health pass. Full check: host timeouts, next build os error 11."
  - at: 2026-12-12
    check: "AEI-13 reuse, cycle 5: 115 oauth tests pass; without the rotated check the revoked-without-rotation test fails; app tests 1292 pass, 2 customers.test.ts 5 s timeouts pass at --timeout 30000; types, biome ci, docs:links, knowledge-check, repo:health pass. Full check not run."
  - at: 2026-11-19
    check: "v0.7.1 on develop: bun run check green (413 agentic tests, 107 workspace tests, biome ci 0 errors, tsc clean, 3 Next builds + SSR, template-tests PASS); bridge dedup, silent setWidgetState, /api/return, MCP prompts and OpenAI ZIP schema tested."
sources:
  - id: app
    resource: ../../apps/adyen-agentic-commerce
    title: "The Bun app: Next.js pages, Elysia API, server modules"
  - id: package
    resource: ../../apps/adyen-agentic-commerce/package.json
    title: Exact dependency pins and scripts
  - id: next-config
    resource: ../../apps/adyen-agentic-commerce/next.config.ts
    title: "Standalone output; no rewrites: route files re-export the Elysia handler at the public paths"
  - id: src
    resource: ../../apps/adyen-agentic-commerce/src
    title: "Pages (app/), API (app/api), server modules (server/: api.ts and protocol.ts at the top, one folder per domain: core, payments, catalog, commerce, accounts, oauth, ucp, mcp, pap, back-office, ask; oauth.ts and commerce.ts re-export their folder's files, one per responsibility)"
  - id: widgets
    resource: ../../apps/adyen-agentic-commerce/src/widgets
    title: "MCP Apps widgets (a compact carousel whose cards share their rows, one swipeable line per colour or size, More centred, open the product page with View product details and step what the bag holds after Add to bag, the bag with a round count on its tab), their bridge and logic"
  - id: plugin
    resource: ../../apps/adyen-agentic-commerce/plugin/atelier-velune
    title: "The plugin package served as a ZIP"
  - id: widgets-spec
    resource: ./mcp-apps-widgets.md
    title: "MCP Apps widgets: carousel, bag, bridge, plugin ZIP (invariants 28 to 30)"
---

# adyen-agentic-commerce

## Intent

A demo store (42 pieces in five categories, SVG art; pages: [storefront](agentic-storefront.md)) a shopper
can use directly and that **any MCP-capable LLM** can shop on their behalf from the site address
alone. It shows merchants the full chain: discovery (PAP 1.0), catalogue, cart and checkout (UCP
2026-08-25 over REST and MCP), sign-in with a spend limit, and a **real Adyen TEST payment** that
appears in the Customer Area. Owner decision 2026-11-15: Bun + Elysia + Eden + Next.js replace the
Fresh app ([ADR-012](../decisions/ADR-012-agentic-app-on-bun-and-next.md)).

Owner decision 2026-11-17 ([ADR-015](../decisions/ADR-015-customer-accounts-and-agent-network-tokens.md)):
a person opens a **customer account** (email and password, passkeys) and the agents they approve
act for that account, with its saved cards and within the limit they set. The two channels stay
apart and labelled: `web` (the pages and `/api`, paid in Drop-in) and `agent` (UCP REST and MCP).
An agent may hand the checkout to the shopper, who pays at `continue_url`. It brings no card of
its own: the network token of ADR-015 is retired ([ADR-032](../decisions/ADR-032-conversational-checkout-and-no-agent-card-data.md)).

Owner decision 2026-12-03 (ADR-032, released in v0.28.0): one **conversational checkout**
for the remote MCP and the page's WebMCP tools, behind two adapters (`/mcp` by its token, `POST
/api/conversation/:tool` by the session cookie), paid by the shopper on Adyen's hosted page. Its
steps, answers, refusals and invariants are in [its own spec](conversational-checkout.md).
Owner decision 2026-12-04 (ADR-033): the one function that writes an order (`placeOrder`) also
takes that order's lines out of the account's bag when the checkout was made on the site
(`settleOrder`, `Order.bagSettled`, the checkout's ledger `bagUnits`); the browser settles its
own copy from `GET /api/checkouts/:id/outcome` ([account bag](account-bag.md)). It also numbers
the order, `ECFR` and a count (`Order.number`), shown on its receipt page ([storefront](agentic-storefront.md)).

## Data sources

| Source                                    | What is read                                                   | Owner | Freshness           |
| ----------------------------------------- | -------------------------------------------------------------- | ----- | ------------------- |
| `src/server/catalog/` (catalog, products) | Products, variants (colour, size), prices in EUR minor units   | Repo  | Shipped with build  |
| SQLite (`DATABASE_PATH`, `bun:sqlite`)    | Carts, checkouts, orders, OAuth clients/codes/tokens, grants,  | App   | Per request         |
|                                           | seen JWT ids, idempotency records, protocol trace, webhooks,   |       |                     |
|                                           | customers, customer sessions, account bags ([spec](account-bag.md)), passkeys, WebAuthn challenges, |       |                     |
|                                           | the Ask agent's records ([ask-agent](ask-agent.md)), the order count (`counters`), the cookieless counts ([storefront](agentic-storefront.md)) |       |                     |
| Adyen Checkout API v72 TEST               | `/sessions`, the one update (`PATCH`) that makes an express one | Adyen | Per call            |
|                                           | payable or hosted (`mode: hosted`), `/paypal/updateOrder`,     |       |                     |
|                                           | `/payments` (stored card), stored payment methods; never       |       |                     |
|                                           | `GET /sessions/{id}` ([ADR-034](../decisions/ADR-034-agentic-sessions-settled-by-webhook.md)) |       |                     |
| Adyen standard webhooks (HMAC)            | `AUTHORISATION`: the only thing that settles a session payment | Adyen | Asynchronous        |
| Agent client metadata document + jwks_uri | `client_id`, `redirect_uris`, `jwks_uri`, public keys          | Agent | Cached 5 min        |
| Platform profile named by `UCP-Agent`     | `ucp.version`, `ucp.capabilities`                              | Agent | Cached per URL      |
| `.env` (never read by tooling or agents)  | `ADYEN_API_KEY`, `ADYEN_MERCHANT_ACCOUNT`, `ADYEN_CLIENT_KEY`, | Owner | Boot                |
|                                           | `ADYEN_HMAC_KEY`, `PUBLIC_ORIGIN`, `DATABASE_PATH`, `PORT`     |       |                     |
| Deploy variable (public, optional)        | `WEBMCP_ORIGIN_TRIAL_TOKEN`, sent as `Origin-Trial` on pages   | Owner | Per request         |

From v0.3.2 the Render Blueprint sets `DATABASE_PATH=/var/data/agentic.sqlite` on a 1 GB disk;
before, every deploy or restart emptied orders, agents and grants.

## Inputs

- **Shopper (browser):** catalogue filters, variant choice, cart edits, delivery choice, Drop-in
  (Sessions flow; methods and look: [storefront](agentic-storefront.md)), consent decisions, spend limit,
  agent revocation, card save (zero-value auth). A guest buys without an account; consent, device
  approval, the account and card save need one. The consent page, where both sign-in flows end, tells the
  shopper in one sentence to allow only if they just asked this agent to connect (PAP 1.0 §10.8: a link
  or code can be sent by someone else). It is a short e-commerce screen: the agent's name, the account
  (email masked), one line per permission, a budget with presets (50, 150, 300, 1000 EUR) and a free
  amount, Allow and Deny; the client's host and where the browser returns sit in a folded "Details".
- **Customer account (browser):** sign-up `POST /api/customers` (email, name, a password of 12 to 128
  characters), sign-in `POST /api/session` (email and password), sign-out `DELETE /api/session`; Pay's
  email check and claim ([storefront](agentic-storefront.md)); passkeys: `POST
  /api/passkeys/register/options` and `/register/verify` while signed in, `POST
  /api/passkeys/login/options` and `/login/verify` to sign in, `DELETE /api/passkeys/:id`. The session is
  a cookie, `__Host-velune_session` on https (`velune_session` on a loopback http origin, where browsers
  keep no `__Host-` cookie), so it holds only on the host that set it. Every sign-in (password, passkey or a new account) also sets `__Host-velune_device` (`velune_device` on loopback http): a random token stored as its SHA-256 for the account, 90 days, kept after sign-out, the account's newest ten, one token for every account the browser signs in to (only a token this server gave is kept; `customers.test.ts` "a browser that switches accounts keeps one token, and the accounts keep their other browsers"), an account's failure count leaving the database once its 15 minutes end ("an account's failure count leaves the database once its window ends"); on https every page asked on
  another host (the service's `.onrender.com` name) is redirected (308) to the same path on
  `PUBLIC_ORIGIN` (`src/proxy.ts`). Passkeys use the public origin's host as RP ID; WebAuthn takes no IP
  address, so a loopback run uses `localhost` and passkeys work there only at `http://localhost:<port>`. The store names no list of key algorithms, so a new passkey is offered `@simplewebauthn/server`'s own: on Bun ML-DSA-44, ES384, EdDSA, ES256, then RS256, and the shopper's device picks the first it can make.
  The browser API reads no bearer token: an agent's token there binds nothing to an account.
- **Agent's instrument:** `complete_checkout` may carry a `saved_card` instrument (below), or an
  empty `payment.instruments` (or no `payment`), which hands the checkout to the shopper; an
  instrument that names nothing usable is a 400. **Retired (ADR-032):** any instrument in the
  list with `handler_id` `network_token` or a credential of `type` `network_token` is refused
  whole, before anything else, with 400 `network_token_retired`; its credential is never read.
- **Agent (HTTP):** UCP REST under `/ucp/v1` with `UCP-Agent: profile="<url>"`, `Request-Id`, and
  `Idempotency-Key` (UUID) on every mutation; MCP JSON-RPC 2.0 at `POST /mcp` with
  `meta["ucp-agent"].profile` and `meta["idempotency-key"]` (optional in MCP, honoured when sent);
  OAuth 2 (authorization code + PKCE S256; `private_key_jwt` for PAP clients, public clients
  registered by RFC 7591 for generic MCP clients); the device authorization grant (RFC 8628) for an
  agent whose browser cannot reach its own callback, for clients that declare it in `grant_types`;
  optional `Poppy-Session` (PAP 1.0 §5.2: `typ` `poppy-session+jwt`, ES256, the delegation in the
  JWT header's `poppy_dlg`, `aud` the issuer as one string, `htm`, `htu`, `ath`, `iat`, `jti`). A
  Session needs `Poppy-Version` 1.x; a missing one, or any other major version even without a
  Session, is `version_unsupported`. A `private_key_jwt` client assertion has one `aud` string,
  `iat` and `jti`, and lives at most 300 s; its `iat` may be at most 60 s ahead of the store's
  clock. Owner decision 2026-11-18
  ([ADR-016](../decisions/ADR-016-client-assertion-audience-for-mcp-clients.md)), against PAP 1.0
  §4.1, which allows only the issuer: that `aud` may be the issuer, the issuer with one final
  slash, or the exact token endpoint URL (RFC 7523 §3, OpenID Connect Core §9), so ChatGPT's MCP
  connector can sign in. An array or any other value is refused, and the refusal names the `aud`
  received. It may be signed with ES256, ES384, PS256, PS384, RS256 or EdDSA, as
  `token_endpoint_auth_signing_alg_values_supported` says: RFC 7523 leaves the algorithm to the
  server, and an MCP client known by its client metadata document (ChatGPT's, 2026-11-18) signs
  with none of PAP's two. Never `none` or an HMAC: the store holds only public keys. A Session's
  delegation keeps PAP's ES256 or PS384 ([ADR-038](../decisions/ADR-038-pap-sessions-need-p-256.md)).
  REST catalogue, carts and checkouts work anonymously, and so does `/mcp` for any client
  ([ADR-031](../decisions/ADR-031-guest-mcp-and-tool-level-sign-in.md)): a call with no token is
  a guest's, with the guest access of REST, and only an operation that needs an account answers
  401 with the resource metadata URL; `/mcp/code` keeps its sign-in. The store's own Ask agent
  reaches the same handler in-process (`handleHouseMcp`, on no route): without a token it is a
  guest, passing its shopper's site account; with its shopper's grant token, checked like any other
  ([ask-agent](ask-agent.md)). Client metadata documents must be
  https, except loopback ones while `PUBLIC_ORIGIN` is itself loopback (local runs and
  `scripts/pap-agent.ts`).
- **Outbound fetches (PAP 1.0 §3):** before fetching a URL an agent gave it (client document,
  `jwks_uri`, platform profile), the store resolves the host and refuses it when any address is
  loopback, private, link-local, unspecified, multicast, shared (`100.64.0.0/10`) or unique-local;
  loopback passes only while `PUBLIC_ORIGIN` is loopback. The fetch then connects to the address checked, with the host name in `Host` and TLS (no second resolution, F49), follows no redirect, decompresses nothing and counts the bytes as they come: 64,000 for a client document or key set, 256 KiB for a profile (F2). A client document and its key set are
  each cached 5 minutes; a signature whose key id the cached set lacks refetches the set once, at
  most once a minute per `jwks_uri`. Any failure to resolve, fetch or read them is
  `invalid_client`, saying only that the document could not be fetched or read or is too large, never the address or the status (F42). A redirect URI on a loopback host (`127.0.0.1`, `[::1]`, `localhost`, plain
  http) matches the registered one with any port, for any client (RFC 8252 §7.3).
- **Platform profile (UCP negotiation):** every REST request names its profile in
  `UCP-Agent: profile="<url>"`; an MCP `tools/call` may name it in `meta["ucp-agent"].profile`
  (deviation, decided 2026-11-17: generic MCP clients send none, so a call without one runs on the
  store's own capabilities). When the header and `meta` both name one, they must be the same URL.
  The URL is https (plain http only on loopback while `PUBLIC_ORIGIN` is loopback), a host name
  rather than an IP literal, without credentials, at most 2,048 characters. The store fetches it
  without following redirects, within 5 s and 256 KiB as sent (asked uncompressed; a compressed
  answer is `profile_malformed`, never inflated), and checks the platform profile shape: `ucp.version`
  a date, `ucp.services` and `ucp.payment_handlers` registries, capability entries with `version`,
  `spec` and `schema`, no private key member in `keys`. A profile is cached per URL for its `Cache-Control` `max-age` (at most an hour; 5 minutes without one; never with
  `no-store`), at most 1,000 at once; an entry keeps only the profile's version and the
  capabilities it shares with the store, never the profile itself. Its `ucp.version` must be
  2026-08-25. The negotiated capabilities are the store's and the profile's with the same name and
  a common version; an entry whose `schema` host, reversed, does not own its name is left out (UCP
  authority binding). Each operation belongs to one capability (`OP_CAPABILITY` in
  `src/server/ucp/ucp.ts`); it runs only when that capability was kept. The cheap checks (route,
  headers, body, Idempotency-Key) come before the fetch.
- **Resource indicators (RFC 8707):** `resource` on authorize, device authorization and token requests
  must be `PUBLIC_ORIGIN` (UCP REST), `${PUBLIC_ORIGIN}/mcp` or `${PUBLIC_ORIGIN}/mcp/code` ([Code
  Mode](code-mode.md)), compared after RFC 3986 normalisation (the origin's trailing slash is the
  origin; a query, fragment or other path is not), and may repeat; at the token endpoint it must also be
  one the grant was issued for, and it is checked before a device code or refresh token is spent. A
  token issued for one resource is accepted only there (401 `invalid_token` elsewhere); a token issued
  without one is accepted at all three. The refresh token always keeps what the grant gave: the
  resources named at authorization (none means all) and the approved scopes. A token request (code,
  device code or refresh) may narrow the access token to fewer resources and scopes, never the refresh
  token, so a later refresh can ask for the rest (PAP 1.0 §4.5, RFC 6749 §6). `scripts/pap-agent.ts`
  signs in without `resource`, since a PAP sign-in covers every resource, and names the MCP URL at the
  token request.
- **Scopes:** advertised under their UCP names, each with its PAP 1.0 §4.7 hint.

  | Scope                              | Lets the agent                                        | Changes      | Personal data |
  | ---------------------------------- | ----------------------------------------------------- | ------------ | ------------- |
  | `dev.ucp.shopping.cart:manage`     | create, update and cancel carts                       | reversible   | no            |
  | `dev.ucp.shopping.checkout:manage` | create, update, complete and cancel checkouts         | reversible   | yes (address) |
  | `ucp:pay`                          | pay with the account's saved card within the limit    | irreversible | yes (card)    |
  | `dev.ucp.shopping.order:read`      | read the orders it placed for the account             | none         | yes           |
  | `profile`                          | read the account's name and email                     | none         | yes           |

  The consent page shows each line above in words: the label, a pill for the change ("Read only",
  "Can be undone", "Can't be undone") and a mark when the agent sees personal data, never the scope
  name, on the connect step's one card ([storefront](agentic-storefront.md)); `poppy.json` and the OpenAPI flows add, for agents,
  whether the task works without the scope (PAP 1.0 §4.7): guest carts and checkouts need none,
  and the shopper pays without `ucp:pay` at `continue_url` or on a prepared payment page.
  The earlier names stay accepted, never advertised: `ucp:checkout` stands for the cart and
  checkout scopes, `ucp:orders` for `dev.ucp.shopping.order:read`. A token keeps the names it was
  issued with. A PAP agent (a URL `client_id` with `private_key_jwt`) must send `scope` in each
  sign-in request (PAP 1.0 §4.7), or gets `invalid_scope`; any other client that sends none,
  registered or a public URL client, is offered the cart, checkout and pay scopes (RFC 6749 §3.3
  allows a default). Decided 2026-11-17, delegated by the owner.
- **Device sign-in:** `POST /oauth/device_authorization` returns a device code, an 8-letter user
  code (`BCDF-GHJK` alphabet, RFC 8628 §6.1), `/device` as the verification URI, 600 s and a 5 s
  interval. The shopper types the code at `/device`, then sees the same consent page. A client
  whose `client_id` is a URL must sign its device requests (`private_key_jwt`): with no callback on
  its host, a public one could be started by anyone and shown as that host.
- **Agent in the shopper's browser (WebMCP):** when the browser exposes `document.modelContext`,
  every page but the shopper's own registers six tools that act as the page's buttons do, one of
  which opens the store's sign-in page: [WebMCP](webmcp.md). `/mcp` is apart.
- **Shopper in an agent host's UI (MCP Apps):** taps in the carousel or the bag call the UCP
  tools through the host on the shopper's grant: [MCP Apps widgets](mcp-apps-widgets.md#inputs).
- **Catalogue:** UCP's `filters.categories` (any of the listed ones) and `filters.price` (`min`,
  `max`, minor units) on search, lookup and product; the singular `category` this store read
  before stays accepted. Search pages with `pagination.limit` (10 by default, at most 50) and the
  opaque `pagination.cursor` it returned. Lookup takes at most 50 distinct ids. Product takes
  `selected` options and `preferences`, option names in priority order: when no variant matches
  them all, the last one is dropped first (UCP keeps the higher-priority selections).
- **Cart to checkout:** a create-checkout request with `cart_id` takes the cart's lines and buyer
  (UCP 2026-08-25 cart extension); its own `line_items`, and its `buyer` when the cart has one, are
  ignored, not parsed (`src/server/ucp/ucp.test.ts` "cart to checkout").
- **Amounts:** integers in EUR minor units, computed by the server from the catalogue and a claimed
  welcome offer ([ADR-020](../decisions/ADR-020-pay-identity-welcome-offer-and-seasons.md)). An agent
  never sends a price; any client-sent price or total is ignored.

## Outputs

- **Discovery:** `/.well-known/poppy.json`, `/.well-known/oauth-protected-resource` (and
  `/.well-known/oauth-protected-resource/mcp` and `…/mcp/code`), `/.well-known/oauth-authorization-server`,
  `/.well-known/ucp`. `poppy.json` gives `auth.scopes` as a map of scope to description and
  `auth.scope_hints` keyed by scope with both `changes` and `personal_data` (PAP 1.0 §3.1, §4.7),
  `tasks.endpoint`, and an MCP description that names the three ways to pay (saved card, the
  shopper at `continue_url`, the payment page `prepare_payment` gives). The UCP profile lists `dev.ucp.common.identity_linking` with `config.scopes` holding only
  `dev.ucp.shopping.order:read`, the one hard gate (an order placed through a linked agent); the
  other scopes are the optional layer in `scopes_supported`. `/ucp/v1/openapi.json` names every
  operation by its UCP `operationId`, refers to the UCP 2026-08-25 schemas, declares per operation
  whether a token is optional and which scope it needs, and lists the error statuses with examples.
  `/.well-known/ucp`, `/ucp/v1/openapi.json` and `/ucp/v1/handlers/saved_card.json` are published
  artifacts: `Cache-Control: public, max-age=300` and an `ETag` (304 on a matching
  `If-None-Match`, compared weakly as RFC 9110 says, since Render's edge sends the ETag back as
  `W/"…"`), never a redirect. Every other answer is `no-store`.
- **UCP catalogue:** products and variants carry `description: {plain}`. Search returns
  `pagination {has_next_page, cursor when there is a next page, total_count}`. A lookup variant
  appears only with its `inputs`: `exact` for a variant id, `featured` (the product's first
  available variant, else its first) for a product id; each product appears once; an unknown id is
  an `info` `not_found` message whose content is the id, still 200. Product returns the requested
  variant first, `selected` (that variant's options, the featured one's, or the asked ones after
  dropping options by `preferences`), the variants matching it, and `options` whose values carry
  `available` and `exists` against `selected`; an unknown id is 200 with `ucp.status` `error` and
  `not_found`.
- **UCP orders:** `fulfillment {expectations: [], events: []}` (nothing ships in this demo) and per
  line `quantity {original, total, fulfilled: 0}` with `status: processing`.
- **UCP:** Checkout statuses `incomplete`, `requires_escalation` (with `continue_url`),
  `ready_for_complete`, `complete_in_progress`, `completed` (with `order {id, permalink_url}`),
  `canceled`; `totals` with exactly one `subtotal` and one `total` (and one negative `discount` and a
  free tote line under a welcome offer); `messages` with `type/code/content/severity`.
- **Payment handlers:** the profile and every UCP answer list one, `saved_card`
  (`com.payments-playground.saved_card`). `/ucp/v1/handlers/network_token.json` answers 410
  `network_token_retired` with what replaced it (`replaced_by`), `no-store`.
- **Payment:** a signed-in agent with `ucp:pay` within the spend limit pays with one of its
  account's saved cards: `/payments` with `storedPaymentMethodId`, `shopperInteraction: ContAuth`,
  `recurringProcessingModel: UnscheduledCardOnFile`, the account's `shopperReference`. The
  idempotency key is bound to the checkout attempt and the metadata carries `channel: agent`. A
  signed-in agent over its limit gets `requires_escalation`, and the shopper pays or approves at
  `continue_url`; the `spend_limit_exceeded` message also names `manage_url`. A signed-in agent's
  checkout carries `agent_budget` {`spend_limit`, `spent`, `remaining`, `manage_url`}, read from the grant when
  the answer is built; `complete_checkout` judges and renders its status from that same re-read grant, so the
  status and `agent_budget` agree when the limit changed during the request; `manage_url` is
  `/account#agent-<grant id>`, which opens the account page on that agent. Only the account's signed-in shopper
  changes the limit there, from 0 to 1000 EUR as at consent (a value that is not a number is stored as 0);
  raising it needs the account password or one of its passkeys again (owner, 2026-11-18), lowering it or
  disconnecting does not, and a disconnected agent's limit no longer changes (409). A change the account page
  took for a lowering, on a limit read before another tab changed it, gets `confirmation_required` and opens
  the same password or passkey form. Adding a passkey needs the same proof, since a passkey can confirm a raise.
  The account page names the limit as a total that includes what was spent, shows what a typed limit would
  leave the agent, adds 50, 100 or 300 EUR to it on a tap, saves on the keyboard's OK any total to the cent
  (the form skips the browser's step check), keeps Save off while unchanged, and says what the agent can spend
  after a save: a shopper who typed the current limit to "raise" it saw nothing happen (owner, 2026-11-25;
  `src/lib/budget.test.tsx`). The cap applies when a limit is written: a limit set above 1000 EUR before
  v0.5.3 stays until the shopper changes it. The change applies to the agent's next payment attempt on the
  same grant, keeps what was spent and needs no new sign-in; a payment the shopper makes at `continue_url`
  never counts against the agent's limit. An agent that completes with no instrument hands the checkout over: from then on
  agents see it `requires_escalation` (`shopper_pays`) and the shopper pays at `continue_url` in Drop-in. A checkout
  whose only missing detail is the receipt's email (an agent shopping as a guest) asks for it there:
  `POST /api/checkouts/:id/email` `{ email }` fills that gap once, never replaces an email already set or an
  account's, and answers 404 for another account's checkout (`src/server/accounts/customers.test.ts`, "takes one at
  its link, once"); a signed-in viewer's page posts the account's email at once. Delivery (owner, 2026-11-26):
  standard (4.95 EUR, free from 100 EUR), express (9.95 EUR) or a pickup point (free), to a demo address or pickup
  point on ordinary French streets (`src/lib/delivery.ts`), preselected; `POST /api/checkouts/:id/delivery` `{
  method, placeId }` (open, not held, the viewer's or no account's; else 400 `invalid_delivery`, 409, 404 for another account, or 401 `sign_in_required` for an account's checkout read with no session, as `/email` and `/lines` answer: the view then carries `needsSignIn` and the page offers sign-in back to this checkout, ADR-031 decision 6; owner, 2026-12-03, a signed-in agent's `continue_url` opened signed out). The
  fee is the `fulfillment` total; no choice is standard to the first address; the payment and the order keep the
  delivery they priced, and another place at the same price chosen before Pay is taken at the claim
  (`commerce.test.ts` "delivery", `src/lib/delivery.test.ts`). The chat's "Arrives by" counts from the order's
  `createdAt` (`arrivesBy`). Drop-in's `beforeSubmit` first claims it (`POST /api/checkouts/:id/pay-intent` `{
  sessionId }`); 409 `payment_in_progress` or `checkout_changed` (the page reloads) stops the payment. The form's result is Adyen Web's `onPaymentCompleted` or `onPaymentFailed`, sent to no route: accepted, the page says so and reads the checkout every 1.5 s until the webhook's order opens the order page; refused, the same form takes another card on its session (ADR-034). The page
  follows the shopper's one bag (Ask spec): it refreshes when its checkout changes, and a `web`
  checkout takes the bag's lines through `POST /api/checkouts/:id/lines` `{ lines }` (open, not
  held, the viewer's or no account's; else 409 or 404). A person reads every refusal in plain words:
  these routes answer `{ error: <sentence>, code }` and the view's messages carry the same sentence
  (`src/lib/shopper-words.ts`), never the agents' text. The view adds `signedIn`, `delivery` and, on a
  guest's checkout or the viewer's own, `accountEmail`.
- **Checkout status for an agent:** with lines, a buyer email and payments configured, a guest's
  checkout is `ready_for_complete` (to hand over, or for the payment page) and a signed-in agent's is
  too while the total fits its remaining limit, unless it was handed to the shopper; `payment.instruments` lists the account's saved
  cards when the token has `ucp:pay`.
- **Channels:** every checkout, payment and order records `channel` (`web` or `agent`), the
  account (`customerId`) when there is one, and for an agent the client; records made before
  v0.4.0 read as `agent` when an agent made them, else `web`. UCP and MCP never reach a `web`
  checkout (404), one made by the shopper's browser before v0.4.0 included, and an agent reads a cart, checkout or order only for its own client and account. A cart or checkout made without a token is read by whoever holds its id, so its `buyer` answers only the request that set it, never a later read, and once an account took it on the site another account's agent no longer reaches it (owner, 2026-12-03).
- **Back Office:** `/back-office` with tabs in the URL (`?tab=`): Overview (counts of orders,
  payments Authorised and refused, connected agents, webhooks, the last server error (5xx), the
  latest ten events), Orders, Payments, Agents (every grant: agent, account, permissions in words, limit,
  spent, remaining, state, last use), Log and Webhooks. Lists are pages of 25 (`?page=`, Log also
  50 or 100 with `?per=`) with a pager; a page past the last shows the last, anything not a
  positive integer reads as 1. Log filters: channel, actor, status class (`2xx`, `4xx`, `5xx`),
  path text and reference; each entry opens its redacted detail. An order opens its timeline: the
  trace entries that name it, its checkout or its payments, oldest first. Page and API sit behind the console's password sign-in (owner, 2026-12-03; [Ask](ask-agent.md) invariant 13): 404 without a console password, signed out the password form or 401;
  screens are shared in demos, so every email in it stays masked (first letter,
  `•••`, domain). `GET /api/back-office` keeps its fields and takes `page`, `per`, the same filters
  and `channel`; its `trace` is the requested page, with `trace_total` and `trace_pages`.
- **Docs** (owner, 2026-12-04: "simplifie et rend la doc lisible et abordable ... qui explique
  exactement les différents flow"; then "enleve tout texte inutile ... The 5 Journey, reste
  concis"): `/docs` explains the store's five journeys, one page each, and nothing else: the
  classic store (`/docs/store`), Ask Lune (`/docs/lune`), WebMCP (`/docs/webmcp`, with a
  browser agent's use case and the owner's capture of ChatGPT's sign-in sheet), the MCP app
  with Code Mode (`/docs/mcp`) and Poppy (`/docs/poppy`: what it is, who uses it today). The
  overview is titled "The 5 journeys": one sentence, then per journey its driver, its sign-in
  and its payment, then the endpoints. Each page keeps one shape: a short introduction, one
  sequence diagram drawn in SVG from the theme's tokens with the same steps as text (Next and
  Back), a "Summary" of two or three lines, a few notes, a "Try it" panel and the Back Office
  log links (`src/components/docs/content.ts`). A title, a note's title or a label is a name
  of at most four words. The capture is a static import, bundled with the build, because the
  image copies no `public/` folder. Try it reads, from the visitor's browser,
  only public documents of this origin (`/.well-known/poppy.json`, `/.well-known/ucp`,
  `/.well-known/oauth-authorization-server`, MCP `tools/list` as a `POST` without cookies);
  nothing it sends pays, signs in or changes state. The earlier pages redirect: `/docs/ucp`,
  `/docs/code-mode` and `/docs/chatgpt` to `/docs/mcp`, `/docs/adyen` to `/docs/store`. The UCP
  profile's `saved_card` handler points its `spec` at `/docs/mcp#saved-card-handler`;
  `#network-token-handler` there says it is retired. The Docs offer no download of the
  ChatGPT plugin ZIP (the route itself stays: [MCP Apps widgets](mcp-apps-widgets.md)).
  `/agents` is a short "Connect your AI agent" page for shoppers: the MCP address with a copy
  button, three steps, ChatGPT, other MCP hosts, the device code and WebMCP, linking to the Docs.
- **MCP Apps UI and plugin package:** the carousel and bag UI resources, the `personal-stylist`
  prompt and the plugin ZIP: [MCP Apps widgets](mcp-apps-widgets.md#outputs).
- **Account:** the header shows "Sign in" or the initial menu (desktop and mobile). A browser seen signed
  in keeps the cookie `velune_known=1` (no personal data, 400 days, kept after sign-out and an ended
  session): sign-in then reads "Welcome back", sign-up offers "Sign in instead", and the receipt fields
  offer sign-in. It decides nothing. `/sign-in` and the Ask receipt block share `src/lib/signIn.ts`.
  `/account` shows overview tiles, agents (state from `agent-status.ts`, UTC dates, `#agent-<grant>`),
  orders (pages of 10), saved cards and security (passkeys, sign-out). Card saves and `/checkout/[id]`
  Drop-in return through `/api/return` (`GET`/`POST`, validated `/account` or `/checkout/chk_*` target,
  session lookup by ref), pass the public `clientKey`, defer unmount off Adyen's callback tick, retry
  card refresh once in production, and fall back to `app/error.tsx` on UI error.
- **Task coverage (PAP 1.0 §9):** `GET /poppy/tasks` gives every caller the same document, a
  published artifact (`public, max-age=300`, ETag): `excluded_tasks` and `feedback.endpoint`
  (`/poppy/feedback`), no `skill_index`. The excluded tasks: creating an account, saving a card
  and changing an agent's spend limit, which only the shopper does on the website (a `web`
  reference to `/sign-up` or `/account`); paying with a plain card number, whose alternative is a
  saved card, the shopper at `continue_url` or the payment page (`mcp` and `openapi` references
  to the complete operation); returns and refunds, with no alternative. `POST /poppy/feedback` takes `task` (1 to
  200 characters) and `description` (1 to 2,000), answers 202 with no body and records the
  report in the trace (channel `pap`), attributed to the client of a verified Session, else to
  "unverified agent"; the text is shown, never acted on. Both check `Poppy-Version` and a
  `Poppy-Session` when one is sent, with PAP's JSON errors, and share the agents' limit per
  address. They need no access token; when one is sent, the Session's `ath` must cover it.
- **Sign-out (RFC 7009):** revoking a live refresh token at `/oauth/revoke` revokes its grant, so every token of that sign-in stops and the account shows the agent disconnected; revoking an
  access token, or a refresh token already replaced, stops that token only. **Reuse (RFC 9700 §4.14.2, RFC 6749 §4.1.2):** at `/oauth/token`, a refresh token already replaced, or a code already exchanged for tokens, presented again by its own client revokes its grant, since the store cannot tell which holder is the shopper's agent; a code counts only once the replay passes the code's TTL, `redirect_uri` and PKCE checks, since the grant is shared by every sign-in of the agent on the account (ADR-031) and a thief holding only the code must not end it; the shopper connects the agent again. The answer is the same `invalid_grant` as before, and the trace (channel `oauth`, the grant as `ref`) says `refresh_reuse_detected` or `code_reuse_detected`. A code replayed after its TTL or with a wrong verifier or `redirect_uri`, a code burned without giving tokens (wrong verifier, `redirect_uri`, `resource`, revoked grant), a refresh token revoked at `/oauth/revoke` without a rotation, another client's token or code, or a grant already revoked ends nothing.
- **Signals:** an anonymous open checkout carries an `identity_optional` info message naming the
  agent's three choices: no instrument to hand the shopper `continue_url`, the payment page
  (`prepare_payment`), or signing in for the account's saved card.
- **Refusals:** `invalid_session` 400 (an expired or invalid delegation included; the store
  remembers no ended Session, so it never answers `session_ended`): PAP's JSON body at
  `/poppy/*`, a UCP error body (`unrecoverable`) on UCP REST, and a JSON-RPC error `-32000` with
  `data {code, content}` on MCP (PAP's UCP extension §9); `version_unsupported` 400 keeps PAP's
  JSON body everywhere (PAP 1.0 §3.4); profile negotiation (UCP error body with
  `continue_url` the store's home page on REST, JSON-RPC `-32001` with `data {code, content,
  continue_url}` on MCP): `invalid_profile_url` 400 (missing, malformed, refused, or header and
  `meta` naming different profiles), `profile_unreachable` 424, `profile_malformed` 422,
  `version_unsupported` 422, and `capabilities_incompatible` as a 200 error body (an MCP result);
  `request_too_large` 400 (MCP `-32602`) for a lookup over 50 ids; `invalid_pagination` 400
  (MCP `-32602`) for a bad `pagination.limit` or `cursor`; `invalid_target` (OAuth)
  for a resource the store does not serve or the grant was not issued for; on UCP REST
  a UCP error body (`ucp` and `messages` only) with `identity_required` 401 or
  `insufficient_scope` 403, whose `WWW-Authenticate: Bearer` carries `realm` (the issuer),
  `resource_metadata`, `error` when a token was sent, and on 403 the operation's full `scope`; on
  MCP the same 401 (a bad token, or no token where an account is needed) and 403, same challenge,
  carry a JSON-RPC error `-32000` with `data {code, content}`, a tool result only for a host that asks
  it ([chatgpt-app](chatgpt-app.md), Outputs), and 429 carries `data.retry_after` with `Retry-After`;
  `invalid_scope`/`invalid_client`/`invalid_grant`/`unauthorized_client`, and for the device
  grant `authorization_pending`, `slow_down`, `access_denied`, `expired_token` (OAuth);
  `rate_limited` 429 on `/oauth/authorize`, `/oauth/register`, `/oauth/token` and `/oauth/revoke` past the agents' limit per address;
  `invalid_request` 400 for a feedback report that is not a JSON object with both strings in
  bounds; 409 idempotency key reused with another body, 404 unknown or foreign resource. A 401 or 403 is never stored under its Idempotency-Key: the
  operation did not run, so the same key with a better token runs it. Answers are kept a day, 1,000 per actor and 50,000 in all (past that a new key gets 503 `temporarily_unavailable` without running), the scope and the key as SHA-256 digests (F10). Stored answers belong to
  the agent client and the account together: one client acting for two accounts never gets one
  account's answer replayed to the other (`src/server/accounts/customers.test.ts`).
  Payment instruments: `unsupported_handler` 400 for a handler other than `saved_card`,
  `unknown_instrument` 400 for a saved card that is not the account's or an instrument with no id (the `saved_card` handler asked with no token is `identity_required` 401, without `ucp:pay` `insufficient_scope` 403, both naming `dev.ucp.shopping.checkout:manage ucp:pay`), `network_token_retired` 400 at
  `$.payment.instruments` for a body that still carries a network token (nothing paid, no
  attempt counted, the checkout unchanged, no sign-in asked first).
  Accounts: `invalid_login` 401 (one answer for an unknown email and a wrong password),
  `email_taken` 409, `weak_password` 400, `sign_in_required` 401 on `/api/account/*` and passkey
  registration, `too_many_attempts` 429 after ten failed sign-ins (per address, and per account from a browser that never signed in to it, else per that browser; a password confirmation counts the same way), and after 30 sign-ins of any outcome per address or IPv6 /64 a quarter hour (F51; `customers.test.ts` "right passwords count too: thirty sign-ins per address and /64 a quarter hour"; an account keeps its twenty newest sessions, "an account keeps its twenty newest sessions"),
  `rate_limited` 429 past 20 Drop-in and card-save sessions a minute per address, checkout creations (`POST /api/checkouts`) sharing that budget (F12; a checkout that expired a day ago with no attempt, payment or order is swept, with or without an account), and past 20 passkey
  sign-in starts, `invalid_passkey` 401. Raising an agent's limit at `/api/account/grants/:id`
  without a confirmation is `confirmation_required` 401; a wrong password there is
  `invalid_login` 401 and counts toward the sign-in limits; a passkey confirmation takes a
  single-use challenge from `/api/account/confirm/options` (`no_passkey` 409 for an account with
  none) and must be one of this account's passkeys, verified on the device (`invalid_passkey`
  401); a disconnected agent's limit is `agent_disconnected` 409. Passkey registration options
  take the same `confirm` and answer the same refusals. Consent and `/oauth/device/verify` without a session
  answer 303 to `/sign-in?next=…`, which returns only to a path on this site: `next` must start
  with `/`, hold no control character, space or backslash, and resolve to a path of this origin
  that does not itself start with `//` (dot segments collapse while parsing; `src/lib/session.test.ts`).

## Invariants

1. TEST only: endpoints are fixed to `*-test.adyen.com`; a client key must start with `test_`.
2. The server computes every price, total and currency; the order state comes only from Adyen's
   answers and HMAC-valid webhooks. Each payment record keeps the lines its amount was priced from,
   and the order is placed from those lines, not from the checkout, which stays editable while a
   Drop-in session is open. When Adyen reports an amount other than the one sent, no order is
   placed and the checkout is held with `amount_mismatch`. Payments are found by reference or
   session id, never inside a window of recent rows. A late refusal of an earlier attempt (another
   PSP reference) neither reopens the checkout, gives budget back nor undoes a later payment.
3. An agent pays with a saved card only with a valid access token carrying the checkout and pay
   scopes (a token without the checkout scope cannot complete at all: 403), a grant that is not
   revoked, a card of the grant's account, and a total at or under the grant's remaining limit;
   no agent pays without them, and a guest agent never pays itself; otherwise
   `requires_escalation`. The grant is re-read after the card lookup and the total is reserved on it
   when the checkout is claimed, with nothing awaited in between, so completes on several checkouts
   at once cannot together pass the limit. The store's own assistant also needs the total the shopper tapped Pay beside or last had in view, which its chat last showed, to be this one, else `total_changed` and nothing is sent ([ask-agent](ask-agent.md) invariant 2). Each reservation is settled once, on its own grant: a refusal, in the answer or by webhook (even after another payment's order), an answer asking for a shopper's step (a
   redirect or a challenge, which the store shows to no one), or Adyen turning the request away on its first sending (400, 401, 403, 422) gives it back, and a success webhook after that charges it again, whichever
   payment placed the order. An unknown outcome (no answer, a 5xx, 408, 409, 429, error 704, `transient-error`) keeps it held until the webhook or a retry under the same key to Adyen (and a new `idempotency-key` to
   the store) answers; that retry is the same payment, counted once, and another bag or card is a new one that needs its own room (`commerce/agent-limit.test.ts`). The synchronous answer re-reads the payment and the
   checkout first: after a webhook placed the order or held a mismatch during the call, it places no other.
4. A checkout is paid at most once: it is re-read after the card lookup and `complete_in_progress`
   is claimed before the call with nothing awaited in between, so two completes at once send one
   payment; the idempotency key is `agent-pay-<checkout id>-a<attempt>`; a refusal opens a new
   attempt, an unanswered payment retries its key and record for the same bag and card until refused; a
   completed checkout is immutable; a repeated webhook places one order, none on a mismatch.
   One payment at a time across channels: a pay-intent holds the checkout 15 min (a browser not signed in to an account's checkout starts at most three payment forms and three holds on it, its re-claims never moving a hold's end, then 401 `account_sign_in_required`, F46; `lock.test.ts` "a browser signed out of the account starts three forms and three holds on its checkout, 15 minutes each"); meanwhile an
   agent's complete sends nothing (`payment_in_progress`), edits and cancels refuse, a new Drop-in
   session (another tab) refuses so the held attempt stays current, and an agent's claim refuses
   pay-intents; one account pays one checkout at a time (an agent's complete or a pay-intent on
   another checkout of the account refuses with `payment_in_progress` while one is held or in
   progress, for 15 min at most; a hold its signed-in browser claimed on a guest's or another
   account's checkout counts too, until that payment is released or refused or an agent pays the
   checkout); a failed payment reopens the checkout only with no order or held mismatch and no
   other payment on it that may still pay (an agent's call in flight or left pending), whichever fails last; a
   form's payment is settled by its `AUTHORISATION` webhook alone, no route takes a result from the browser and
   `GET /sessions/{id}` is never called ([ADR-034](../decisions/ADR-034-agentic-sessions-settled-by-webhook.md));
   a session priced before an edit gets `checkout_changed`; a refusal webhook ends only its own hold, and so does an express session that gave no browser the data that pays ([storefront](agentic-storefront.md) invariant 17)
   (`commerce/lock.test.ts`, `commerce/express-orders.test.ts`; `docs/KNOWN_LIMITS.md`).
5. Every PAP MUST that applies to the merchant side maps to a test (matrix in the app's
   `src/server/pap/conformance.test.ts`).
6. No secret, token, client assertion or stored payment method id appears in the trace, logs or
   pages unredacted. A trace row keeps 200 characters a field and 4,096 of detail (50 keys an object), and the table its newest 10,000 rows; a webhook delivery's unsigned items, however many, leave one summary row (F1, F5; `security.test.ts`).
7. A token acts only within the scopes the shopper approved; a legacy name grants exactly the UCP
   scopes it stands for, and every operation's scope is declared once and used by both the check
   and the OpenAPI description. Consent only narrows what was asked. Reading an order needs a
   token (the hard gate) and returns only orders placed through that token's client for that
   token's account; any other id, a shopper's own order included, is 404. A cart or checkout made
   through a token is likewise visible only to the same client for the same account.
8. A device code is single use, expires after 600 s, and yields tokens only after the shopper
   approved its user code; polling too fast answers `slow_down` and adds 5 s. Wrong user codes are
   limited per address and in total (1,000 addresses kept). `/oauth/authorize`, `/oauth/register`
   and device starts share the agents' 240 a minute per address. Against many addresses the store
   caps device requests (1,000, deleted a lifetime after expiry; live ones 10 per address and 20 per client, 429 past either, the store's own agent with 200 more, F4), open consent requests (1,000, 20
   per address or session, S256 `code_challenge`, `state` ≤ 2,048, answered or expired out first;
   past a cap `temporarily_unavailable`) and clients no active grant or open request uses (1,000
   registered with ≤ 10 `redirect_uris` of 512 characters, 1,000 cached metadata documents; oldest out). A `client_name` that reads as the store's (`velune` once accents, case, separators and look-alike letters are folded) is refused, registered or in a client document, so no client looks like the store's own agent; a name in another script stays allowed (F29).
9. WebMCP tools never pay, read orders, touch consent and grants or take a credential, and none
   registers on `/account`, `/consent`, `/device` and `/back-office`: [WebMCP](webmcp.md#invariants).
10. Every per-address limit (UCP, `/mcp`, the OAuth endpoints, wrong user codes) counts one
    client address, `clientIp` in `src/server/protocol.ts`: `CF-Connecting-IP`, which Cloudflare
    in front of every public Render web service writes over any copy the caller sent; without it
    the last `X-Forwarded-For` entry, the one the nearest proxy appended (Next.js sets the
    socket's address when none came); with neither a valid address, one shared `local` client.
    The first entry of a longer chain is the caller's to write and never counts, so a forged one
    neither escapes a limit nor gets another address limited. `packages/platform`'s
    `clientAddress` applies the same rule for Digital and styling (`src/server/security.test.ts`
    "client address", `src/server/oauth/device.test.ts` the two forged-entry tests); the limiter tracks ≤ 10,000 addresses.
11. A platform profile is fetched only under the guards above, and only after the rate limit and
    the token check; a profile that cannot be fetched, read or negotiated stops the request before
    any operation runs, and that refusal is never stored under an Idempotency-Key (`src/server/ucp/profile.test.ts`).
12. A token works only at the resource it was issued for; a refresh token keeps every resource and
    scope of its grant, so narrowing one access token never narrows the next; a `resource` the
    store does not serve never yields a code or a token (`src/server/oauth/oauth.test.ts` and
    `src/server/oauth/device.test.ts`, "resource indicators").
13. A Session is accepted only with its delegation in the JWT header, signed by a key the client
    publishes, unexpired, and only with `aud` equal to the issuer; a delegation in the claims, an
    `aud` array, the MCP URL as `aud` or a `cnf.jwk` that is no usable key is `invalid_session`. Its `jti` is remembered until its
    `iat` can no longer pass the 300 s check (`max(now, iat) + 300 s`), so it is accepted once (`src/server/pap/conformance.test.ts`).
14. A customer session is 32 random bytes in an HttpOnly, SameSite=Lax cookie (Secure and
    `__Host-` on https), stored only as its SHA-256 with its sign-in time and last proof
    (`createdAt`, `confirmedAt`: the password, or a passkey whose device verified the user; a chat payment needs one under 60 minutes old,
    [ADR-021](../decisions/ADR-021-durable-ask-grant-step-up-and-in-chat-checkout.md)), valid 7 days and deleted at sign-out; a
    password is stored only as an argon2id hash; a passkey's challenge is used once within 5
    minutes, and the store holds 10,000 of them, each requester (an address or IPv6 /64, or the account) at most 20, its oldest giving way (F44; `customers.test.ts` "one client keeps at most twenty passkey sign-in starts; another client still starts one"). A passkey response that names another site's page around the store (`topOrigin`) is refused, when the passkey is made and when it signs in; so is a counter that goes back, while one that stays 0, as synced passkeys send, signs in each time (`customers.test.ts`, "passkeys"). A sign-in attempt counts per address and per account before the password is checked,
    and a right password takes its count back, so ten failures, a burst included, refuse that address
    or account for 15 minutes; an account's count is in the database, out of reach of a flood of
    addresses, and an email is never a key in memory. A browser that signed in to the account before (its `velune_device` token) counts apart from it, so strangers' failures never lock the account out of that browser; a password confirmation counts with that browser's sign-ins, or with the account's when the session's browser holds no token (F43; `customers.test.ts` "a browser the account signed in on still signs in once strangers used up its tries", "strangers' failed sign-ins never refuse a password confirmation from a browser the account signed in on", "session freshness" too; `network-token.test.ts` "wrong passwords at the confirmation count toward the account's sign-in limit").
15. A grant belongs to the customer who approved it, and consent or device approval without a
    signed-in customer grants nothing; a grant without a customer authenticates nothing. A client has
    one live grant per account ([chatgpt-app](chatgpt-app.md), invariant 6), and an account at most 100 (`access_denied` past it). The account page lists every grant of the account, looked up
    by account rather than among the newest grants of the store, so each stays revocable
    (`src/server/accounts/customers.test.ts`, "agents act for an account").
16. No agent brings card data (ADR-032). A body that still carries a network token, alone or
    beside a saved card, selected or not, is refused 400 `network_token_retired` before anything:
    no payment, no attempt, no reservation, never the saved card in its place, and its credential
    is never stored, traced, logged or returned (the idempotency record keeps it only as an HMAC
    whose key never reaches the database). No published contract names it, and its schema
    address answers 410. A checkout handed to the shopper takes no instrument from agents
    (`src/server/payments/network-token.test.ts`).
17. A signed-in agent's saved-card payment is reserved on its grant's limit before Adyen is
    called, as invariant 3 describes (`src/server/payments/network-token.test.ts`).
18. Drop-in shows saved cards, and the checkout shows its buyer whole, only to the checkout's own
    signed-in customer; a checkout no account holds gives whoever holds its link a masked buyer (UCP and MCP: none, but to the request that set it), an account that takes one (on the site, or its agent from a cart or by paying it) brings its own contact and is asked the address again, even when the guest's email is the account's: sign-up confirms no email, so a match proves nothing (F32; this replaces the owner's 2026-12-03 email match). An email sent to such a checkout, from a page or a conversation, starts its contact again, the name and phone left there dropped (F6), and a guest pays without
    stored-card fields. The browser API ignores bearer tokens (`src/server/accounts/customers.test.ts`, "web channel").
19. The store connects to an agent-given URL only after its host resolved to public addresses
    alone (loopback too on a loopback store), and a failure there is `invalid_client` or a profile
    refusal, never a 500 (`src/server/core/outbound.test.ts`; `src/server/pap/conformance.test.ts` "§3";
    `src/server/ucp/profile.test.ts`, "fetching the profile").
20. On MCP an authorization failure is never a successful answer: HTTP 401 or 403 with the REST challenge, or for a host
    that asks it a tool error (`isError`) carrying that challenge ([chatgpt-app](chatgpt-app.md), invariant 4), never
    stored under an idempotency key. A call without a token is a guest's, with or without a Session ([ADR-031](../decisions/ADR-031-guest-mcp-and-tool-level-sign-in.md)):
    a guest's access, no saved card or order (`src/server/ucp/identity.test.ts`, "MCP").
21. Revoking a live refresh token revokes its grant: no token of that sign-in authenticates again
    (`src/server/oauth/oauth.test.ts`, "sign-out").
22. A client assertion is verified only with a key the client publishes and one of the six
    asymmetric algorithms; one signed with an HMAC, or not signed, is `invalid_client`, and a
    Session whose delegation is signed with anything but ES256 or PS384 is `invalid_session`
    (`src/server/oauth/oauth.test.ts`, "client assertion algorithms"), as is a Session signed with anything but ES256 (`src/server/pap/conformance.test.ts`, "alg other than ES256").
23. A client assertion's `aud` is exactly the issuer, the issuer with one final slash, or the token
    endpoint URL, as one string (ADR-016); an array, another endpoint, another host or no `aud` is
    `invalid_client`, and the refusal names the received `aud` in printable ASCII without `"` or
    `\`, at most 200 characters, or says "no aud"; the same holds at the revocation and device
    authorization endpoints, and a successful token request's trace names the form used
    (`src/server/oauth/oauth.test.ts`, "assertion audience").
24. An agent over its remaining limit is escalated with `manage_url` named, and never reaches
    Adyen; only the grant's own signed-in shopper changes its limit, raising it only after the
    account password (a wrong one counts toward the sign-in limits) or one of its own passkeys on a
    single-use confirmation challenge of that account, at most 1000 EUR, never on a disconnected
    agent; a session alone cannot add a passkey either (`src/server/accounts/customers.test.ts`, "a session
    alone cannot add a passkey"); the trace names how a raise was confirmed; the new limit binds the next payment on the
    same grant, what was spent stays, and the answer's `agent_budget` shows the spend after its
    own charge; a limit posted as NaN is stored as 0, and `complete_checkout` on a token checked
    before the limit was lowered answers `requires_escalation` with the lowered `agent_budget`
    (`src/server/payments/network-token.test.ts`, "agent budget").
25. The Back Office pages every list on the server: page and size come only from `page` (a
    positive integer, else 1, past the last page the last) and `per` (25, 50 or 100, else 25);
    filters narrow the count and the page together; no email appears unmasked in its HTML or in
    `GET /api/back-office`, whatever shape the store accepts (any `x@y.z` without spaces, so a
    non-ASCII name or a numeric top-level domain too), an agent's own name included; signed out of the console, the page
    is the password form and the API a 401, both a 404 without a console password (`src/server/back-office/back-office.test.ts`).
26. The consent page names each requested permission in words with its change pill and personal
    data mark, never a scope name, keeps the one-sentence warning, sends `spend_limit_eur` 0
    when `ucp:pay` is not asked, and has Allow as its first submit button, the one Enter in the
    budget field presses (`src/components/ConsentForm.test.tsx`).
27. The Docs are the five journey pages and no other: each renders on the server with its
    diagram's steps as text, an introduction before the diagram and a summary of two or three
    lines after it, titles of at most four words, no dash a reader would trip on and no mention
    of the store's owner; the pages say "Adyen Sandbox" for Adyen's TEST environment; the only
    picture is the capture on the WebMCP page, with a text alternative and a caption; an earlier
    page's address redirects; no page offers the plugin ZIP; their Try it panels send only a `GET` of this origin's public documents or a
    `POST` of MCP `tools/list` to this origin's `/mcp` (`src/components/docs/docs.test.tsx`).
28. to 30. The MCP Apps widgets and the plugin ZIP: invariants 1 to 3 of
    [MCP Apps widgets](mcp-apps-widgets.md).
31. A shopper never reads a text written for agents: every code the commerce code raises has a
    plain sentence that names no field, code or state, and an unknown code reads as a general
    sentence (`src/lib/shopper-words.test.ts`; `src/server/browser-words.test.ts`).
32. Every request body is read once in `handle`, bounded: past 256 KiB, chunked or not, 413; a compressed one (a `Content-Encoding` other than `identity`) is 415 `unsupported_encoding` unread; a GET or HEAD body is never read (`src/server/security.test.ts`).
33. A refresh token already replaced, or a code that already gave tokens replayed within its TTL with its `redirect_uri` and the right verifier, presented again by its own client revokes its grant, so no token of it authenticates again, with the same `invalid_grant`; a code replayed after its TTL or with a wrong verifier or `redirect_uri`, a code burned without giving tokens, a refresh token revoked at `/oauth/revoke` without a rotation, or another client's token, revokes nothing (`src/server/oauth/oauth.test.ts`, "a refresh rotates the refresh token"; `src/server/oauth/reuse.test.ts`, "a code replayed after it gave tokens ends the grant and every token it gave", "a code burned without giving tokens, presented again, ends nothing", "a code that gave tokens, replayed expired, with a wrong verifier, ends nothing" and its three siblings (within its TTL with a wrong verifier, expired with the right verifier, a wrong `redirect_uri`), "another client presenting a replaced refresh token ends nothing", "a refresh token revoked at /oauth/revoke without a rotation, presented again, ends nothing", "a refresh token replaced by a rotation and then revoked at /oauth/revoke still counts as reused").

## Determinism

Deterministic: catalogue, pricing, state machine, token checks. No model runs in this app; the agent
is whatever LLM the shopper points at it.

## Acceptance checks

- `bun run --cwd apps/adyen-agentic-commerce check` (types, `bun test` with the Adyen double from
  `bunfig.toml`'s preload, `next build`); the root `bun run check` runs the same steps, then
  `ssr:assert` boots the standalone server and expects "Agentic Commerce" on the home page.
- Locally, `bun run scripts/pap-agent.ts` checks that `poppy.json` names the site's own domain and
  that the issuer lists the MCP URL in `protected_resources`, signs in as a PAP client, waits for
  the shopper's consent (or `--auto-consent`) and buys one item over MCP (`--code-mode` builds the
  checkout in one `execute` on `/mcp/code`); over budget it prints the `continue_url` it hands the
  shopper and exits 0, since that is the designed outcome.
- `src/server/pap/conformance.test.ts` "task coverage": the tasks document's shape and references,
  feedback 202 with attribution only after a verified Session, and its `invalid_request` cases.
- `poppy.json` passes the PAP 1.0 §3.1/§4.7 shape test; the UCP profile's scope keys match the
  UCP `scope_token` pattern; every OpenAPI path routes to the operation its `operationId` names.
- Answers captured from a local run (search, lookup, product, cart, checkout, order, the profile
  refusals) validate with `ucp-schema` 1.4.1 against the UCP 2026-08-25 schemas. The tool is run by
  hand, not installed in the repository.
- The device grant runs end to end in tests: code, wrong code, consent, pending, slow_down,
  tokens, an MCP call, then the code refused as used.
- WebMCP: [its own checks](webmcp.md#acceptance-checks).
- MCP Apps widgets: [their own checks](mcp-apps-widgets.md#acceptance-checks).
- On TEST: a human Drop-in payment Authorised; a zero-value card save; an agent `complete_checkout`
  Authorised with ContAuth; the matching `AUTHORISATION` webhook accepted.
- Accounts: sign-up, sign-in, sign-out and a passkey registered then used to sign in, in a
  browser on `localhost` (passkeys need a secure context) and on Render.
- Network token, retired: `src/server/payments/network-token.test.ts` checks the migration error
  on REST and MCP, that nothing is charged (never the saved card instead), that no credential
  field reaches the database, the trace or an answer, the 410, and that no contract names it.

## Out of scope

- LIVE payments, refunds and captures from this app.
- In a widget: entering a card, ChatGPT's embedded checkout (`requestCheckout`, private beta),
  `_meta.ui.domain` and the public plugin directory (ADR-017).
- Adyen's own UCP tokenizer until the owner's account has the role (the handler is behind config).
- Email verification, password reset and account deletion (no mail is sent; ADR-015). The former
  demo shopper `ogaccountnew` is not inherited by any account.
- Clear card numbers from agents (UCP's PAN credential) and Adyen's own UCP tokenizer or ACP
  delegated payments, which need roles Adyen grants; a network token an agent brings (retired,
  ADR-032); a wallet inside an assistant (no host payment API is called).
- Sign-in, consent, account and Back Office are also behind the playground's basic auth when it is
  set (the proxy strips the quotes `docker run --env-file` keeps, like the config reader;
  `src/server/security.test.ts`, and `src/proxy.test.ts` through the proxy itself). Because a
  browser attaches that basic auth to a cross-site form POST, the proxy also refuses a
  state-changing request on those paths whose `Sec-Fetch-Site`, or else `Origin`, names another
  site; the consent decision cannot be forged from another page. Every response carries the
  platform's security headers (`X-Frame-Options: DENY` among them), so the consent page cannot be
  framed; only the microphone is allowed to the store's own pages, for the Ask agent's voice. HSTS
  is `max-age=31536000`, no subdomains or preload (AEI-18; `src/pageHeaders.test.ts`).
- Conversations, browser sign-in and the Operations extension of PAP; `skill_index`, and feedback
  answered with an alternative (every report gets 202).
- A host whose DNS answer changes between the address check and the fetch's own lookup (DNS
  rebinding): the check resolves the name, the fetch resolves it again.
- UCP message signatures, order webhooks to the platform, `supported_versions` (the store speaks
  2026-08-25 only), OAuth PAR and DPoP.
