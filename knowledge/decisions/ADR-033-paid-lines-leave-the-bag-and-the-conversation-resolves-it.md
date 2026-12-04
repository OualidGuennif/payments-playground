---
type: Decision
title: "ADR-033: A confirmed order takes its own lines out of the bag; the conversation resolves two bags, picks a saved address and asks for the welcome offer"
description: "After the owner's WebMCP test of 2026-12-04: paid lines leave the bag by one deterministic rule, the page's tools expose the sign-in bag question, a start never resumes by itself, saved places and the welcome offer reach the steps."
tags: [decision, agentic, checkout, bag, webmcp, mcp, welcome-offer, delivery]
status: stable
generated:
  by: claude-code/fable-5.2
  at: 2026-12-04T11:00:00Z
sources:
  - id: spec
    resource: ../components/conversational-checkout.md
    title: "The conversational checkout's spec: tools, view, refusals, invariants"
  - id: bag
    resource: ../components/account-bag.md
    title: "The account bag's spec: the two bags at sign-in, the modal, what a paid order takes out"
  - id: webmcp
    resource: ../components/webmcp.md
    title: "WebMCP: the page's tools, the cart question, start against resume"
  - id: adr-020
    resource: ./ADR-020-pay-identity-welcome-offer-and-seasons.md
    title: "ADR-020: the welcome offer's rule, which this decision carries into the conversation"
  - id: adr-032
    resource: ./ADR-032-conversational-checkout-and-no-agent-card-data.md
    title: "ADR-032: one conversational checkout for both channels"
---

# ADR-033: paid lines leave the bag; the conversation resolves the bag, the address and the offer

**Status.** Accepted by the owner on 2026-12-04, in chat ("Go", with the QA brief "Atelier Velune ·
Retour QA et plan d'implémentation WebMCP"), which asks for the causes to be confirmed in the code
and for the decisions that change a contract to be written before the change.

## Context

The owner paid twice on Adyen TEST from a browser agent's WebMCP tools (a guest, then an
account). Both orders were confirmed, and four gaps showed:

1. **Paid lines stayed in the bag.** Confirmed in the code: the bag lives in the browser
   (`localStorage`) with a copy the browser saves to the account, and the only thing that emptied
   it was `bagPaid()`, called by the store's own checkout page and its express wallets when that
   page saw the order. A payment on Adyen's hosted page followed by `get_checkout_status` never
   passed there, and the server never touched the account's copy.
2. **A start resumed by itself.** The page's `begin_checkout` sent the checkout it remembered
   beside the bag even when the agent named none. An earlier account checkout then answered
   `sign_in_required` in place of the three choices, and `mode: account` signed out answered the
   remembered, already paid guest checkout with its masked contact.
3. **The sign-in bag question** ("Keep both" or "Keep only this bag") existed only as a modal.
4. **An account typed its address**, though the checkout page offers the demo's saved places, and
   **the welcome offer** (ADR-020: an account with no order yet that asks for it) could not be
   asked for in the conversation, so an eligible account saw a discount of 0.

## Decision

1. **Settlement.** A checkout made from the bag holds a count of bag units per piece (its
   ledger): the lines it took. Each later change of the bag lowers a piece's count to what the
   bag still holds and never raises it, so a piece removed and added again is a new intention
   that stays. When the store has an order for that checkout, each piece loses
   `min(ledger, order, bag)` units, once per checkout. The same pure function runs in the
   browser (every bag) and on the server (an account's copy, when the order is written: a
   payment made on a phone settles with no browser). No checkout page, hosted page or page
   tool empties a bag whole. An agent's UCP cart settles by the same rule: a checkout made
   from a cart keeps that cart and its ledger, and the cart loses the order's lines once.
2. **One settlement per copy.** The account's copy records what each order took; the browser
   names the settlements its copy already holds when it saves, and the store applies the others
   to what it is sent, so a second browser cannot bring paid pieces back.
3. **Start against resume.** Without `checkout_id`, `begin_checkout` reuses the page's remembered
   checkout only when the store answers it live for this session; anything else starts again
   from the bag. `sign_in_required` on a start shows no checkout. A finished checkout is read by
   its id and never takes a new bag; when the remembered checkout has an order, its lines leave
   the bag before the new start reads it.
4. **The bag question for an agent.** The page's `view_cart` answers the two bags when the
   modal's rule (`joining`) says to ask, and `resolve_cart` applies the shopper's choice through
   the modal's own code (`choose`): `merge` (Keep both) or `keep_current` (Keep only this bag).
   `begin_checkout` and `prepare_payment` answer `cart_resolution_required` meanwhile. It is a
   page tool only: no token reaches an account's bag.
5. **Saved places.** An account's checkout lists the store's saved places
   (`list_saved_addresses`) and takes one by its id (`set_checkout_destination` with
   `address_id`). The store has no address book per account: they are the demo's four places the
   checkout page offers every shopper. None is chosen for the shopper.
6. **Welcome offer.** The rule of ADR-020 is unchanged: an account with no order yet, on its own
   word. The view says where it stands (`welcome_offer.status`) and `apply_welcome_offer` asks
   for it, in both channels: this amends ADR-020's "an agent's request never carries the offer"
   for the conversational steps only, where the shopper is in the conversation. Eligibility is
   checked again before the payment page: an offer lost since answers `total_changed` with the
   revised view, and no link.

## Consequences

- Three more tools: `resolve_cart` (page only), `list_saved_addresses` and
  `apply_welcome_offer` (both channels). A connector that cached the tool list refreshes it.
- `GET` and `PUT /api/account/bag` carry `settled`, the checkouts whose orders that copy already
  lost; `GET /api/checkouts/:id/outcome` tells the browser what an order took.
- An authorised payment settles the bag; authorised is not captured, and the store says
  "confirmed", never "charged".
- **Changed while building (2026-12-04):** a UCP cart (an agent's `create_cart`) settles too.
  The first text said carts keep their lines; the brief asks the same rule for the remote MCP
  on the same cart, so `begin_checkout` with a `cart_id` keeps the cart, and the paid lines are
  out of it at the agent's next read. A checkout made from lines the agent named has no cart.
- A browser whose bag is the account's takes the account's settled copy at once, on any page.
- The outcome route has its own rate budget (60 a minute a session), apart from payments.
- One path still empties a bag whole, unchanged: the store's own chat mirrors its bag into the
  site's, and a bag paid in the chat empties the site's. Recorded in `docs/KNOWN_LIMITS.md`.
- A bag whose checkout the browser forgot before this release cannot be settled afterwards.
