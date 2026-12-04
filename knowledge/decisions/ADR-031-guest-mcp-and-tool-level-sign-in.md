---
type: Decision
title: "ADR-031: /mcp serves a guest, and sign-in is asked by the tool that needs it"
description: "The agentic store's MCP endpoint answers any client without a token as a guest; each tool declares whether it needs an account, and a refusal takes the shape the calling host can turn into a sign-in."
tags: [decision, agentic, mcp, oauth, chatgpt, guest]
status: stable
generated:
  by: claude-code/fable-5.2
  at: 2026-12-04T10:20:00Z
sources:
  - id: store
    resource: ../components/adyen-agentic-commerce.md
    title: "The store's spec: Inputs, Agent (HTTP); invariant 20"
  - id: app
    resource: ../components/chatgpt-app.md
    title: "The ChatGPT app's spec, which this decision opens"
  - id: protocol
    resource: ../../apps/adyen-agentic-commerce/src/server/protocol.ts
    title: "The MCP handler and its sign-in gate"
---

# ADR-031: /mcp serves a guest, and sign-in is asked by the tool that needs it

**Context.** The owner connected the store's MCP server in ChatGPT and was asked to sign in before
seeing a single piece (2026-12-03: "right away asking for a Oauth ????? is there a way to avoid
this", "accept everyone on read only at this stage", "a state of the art mcp who will handle
sessions on the fly using the most advanced secure way", and, for the payment, either on the site
or with the saved card). Two facts cause it: `/mcp` answers HTTP 401 to an `initialize` without a
token unless the request carries a verified `Poppy-Session`
([store](../components/adyen-agentic-commerce.md), invariant 20 as written before this ADR), and
the plugin's manifest declares `auth.type: "oauth"`. A host that reads either starts OAuth at
connect. Everything a guest needs already exists elsewhere: UCP REST serves the catalogue, carts
and checkouts with no token, a signed-out PAP agent has the same access on `/mcp`, and since
v0.26.0 a record made without a token gives no contact back to a later holder of its id.

OpenAI's contract for a server that mixes public and signed-in tools, as read on 2026-12-03
(developers.openai.com, "Plugins", authentication): the manifest says `mixed`; each tool lists its
`securitySchemes` (`noauth`, `oauth2` with scopes, or both for an optional sign-in); and a call
that needs an account answers a tool result with `isError: true` and
`_meta["mcp/www_authenticate"]`, a `WWW-Authenticate` value that names the resource metadata. A
401 on the HTTP request itself starts OAuth at once; that is the behaviour to keep for a bad
token and to stop for a missing one.

**Decision** (owner, 2026-12-03: "yes go with the plan !").

1. **A caller with no token is a guest on `/mcp`**, whatever the client: `initialize`,
   `tools/list`, resources, prompts and every tool a guest may call answer without a token and
   without a `Poppy-Session`. A guest has what UCP REST gives a guest today: the catalogue, a
   cart, a checkout, the hand-over to the shopper at `continue_url`, and a network token of its
   own. A guest never reads an order, a profile or a saved card and never pays with one.
   `/mcp/code` keeps its sign-in or Session: it runs code, and a guest has no use for it.
2. **Identity grows in four steps, each asked only when the step before is not enough.**
   Connect: no session, no cookie, no state kept for the connection; each call stands alone.
   Guest: the bag is its unguessable id, held by the conversation; the record expires, and no
   contact comes back from it. Account: OAuth 2.1 as the authorization server already does it
   (authorization code with PKCE S256, a client metadata document or dynamic registration,
   `private_key_jwt` or a public client, `iss` on every authorization response, tokens bound to
   the resource, access tokens of one hour, refresh tokens single use). Payment: the `ucp:pay`
   scope and its budget, asked when the shopper chooses the saved card and not before.
3. **Each tool says who may call it.** `tools/list` carries `securitySchemes` on every tool, at
   the top level and mirrored in `_meta`: the catalogue tools `noauth`; the cart and checkout
   tools, `complete_checkout` included, `noauth` and `oauth2`; `get_order` and a new
   `get_profile` (`_meta["openai/profile"]: true`) `oauth2` alone. The declaration is a notice
   to the host; the check stays where it is, in the operation (`need`, the hard gates, the
   grant's budget). **Amended the same day (owner: "Oui, déploie"):** these two list `noauth`
   and `oauth2`. With `oauth2` alone ChatGPT stopped the call itself, told its shopper "Connect
   this app with OAuth to use this action." and opened no sign-in step; the production trace
   holds no `get_profile` from it and no `/oauth/authorize` since 2026-11-19. The tool-level
   step needs the store's own refusal (decision 4), so the call has to arrive. Whether ChatGPT
   then opens the step is the owner's check in ChatGPT.
4. **A refusal takes the shape its caller can act on.** A call that lacks an account or a scope
   answers, for a host whose request carries an `openai/` key in `params._meta`, a tool result
   with `isError: true` and `_meta["mcp/www_authenticate"]` (`Bearer resource_metadata=…`,
   `error="insufficient_scope"`, the scope and a sentence for the shopper); for any other
   caller, HTTP 401 or 403 with `WWW-Authenticate`, as before. A token that is invalid, expired,
   revoked or issued for another resource is HTTP 401 for every caller. Neither shape is stored
   under an idempotency key. The host's keys choose the shape of a refusal, a label in a trace
   and a rate bucket; they are sent by the caller and never grant anything.
5. **Signing in mid-conversation keeps the bag.** The account takes the guest's cart or checkout
   by the v0.26.0 rule: it brings its own contact and keeps the guest's only when the email is
   its own. A later consent for the same client and account widens the one grant (a scope, a
   budget) instead of making a second; a budget approved again starts its count again, and a
   payment started before it no longer moves it.
6. **Once an account took a checkout on the site, a caller with no token only reads it** (no
   buyer, as before): a change, a cancel or a payment is asked to sign in (`identity_required`),
   and the account that signs in is the one that goes on. Once the account's agent paid or tried
   to, the checkout is that agent's and a caller with no token no longer finds it (404). This closes the limit recorded in
   `docs/KNOWN_LIMITS.md` with v0.26.0. The store's own Ask agent, which reaches the handler
   in-process, passes its shopper's site account instead.
7. **Two ways to pay, both already built, shown as two doors:** on Atelier Velune, at the
   checkout's `continue_url`, with every method; or with the account's saved card, inside the
   conversation, within the budget. No card is typed in a chat.
8. **A guest's records do not pile up:** a cart made without a token is gone a day after its
   last change, for its holder and from the store (swept as carts are made); a checkout already
   expires after six hours. The limits count a guest by address, and by the host's anonymous
   subject only inside the host's published ranges. A guest's idempotency key is honoured only
   as a UUID: guests share one scope, so a key another caller could send by chance replays
   nothing.

**Consequences.** Invariant 20 of the store's spec changes: an authorization failure is still
never a successful protocol answer that hides it, but a missing token alone is no failure, and
for a host that asks for it the failure is a tool error carrying the challenge. Anyone can fill a
bag over `/mcp` as they already could over REST, so the expiry and the limits of point 8 ship
with the guest path, not after it. The Session is no longer what opens `/mcp` to a guest; it
still proves a PAP agent's delegation where one is needed. The ChatGPT material moves out of the
store's spec, which is at its line cap, into [the ChatGPT app's spec](../components/chatgpt-app.md).

**Out of scope.** A wallet inside ChatGPT, a card typed in chat, the website's own Personal
Shopper, the public plugin directory, mutual TLS at the edge, anything LIVE. OpenAI's product
checkout beta (`checkout_session`) waits for the owner's merchant approval. Verifying ChatGPT's
cloud browser (Web Bot Auth, RFC 9421) is a later slice and gives a label and a bucket, never a
right.

**Amended 2026-12-03 (on develop, not released).** `/mcp` also lists the conversational
checkout's tools (`server/mcp/checkout-tools.ts`: seven steps, `start_sign_in`, `start_sign_up`),
which keep to this decision: each lists `noauth` and `oauth2`, a guest is served, and a step
that needs an account answers through the same challenge (`start_sign_in` signed out is that
challenge). They are no UCP operation, so no negotiation runs for them, and their trace keeps
the names of the fields sent and the outcome, never a contact, an address or a payment link.

**Amended 2026-12-04 ([ADR-033](ADR-033-paid-lines-leave-the-bag-and-the-conversation-resolves-it.md),
on develop, not released).** Two more steps keep to this decision the same way,
`list_saved_addresses` and `apply_welcome_offer`: nine steps now, twenty-five tools on `/mcp`.
Each lists `noauth` and `oauth2`; a guest is served (no saved place, no offer), and an
account's checkout answers that connection's token only. The server's `instructions`
(`protocol.ts`) name them, and say that a confirmed order's lines leave the cart by
themselves. A connector that cached the tool list refreshes it.
