---
type: Decision
title: "ADR-032: One conversational checkout for the remote MCP and WebMCP; an agent carries no card data"
description: "The agentic store's checkout becomes one set of conversation steps served to two adapters (remote MCP, WebMCP), paid on Adyen's hosted page by the shopper; the network token an agent could bring is retired with a migration error."
tags: [decision, agentic, checkout, mcp, webmcp, adyen, hosted-checkout, network-token]
status: stable
generated:
  by: claude-code/fable-5.2
  at: 2026-12-03T23:36:00Z
sources:
  - id: spec
    resource: ../components/conversational-checkout.md
    title: "The conversational checkout's spec: tools, view, statuses, refusals, invariants"
  - id: store
    resource: ../components/adyen-agentic-commerce.md
    title: "The store's spec: UCP and MCP operations, the payment hold, orders from Adyen's answers"
  - id: adr-015
    resource: ./ADR-015-customer-accounts-and-agent-network-tokens.md
    title: "ADR-015, whose network token decision this one ends"
  - id: adr-031
    resource: ./ADR-031-guest-mcp-and-tool-level-sign-in.md
    title: "ADR-031: guest MCP, sign-in asked by the tool that needs it"
  - id: adyen-hosted
    resource: https://docs.adyen.com/online-payments/build-your-integration/sessions-flow/?platform=Web&integration=Hosted+Checkout
    title: "Adyen Hosted Checkout (read 2026-12-03): /sessions with mode hosted"
---

# ADR-032: One conversational checkout; an agent carries no card data

**Context.** Owner, 2026-12-03: the remote MCP (the ChatGPT plugin and its carousel) and the page's
WebMCP tools must take a shopper through the same checkout in conversation: who they are (sign in,
create an account, or guest), their contact, the delivery, the address, then the payment, "en gros
on unifie toutes les approches", and the payment link comes from `/sessions` v72 with the hosted
mode. The brief adds: no password, code, card number, expiry, CVC or payment token in a tool schema
or in the conversation; a browser cookie never proves anything to a remote MCP call; knowing a
checkout id opens nothing of an account's; and `network_token` leaves the agent contracts. Until
now the two channels differed: WebMCP stopped at `start_checkout` (the page did the rest), the
remote MCP used UCP's `update_checkout` and `complete_checkout`, and an agent could bring a card
as a network token (ADR-015).

**Decision.**

1. **One module, two adapters.** `server/commerce/conversation.ts` owns the steps
   (`begin_checkout`, `set_checkout_contact`, `set_checkout_destination`, `list_delivery_options`,
   `select_delivery_option`, `prepare_payment`, `get_checkout_status`), their one answer (the
   view) and their refusals. The remote MCP adapter (`server/mcp/checkout-tools.ts`) reads who
   calls from the bearer token alone; the browser adapter (`POST /api/conversation/:tool`) from
   the store's session cookie alone. Neither reads the other's proof. The tools' names,
   descriptions and input schemas live once, in `lib/conversation.ts`.
2. **The status tool is `get_checkout_status`** in both channels: UCP's `get_checkout` keeps its
   name and its contract for existing clients.
3. **The mode is the shopper's word, asked once.** A first `begin_checkout` with no mode from a
   caller with no proven sign-in answers `checkout_mode_required` and makes nothing: no checkout,
   no Adyen session, no redirect. An email or a phone never chooses an account. A guest can always
   go on.
4. **Signing in and signing up are each channel's own tools** (`start_sign_in`, `start_sign_up`):
   the remote MCP answers its OAuth challenge and a link to the store's sign-up page; the page
   opens its own sign-in and sign-up pages. No tool takes a credential.
5. **The payment is Adyen's hosted page.** `prepare_payment` freezes the total the shopper
   confirmed, holds the checkout, and asks Adyen for a session with `mode: "hosted"`; the answer
   carries the page's HTTPS URL and its end (20 minutes). It charges nothing. The page works in
   any browser with no store cookie. A guest's session names no account, so the page shows and stores
   no saved card; an account's checkout names that account, so its page offers to save the card
   on consent, and the request carries the address the order goes to so the page asks for none
   (amended 2026-12-04, owner). The checkout stays held until that page can no longer pay (its end plus five
   minutes), so one checkout never has two pages that may both be paid; asking again meanwhile
   returns the same page.
6. **"Payment confirmed" means authorised by Adyen**, learned from its HMAC-checked webhook, as
   for every other session payment of the store. Capture is Adyen's (the TEST account captures
   automatically) and is not a status here. The return from the hosted page proves nothing: the
   store reads neither of its parameters and waits for the webhook (amended 2026-12-04, owner,
   [ADR-034](ADR-034-agentic-sessions-settled-by-webhook.md): a session's result is never read).
7. **`network_token` is retired.** No agent contract names it any more (MCP tools, WebMCP, UCP
   profile, OpenAPI, PAP documents, the docs page). A client that still sends it gets 400
   `network_token_retired` with what to use instead, before anything else happens: no payment is
   sent, no attempt is counted, no other card is used in its place. The handler's schema URL
   answers 410 with the same sentence. A saved card stays what ADR-031 made it (an account, its
   scope, its budget) and is no part of the conversational steps.
8. **A wallet inside the assistant is not offered.** The store calls no host payment API that it
   has not read documented; when a host really offers one, it is a new decision.

**Consequences.** A remote agent can now finish a guest checkout without the shopper leaving the
chat for anything but the payment page. The connector's tool list changes: a host that caches it
(ChatGPT) must refresh its tools. The checkout page itself is unchanged: an address typed in the
conversation ships the hosted payment's order only, and a payment made on the checkout page ships
to the place that page shows. A checkout held by a payment link waits up to 25 minutes before
another way to pay it opens. Traces of the two steps that carry a contact or an address keep the
field names and never the values.
