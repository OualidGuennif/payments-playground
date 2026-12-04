---
type: Component
title: "The ChatGPT app: the agentic store inside ChatGPT, from a guest's first question to a paid order"
description: "How ChatGPT, or any MCP host with the same contract, connects to the agentic store's /mcp without signing in, shops as a guest, signs in when a tool needs an account, and pays on the site or with a saved card within a budget."
tags: [component, agentic, mcp, chatgpt, oauth, guest, plugin]
status: draft
scope: component-chatgpt-app
generated:
  by: claude-code/fable-5.2
  at: 2026-12-04T16:00:00Z
sources:
  - id: adr
    resource: ../decisions/ADR-031-guest-mcp-and-tool-level-sign-in.md
    title: "ADR-031: /mcp serves a guest, and sign-in is asked by the tool that needs it"
  - id: store
    resource: ./adyen-agentic-commerce.md
    title: "The store's spec: UCP tools, OAuth, grants, budgets, payment"
  - id: widgets
    resource: ./mcp-apps-widgets.md
    title: "The carousel and the bag the host renders, and the plugin ZIP"
  - id: profile
    resource: ../../apps/adyen-agentic-commerce/src/server/mcp/account-profile.ts
    title: "get_profile: the account a connection acts for"
---

# The ChatGPT app

Opened on 2026-12-03 by [ADR-031](../decisions/ADR-031-guest-mcp-and-tool-level-sign-in.md). It
specifies v0.27, built in slices: 1 to 4 and 6 are v0.27.0, and the widgets' two payment doors,
the cloud browser and the limits by host subject follow in v0.27.1. Each invariant below names
the slice that brought its test.

## Intent

A person adds the store to ChatGPT with its `/mcp` address, or installs its plugin, and shops at
once: no sign-in to connect, to search, to fill a bag or to get a checkout link. The store asks
for an account only when the person wants something that is theirs (an order, a saved card), and
for a payment budget only when they choose to pay with that card in the conversation. Nothing
here is special to ChatGPT except the shape of one refusal and a few labels: any MCP client gets
the same guest access and the same tools.

Two sign-in doors, by surface (owner, 2026-12-03). Through the plugin or `/mcp`, the sign-in is
OAuth: a tool's challenge opens ChatGPT's own Connect step, and the password is typed on the
store's page only (the connect step, [storefront](agentic-storefront.md)). When an assistant
browses the website itself (its own browser, WebMCP), the door is the store's ordinary
`/sign-in`: the assistant may draw its own credential sheet over that form, which the store
neither triggers nor styles, and the password then passes through the assistant, the shopper's
choice. Seen in production on 2026-12-03: the first door, end to end, from ChatGPT (a guest
`get_profile`, the challenge, the consent, a token, the profile). The second, reported by the
owner the same day and not seen by the agent: with the store's sign-in page open in the
assistant's cloud browser, ChatGPT drew its own secure sheet in the chat, the owner signed in
there, and the assistant then added a piece over WebMCP and opened a checkout that showed the
account's saved cards, with the plugin unused. The WebMCP tool `start_sign_in` opens that page
for an assistant and sets where it returns ([WebMCP](webmcp.md)); whether a sheet appears is
the host's choice.

## Data sources

- The store's UCP tools on `/mcp` and their operations ([store](adyen-agentic-commerce.md)).
- The authorization server's grants, tokens and budgets (same spec, OAuth and grants).
- The request itself: its bearer token if any, and the keys a host sets in `params._meta`
  (`openai/subject`, `openai/session`, `openai/locale` and the like), which are the caller's
  word and nothing more.

## Inputs

- **Connect.** `POST /mcp`, JSON-RPC 2.0, with or without `Authorization: Bearer`. No cookie, no
  `Mcp-Session-Id` the store would keep state for: every call stands alone.
- **The four steps of identity** (ADR-031, decision 2):

  | Step    | What proves it                                    | What it opens                                                              |
  | ------- | ------------------------------------------------- | -------------------------------------------------------------------------- |
  | Connect | nothing                                           | `initialize`, `tools/list`, resources, prompts                             |
  | Guest   | the id of a cart or checkout made without a token | catalogue, cart, checkout, the link to pay on the site, the payment page   |
  | Account | an access token for this resource                 | the account's own carts and checkouts, `get_order`, `get_profile`          |
  | Payment | the `ucp:pay` scope and a budget on the grant     | `complete_checkout` with a saved card, within what is left of the budget   |

- **Tools and who may call them** (`securitySchemes`, top level and `_meta` mirror):

  | Tools                                                                                              | Schemes                                         |
  | -------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
  | `search_catalog`, `lookup_catalog`, `get_product`                                                  | `noauth`                                        |
  | `create_cart`, `get_cart`, `update_cart`, `cancel_cart`                                            | `noauth`, `oauth2` (cart scope)                 |
  | `create_checkout`, `get_checkout`, `update_checkout`, `cancel_checkout`, `complete_checkout`       | `noauth`, `oauth2` (checkout scope, `ucp:pay`)  |
  | `get_order`, `get_profile`                                                                         | `noauth`, `oauth2` (order scope; `profile`)     |

  Since ADR-032 the list also holds the [conversational checkout](conversational-checkout.md)'s
  nine tools (`begin_checkout`, `set_checkout_contact`, `set_checkout_destination`,
  `list_delivery_options`, `select_delivery_option`, `prepare_payment`, `get_checkout_status`,
  `start_sign_in`, `start_sign_up`), each `noauth` and `oauth2` (checkout scope). A host that
  caches the list (ChatGPT) shows them only after its connector's tools are refreshed.

  The two tools of the last row always need an account. They list `noauth` all the same (owner,
  2026-12-03): while they listed `oauth2` alone, ChatGPT answered its shopper "Connect this app
  with OAuth to use this action." and never called the store (the production trace shows no
  `get_profile` from it), so the challenge that opens the sign-in step was never read.

  `get_profile` takes no input and carries `_meta["openai/profile"]: true`: it answers `id`,
  `name` and `email`, so a host with several accounts can tell them apart; its `outputSchema` is
  OpenAI's published profile schema, word for word (`PROFILE_SCHEMA`). The id is opaque and
  stable, one per client and account, and never the store's own customer id. It is a tool of
  `/mcp` only: not a UCP operation, so not on REST, in the OpenAPI description or in Code Mode
  (`src/server/mcp/account-profile.ts`).
- **Paying with a saved card** is the one step of a checkout that needs an account:
  `complete_checkout` naming the `saved_card` handler with no token, or with a token that lacks
  `ucp:pay`, is refused as a missing account or scope is, asking
  `dev.ucp.shopping.checkout:manage ucp:pay`, whether or not the instrument names a card. So the
  budget is asked when the shopper chooses the card, and not before.
- **The plugin** declares `auth.type: "mixed"` with `client.mode: "cimd"`: public and signed-in
  access on one server (OpenAI's "Package your plugin", read 2026-12-03).
- **Sign-in.** Started by the host from a refusal's challenge or from its own settings; the
  authorization server is the store's own and unchanged in what it requires: authorization code,
  PKCE S256, a client metadata document or dynamic registration, `iss` in every authorization
  response, the resource bound into the token.

## Outputs

- **A guest's answers** are the UCP answers of the store's spec. A guest's checkout names
  `continue_url`, where the shopper pays on Atelier Velune; a guest never gets a buyer back that
  an earlier request set (v0.26.0).
- **A call that needs an account or a scope it lacks:**
  - from a host whose request carries an `openai/` key in `params._meta`: HTTP 200 and a tool
    result with `isError: true`, one sentence for the shopper, and
    `_meta["mcp/www_authenticate"]`, a list of one value: `Bearer realm="<issuer>", resource_metadata="<origin>/.well-known/oauth-protected-resource/mcp", error="insufficient_scope", scope="<the operation's scope>", error_description="<the sentence>"`;
  - from any other caller: HTTP 401 (no token) or 403 (a scope is missing) with
    `WWW-Authenticate` and a JSON-RPC error, as before ADR-031.
- **A token that is invalid, expired, revoked or issued for another resource:** HTTP 401 with
  `error="invalid_token"`, for every caller and every method, `initialize` included.
- **A saved card over the budget:** the refusal names what is left and the step that raises it
  (the store's spec, grants); the payment door on the site stays open.
- **After an account took a checkout on the site**, a caller with no token that holds its id
  reads it without its buyer; a change, a cancel or a payment is refused as a missing account is
  (`identity_required`, with the challenge), and the account that signs in goes on with it.
  After the account's agent paid or tried to, the checkout is that agent's: a caller with no
  token no longer finds it (404).
- **Limits:** 429 with `Retry-After`; a guest is counted by address, and by the host's anonymous
  subject only when the address is inside the host's published ranges.

## Invariants

1. A request with no token is never refused for that alone on `/mcp`: `initialize`, `tools/list`,
   resources, prompts and every `noauth` tool answer it. `/mcp/code` still answers 401.
   (Slice 2: `src/server/ucp/identity.test.ts`, "MCP, a guest".)
2. A guest reads no order, no profile and no saved card, and pays with none, whatever keys its
   request carries in `params._meta`. (Slice 2: same file, "a guest's limits".)
3. Every tool in `tools/list` carries `securitySchemes`, the same at the top level and in
   `_meta`, and the list matches the table above; every tool lists `noauth`, and a tool that
   always needs an account still refuses a guest with the challenge. (Slice 3:
   `src/server/mcp/widgets.test.ts`, "securitySchemes"; `src/server/ucp/identity.test.ts`, "a
   tool that always needs an account lists noauth".)
4. A refusal for a missing account or scope is a tool error with the challenge only when the
   call carries an `openai/` key in `params._meta`; otherwise it is HTTP 401 or 403. An invalid
   token is HTTP 401 in both cases. No refusal is stored under an idempotency key, in either
   shape. (Slice 3: `src/server/ucp/identity.test.ts`, "the shape of a refusal".)
5. A key in `params._meta` changes no right, no price and no owner: the same call with and
   without `openai/*` keys reads and writes the same records. (Slice 3: same file.)
6. An account that signs in mid-conversation takes its guest cart or checkout with its own
   contact (v0.26.0's rule), and one client has one live grant per account: a later consent adds
   its scopes to it. The budget approved in a consent that lets the agent pay is what it may
   spend from then on: the limit is the figure approved, the count starts again, and a payment
   that took its reservation before that consent no longer moves it, refused or authorised late
   (a payment resent since took a new one, which counts). A consent that
   does not let it pay leaves the budget alone. The tokens of a consent carry that consent's scopes, never the earlier ones. A
   disconnected agent, another account and another client each get a grant of their own.
   (Slice 4: `src/server/oauth/oauth.test.ts`, "one grant per client and account";
   `src/server/ucp/identity.test.ts`, "a stand-in host".)
7. Once an account took a checkout, a caller with no token changes, cancels and pays nothing on
   it. (Slice 2: `src/server/accounts/customers.test.ts`.)
8. A cart made without a token expires a day after its last change and is swept; an expired cart
   answers 404. A guest's idempotency key is honoured only as a UUID. (Slice 2: `src/server/commerce/commerce.test.ts`, "a guest cart expires".)
9. The plugin ZIP's manifest says `mixed`, and the app's instructions, the stylist skill and
   `/docs/mcp` (which took `/docs/chatgpt`'s subject on 2026-12-04) tell the same story: shop
   first, sign in when asked. (Slice 6: the plugin
   tests of [the widgets' spec](mcp-apps-widgets.md), invariant 3.)

## Determinism

The shape of a refusal depends on the request alone (its token, its `params._meta` keys), never
on stored state about the host. Expiry depends on the record's own timestamps and the clock.

## Acceptance checks

- `bun run check` (the store's tests, among them the ones each invariant names once its slice
  ships).
- A stand-in host in the tests that speaks ChatGPT's contract: connects with no token, fills a
  bag, is asked to sign in for the saved card, pays within the budget, is asked again for the
  order, reads it, on one grant (`src/server/ucp/identity.test.ts`, "a stand-in host").
- In ChatGPT itself, with the owner's account, after v0.27.0: the owner's ten-minute checklist
  (connect without a prompt to sign in; search; bag; pay on the site; sign in from the chat; pay
  with a saved card within a budget). Not something an agent can run.

## Out of scope

A wallet inside ChatGPT, a card typed in chat, the website's own Personal Shopper
([Ask](ask-agent.md)), the public plugin directory, OpenAI's product checkout beta until the
owner's merchant approval, mutual TLS, anything LIVE.
