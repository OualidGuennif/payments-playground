---
type: Component
title: "Conversational checkout: one set of steps for the remote MCP and for WebMCP, paid on Adyen's hosted page"
description: "The agentic store's checkout as conversation steps (mode, contact, delivery, destination, payment link, status) served by one server module to two adapters, the remote MCP and the page's WebMCP tools, with Adyen Hosted Checkout as the payment page."
tags: [component, agentic, checkout, mcp, webmcp, adyen, hosted-checkout]
status: draft
scope: component-conversational-checkout
generated:
  by: claude-code/opus-5.5
  at: 2026-12-11T18:00:00Z
sources:
  - id: store
    resource: ./adyen-agentic-commerce.md
    title: "The store's spec: checkouts, the payment hold, orders from Adyen's answers, MCP and UCP"
  - id: webmcp
    resource: ./webmcp.md
    title: "WebMCP: the page's tools, start_sign_in, what no tool may do"
  - id: adr-032
    resource: ../decisions/ADR-032-conversational-checkout-and-no-agent-card-data.md
    title: "ADR-032: one conversational checkout, no card data from an agent"
  - id: adr-031
    resource: ../decisions/ADR-031-guest-mcp-and-tool-level-sign-in.md
    title: "ADR-031: guest MCP and the sign-in asked by one tool"
  - id: adr-033
    resource: ../decisions/ADR-033-paid-lines-leave-the-bag-and-the-conversation-resolves-it.md
    title: "ADR-033: start against resume, saved places, the welcome offer, the bag after an order"
  - id: adyen-hosted
    resource: https://docs.adyen.com/online-payments/build-your-integration/sessions-flow/?platform=Web&integration=Hosted+Checkout
    title: "Adyen Hosted Checkout: /sessions with mode hosted, the url, the return with sessionId and sessionResult"
  - id: steps
    resource: ../../apps/adyen-agentic-commerce/src/server/commerce/conversation.ts
    title: "The steps, the view, the revision, the refusals"
  - id: steps-tests
    resource: ../../apps/adyen-agentic-commerce/src/server/commerce/conversation.test.ts
    title: "Each step, each refusal, both channels on one checkout"
  - id: hosted
    resource: ../../apps/adyen-agentic-commerce/src/server/commerce/hosted.ts
    title: "The hosted payment: the hold, the session, the same link again, the return"
  - id: hosted-tests
    resource: ../../apps/adyen-agentic-commerce/src/server/commerce/hosted.test.ts
    title: "One payable link at a time; results from Adyen only"
  - id: contract
    resource: ../../apps/adyen-agentic-commerce/src/lib/conversation.ts
    title: "The tools' names, descriptions and input schemas, shared by both adapters"
  - id: mcp-adapter
    resource: ../../apps/adyen-agentic-commerce/src/server/mcp/checkout-tools.ts
    title: "The remote MCP adapter: identity from the bearer token"
  - id: web-adapter
    resource: ../../apps/adyen-agentic-commerce/src/server/commerce/conversation-api.ts
    title: "The browser adapter: identity from the session cookie"
  - id: webmcp-tools
    resource: ../../apps/adyen-agentic-commerce/src/lib/webmcp-checkout.ts
    title: "The page's WebMCP tools for the steps: the bag's lines, the bag's remembered checkout"
  - id: webmcp-tests
    resource: ../../apps/adyen-agentic-commerce/src/lib/webmcp.test.ts
    title: "The steps as page tools: schemas, budgets, a guest to the payment link"
  - id: retired-tests
    resource: ../../apps/adyen-agentic-commerce/src/server/payments/network-token.test.ts
    title: "The retired network token: the migration error, nothing charged, no contract names it"
---

# Conversational checkout

## Intent

Owner, 2026-12-03: "Implémente tout ça pour WebMCP et pour le mode plugin MCP aussi (le carrousel
ChatGPT) : on unifie toutes les approches. Et pour générer le lien de paiement via /sessions v72,
passe le paramètre hosted." An assistant takes a shopper from a bag to a paid order in the
conversation: who they are (guest or account), their contact, the delivery, then a payment page
the shopper opens. Until now each channel had its own partial path: the remote MCP paid with a
saved card or a network token or handed over a page; WebMCP opened the checkout page and
stopped. Now **one server module holds the steps and the order's status**, and two thin adapters
bring their own proof of identity: a bearer token (remote MCP) or the site's session cookie
(WebMCP). There are not two payment systems.

No card data crosses the conversation: the shopper pays on Adyen's Hosted Checkout page, and the
network token an agent could send is retired ([ADR-032](../decisions/ADR-032-conversational-checkout-and-no-agent-card-data.md)).

## Data sources

| Source                                | What is read                                         | Owner | Freshness   |
| ------------------------------------- | ---------------------------------------------------- | ----- | ----------- |
| `checkouts` (SQLite)                  | lines, buyer, intent, typed address, delivery, hold  | store | per request |
| `payments` (SQLite)                   | the hosted session's record: amount, lines, link     | store | per request |
| `orders` (SQLite)                     | the order of a confirmed payment                     | store | per request |
| Catalogue, `src/lib/delivery.ts`      | prices, fees, timings, pickup points, countries      | store | static      |
| Adyen `POST /sessions` (`mode: hosted`) | the page's `url`, the session id, `expiresAt`      | Adyen | per link    |
| Adyen webhooks (HMAC)                 | `AUTHORISATION` for the payment's reference          | Adyen | as sent     |
| Bearer token or session cookie        | which account calls, if any                          | store | per request |

## Inputs

Eleven tools. The nine steps have the same names, descriptions and input schemas in both channels (`src/lib/conversation.ts`); the two sign-in tools are each adapter's own, since proving who the shopper is is where the channels differ. The page adds a twelfth of its own, `resolve_cart`, for the bag question at sign-in ([WebMCP](webmcp.md)):

| Tool                       | Input                                                              |
| -------------------------- | ------------------------------------------------------------------ |
| `begin_checkout`           | `mode?` (`guest`, `account`), `checkout_id?`; MCP also `cart_id?`, `line_items?`. WebMCP takes the lines from the browser's bag. |
| `start_sign_in`            | nothing                                                            |
| `start_sign_up`            | MCP: `checkout_id?`; WebMCP: nothing                               |
| `set_checkout_contact`     | `checkout_id`, `revision`, any of `first_name`, `last_name`, `email`, `phone` |
| `set_checkout_destination` | `checkout_id`, `revision`, and one of `address` (`name`, `street`, `postal_code`, `city`, `country`) or `address_id` (a saved place) |
| `list_saved_addresses`     | `checkout_id`                                                      |
| `list_delivery_options`    | `checkout_id`                                                      |
| `select_delivery_option`   | `checkout_id`, `revision`, `option_id`                             |
| `apply_welcome_offer`      | `checkout_id`, `revision`                                          |
| `prepare_payment`          | `checkout_id`, `revision`, `confirmed_total` (minor units)         |
| `get_checkout_status`      | `checkout_id`                                                      |

No schema holds a password, a one-time code, a card number, an expiry, a CVC or a payment token,
and no tool reads one from free text. Unknown fields are refused (`additionalProperties: false`).

The remote MCP keeps UCP's own `get_checkout` unchanged, so the status tool has its own name,
`get_checkout_status`, in both channels.

## Outputs

Every step answers `{ checkout: View }`; a refusal answers `{ error: { code, message, fields? },
checkout?: View }` (the view as it stands, so the caller holds the current revision).

```
View = {
  checkout_id, revision,
  status: unpaid | action_required | payment_pending | payment_confirmed | expired | canceled,
  step: contact | delivery | destination | review | payment | done,
  mode: guest | account, signed_in,
  missing: [ "contact.email", "contact.phone", "delivery_option", "destination", ... ],
  contact: { first_name?, last_name?, email?, phone? }          masked, never whole
  destination?: { postal_code, city, country, address_id?, label? }   never the street or the name
  saved_addresses?: n                                           an account's unpaid checkout
  welcome_offer: { status: applied | available | not_eligible | account_only, percent, gift? }
  delivery?: { option_id, label, amount, estimate }
  items: [ { variant_id, title, quantity, unit_amount, amount } ],
  totals: { currency, subtotal, discount, delivery, total }     minor units
  next_action: { type, url?, expires_at? },
  order?: { id, status: "authorised" },
  expires_at
}
```

**Statuses.** `unpaid`: open, nothing payable issued. `action_required`: a payment page waits for
the shopper (`next_action.type` is `open_payment_page`, with its `url` and `expires_at`).
`payment_pending`: Adyen holds a payment whose result is not final, or another payment (the
checkout page's form, an agent's saved card) holds the checkout. `payment_confirmed`: Adyen
**authorised** the payment (an HMAC-valid `AUTHORISATION` webhook, the only source: ADR-034) for the
amount the store sent, and the order exists; it does not mean captured. `expired`: the checkout's
six hours ran out unpaid. `canceled`.

**Steps and `next_action.type`.** `contact` → `collect_contact`; `delivery` → `choose_delivery`;
`destination` → `collect_destination` (only when the chosen option ships); `review` →
`confirm_total` (say the total, then `prepare_payment`); `payment` → `open_payment_page` or
`wait_for_payment`; `done` → `none`.

**Mode, asked once.** `begin_checkout` with no `mode`, from a caller who is not signed in, on a
checkout that has none: `checkout_mode_required`, with the three choices (`sign_in`, `sign_up`,
`guest`) and, in `actions`, the call each one leads to (`start_sign_in`, `start_sign_up`,
`begin_checkout` with `mode: guest`). Nothing is made, no Adyen call, no navigation. A signed-in
caller is in `account` mode without the question. The mode is kept on the checkout (`intent`),
so it is not asked again. No tool infers an account from an email or a phone: an email that
belongs to an account changes nothing in what a guest is offered or told.

**Starting and resuming** (owner, 2026-12-04, ADR-033). Without `checkout_id`, `begin_checkout`
starts from the bag; with one it resumes that checkout, and a finished one is only read: it
never takes a new bag. The page remembers the bag's checkout beside the bag and may reuse it
for a start, but only when the store answers it live (unpaid, or waiting for its payment) for
this session: a remembered checkout that is paid, ended, another account's or refused is left
aside and the start is made again from the bag (`src/lib/webmcp-checkout.ts`). Before that, an
earlier account checkout answered `sign_in_required` in place of the three choices.
`sign_in_required` on a start shows no checkout: a guest's draft or a finished order is not
part of a call that asks for an account's checkout.

- `mode: guest`: always available, signed in or not on the site (a remote MCP guest call carries
  no token).
- `mode: account`, signed out: remote MCP answers its 401 challenge (`identity_required`, the
  host runs OAuth, ADR-031); WebMCP answers `sign_in_required`, then `start_sign_in` opens the store's page. A browser cookie is never proof for a
  remote MCP call, and a bearer token is never read on the browser routes.
- `start_sign_up`: WebMCP opens `/sign-up` with the store's own return path; the remote MCP
  answers the page's URL (`next_action.type` `open_sign_up_page`), carrying a guest draft's id
  as the return path and nothing else (no draft, or one that is not a guest's own on this
  channel: the bag). The shopper types on the store's page. Back in the chat the agent calls
  `start_sign_in` (OAuth), then `begin_checkout` with `mode: account` and the same
  `checkout_id`: the draft becomes that account's (`claimCheckout`), and from then on a caller
  with no token is asked to sign in. The account never takes a guest's contact or address, even
  when the guest's email is the account's own: sign-up confirms no email, so a match proves
  nothing (F32, replacing the 2026-12-03 email match). It brings its own contact; a record's
  contact and address stay only on a record the account already held (`ownContact`,
  `ownShipTo`), and the destination is asked again. A draft that expired or is being paid is not taken;
  `mode: guest` stays open throughout.

**Contact.** A guest gives a first name, a last name, an email and a phone, in any number of
calls; each field sent is checked alone, and a refusal names the field and the problem
(`required`, `invalid`, `too_long`), never the value. A guest may correct any of them while the
checkout is open and no payment holds it. On a checkout no account holds, any email sent starts
the contact again, the same email too: a name and a phone typed under another one are dropped (F6),
and a right guess answers like a wrong one. An account's contact is the account's: its email does
not change here; a name or a phone may be added for the delivery.

**Delivery.** `list_delivery_options` is computed by the store for this checkout: `standard` and
`express` (each `requires_address: true`), and one option per pickup point (`pickup:<point>`), each
with its `id`, `label`, `amount` in minor units and `estimate`. The list's answer is its own
short shape, within a browser agent's 1.5K-character output budget: `checkout_id`, `revision`
(the one to choose with), `currency`, `valid_until`, `selected` (the option chosen so far, if
any) and `options`; it does not repeat the checkout's view. The store promises no price itself:
free standard delivery appears only as an amount of 0 the store computed.
`select_delivery_option` revalidates the id against that list and the revision; the total is
recomputed by the store. A pickup point needs no address. An option that ships needs
`set_checkout_destination`: a structured address in a country the store delivers to
(`unsupported_country` otherwise). That address is the checkout's: the checkout page names
it in place of the demo's own places (whole to the account that owns the checkout, its town to
anyone else holding the link), the page's own payment form ships to it too, and a delivery
chosen on the page replaces it.

**Saved places** (ADR-033). An account's checkout can ship to a saved place instead of a typed
address: `list_saved_addresses` answers each place's `id`, `label`, `postal_code`, `city`,
`country` and `default`, never a street, with the `revision` and the place `selected` so far;
`set_checkout_destination` with `address_id` chooses one, and the view's `destination` then
names it (`address_id`, `label`, the town). The store keeps no address book per account: the
places are the demo's four (`ADDRESSES` in `src/lib/delivery.ts`), the ones the checkout page
offers every shopper. None is chosen for the shopper: the destination stays missing until
they choose one or give an address, and a typed address replaces a chosen place. A guest's
checkout lists none and refuses an `address_id` (`invalid_destination`).

**Welcome offer** (ADR-020, carried into the conversation by ADR-033). The rule is the store's
and unchanged: an account with no order yet, on its own word, gets 5 % off the items and the
season's tote at zero. The view says where it stands: `welcome_offer.status` is `applied`
(with `gift`, and `totals.discount` shows the amount), `available`, `not_eligible` (the
account already has an order) or `account_only` (a guest's checkout). `apply_welcome_offer`
asks for it; on a guest's checkout or an account that already ordered it answers
`welcome_offer_unavailable` and nothing changes. Eligibility is checked again before the
payment page: an offer lost meanwhile is taken off, and `prepare_payment` answers
`total_changed` with the revised view and no link, so the shopper confirms the new total
first. The tote is not a catalogue piece and has no stock, so it is never out of stock.

**Payment.** `prepare_payment` needs the current `revision` and `confirmed_total` equal to the
store's total (`total_changed` otherwise: the shopper confirms the new total first). It charges
nothing. It takes the checkout's payment hold, creates an Adyen session with `mode: hosted`
(reference `<checkout>-s<attempt>`, the amount, lines, delivery and address kept on the payment
record), and answers `action_required` with the HTTPS `url` and its `expires_at` (20 minutes; the checkout stays held five minutes more, for a payment started in the page's last minute).
Asked again while that link lives, it answers the same link. A guest's session names no account
(`shopperReference` absent): the page shows no saved card and stores none. An account's
checkout names that account (owner, 2026-12-04), so its page offers "Save for my next payment"
on the shopper's consent (`askForConsent`, `CardOnFile`), and may show that account's saved
cards to whoever opens the link. The link works in any browser, with none of the store's
cookies. The request carries a `billingAddress`, so Adyen's page asks for none (owner,
2026-12-04): the address the order goes to, the shopper's own or the pickup point's, with the
house number split from the street line (`billingOf`). Adyen refuses `channel`,
`redirectFromIssuerMethod` and `redirectToIssuerMethod` on a hosted session (422, seen on
TEST), so none is sent; the store's own form sessions send both redirect methods as `GET`,
which in-app browsers handle where a POST fails, and `/api/return` takes either.

**Result.** Adyen returns the shopper to `/api/checkouts/<id>/paid?...` with `sessionId` and
`sessionResult`; the store reads neither, asks Adyen nothing (`GET /sessions/{id}` is never
called: [ADR-034](../decisions/ADR-034-agentic-sessions-settled-by-webhook.md)) and redirects to
the checkout's page without those parameters. The HMAC-valid `AUTHORISATION` webhook alone places
the order from the payment record, when Adyen authorised the record's amount; until it comes the
status stays `payment_pending` or `action_required`. The return page proves nothing by itself.

**Refusals** (stable codes): `checkout_mode_required`, `sign_in_required`, `not_found`,
`missing_contact`, `invalid_contact`, `invalid_destination`, `unsupported_country`,
`delivery_option_unavailable`, `stale_revision`, `total_changed`, `checkout_expired`,
`checkout_not_editable`, `payment_pending`, `empty_checkout`, `payments_unavailable`,
`invalid_request`, `welcome_offer_unavailable`, and two the page's tools alone answer:
`cart_resolution_required` (two bags wait for the shopper's choice: `begin_checkout` and
`prepare_payment` do nothing until `resolve_cart`) and `store_unavailable` (the page's tool
could not reach the store).

**After the order.** `payment_confirmed` means Adyen authorised the payment, not that it was
captured. The order's own lines then leave the bag its checkout was made from, in the browser
and on the account's copy, and nothing added since leaves with them
([account bag](account-bag.md)); the order stays readable by its checkout id. On the remote
MCP a checkout begun with a `cart_id` keeps that cart, and the order's lines leave it the same
way, once: the agent reads the cart again and never removes the paid lines itself.

## Invariants

1. One implementation: both adapters call the same functions and answer the same view; neither
   holds a rule of its own. Tests: `conversation.test.ts` "through the remote MCP: contact,
   delivery, address, the total, the page, the order", "through the page's route, the same steps
   answer the same way"; `webmcp.test.ts` "a guest goes from the bag to the payment page's link".
2. A checkout an account holds is reached with that account's proof only (its token on the
   remote MCP, its session on the site); knowing the id gives nothing. A guest's draft is reached
   by its id, which is an unguessable handle (72 random bits), and shows no contact whole and no
   street. Neither channel's proof counts on the other. Tests: the group "an account's checkout
   answers that account's proof only"; "the view and the traces never carry a contact or a street
   whole".
3. No step before `prepare_payment` calls Adyen; `checkout_mode_required` makes nothing, and no
   email or phone chooses an account. Tests: the group "the mode is the shopper's word, asked
   once".
4. `prepare_payment` charges nothing, and one payable link exists per checkout at a time: while
   it lives, the checkout cannot change, be canceled, or get another session. Tests:
   `hosted.test.ts` "it is an Adyen session in hosted mode that names no account, and charges
   nothing", "the session carries the address the order goes to, the house number apart", "an
   account's checkout names that account, so its page offers to save the card", "the checkout
   is held from before Adyen is asked until the page can no longer pay";
   `conversation.test.ts`, the group "one payable page at a time".
5. An order comes from an HMAC-valid webhook alone, for the record's amount and lines; the
   return changes nothing, whatever it carries (ADR-034). Tests: "the return only redirects; the
   webhook places the order, shipped to the typed address", "a return places nothing and keeps
   the hold, whatever it carries", "an authorised amount other than the record's is held, never
   ordered", "the webhook places the order, and a replay places no second one".
6. A mutation carries the revision it was decided on: another one is `stale_revision`, unless
   the checkout already is what the call asks (a retry). A contact or a typed address is the
   exception: it is checked against the revision first, and saved, with a new revision, even when
   it changes nothing, since any holder of the id reads the current revision: a right guess of a
   name, email, phone or street answers as a wrong one with the same mask. Tests: "a stale
   revision changes nothing, the same contact sent again included", "another holder of a guest
   checkout's id cannot tell a right guess of its buyer or street from a wrong one", "with the
   current revision too, a right guess answers as a wrong one with the same mask".
7. No personal value and no secret in a refusal, a trace or a URL: traces name the fields set,
   never their values, and an idempotency record's hash holds no contact. Tests: "a refused
   contact names the field and the problem, never the value", "a step sent again under its
   idempotency-key gets the first answer, and its hash holds no contact".
8. No tool schema or description asks for a credential or card data. Tests:
   `conversation.test.ts` "no step takes a credential or card data: an unknown field is refused
   whole"; `webmcp.test.ts` "the step tools take no credential and no card data".
9. A network token is never sent to Adyen: `complete_checkout` with one answers
   `network_token_retired` and changes nothing, never paying a saved card in its place. Tests:
   `network-token.test.ts`, the groups "a guest agent that still sends a network token" and "a
   signed-in agent".
10. The order ships to the address given in the conversation, whichever page pays, and no page
    names another one in its place. Test: `conversation.test.ts` "the checkout page says where
    the conversation's address ships, and its own form ships there too".
11. An account that takes a guest's checkout, in the conversation, on the checkout page or by an
    agent's payment, never reads the guest's name or street. Tests: "an account that takes a
    guest's checkout never gets the guest's address", "an email sent to a guest's checkout
    starts its contact again".
12. A start is never a resume: the mode's question carries the call each choice leads to,
    `sign_in_required` on a start shows no checkout, and a finished checkout is only read.
    Tests: `conversation.test.ts`, the group "starting is not resuming"; `webmcp.test.ts`, the
    group "a start never brings an earlier checkout back" and "after a guest's paid checkout:
    the choices again, and its contact in no answer".
13. A saved place is offered by its id and never chosen for the shopper; the list answers the
    checkout's own account only and names no street; a typed address is not kept on the
    account. Tests: `conversation.test.ts`, the group "an account's saved places".
14. The welcome offer follows the store's rule only: never applied unasked, never for a guest
    or an account that already ordered, and an offer lost before the payment gives the new
    total to the shopper first. Tests: `conversation.test.ts`, the group "the welcome offer in
    the conversation" and "saved places and the welcome offer answer a connection's token as
    they answer the page".
15. A confirmed order's lines leave the bag or the cart its checkout was made from, once, and
    nothing added since leaves. Tests: `webmcp.test.ts`, the group "after the order, the bag";
    `bag-settle.test.ts`, the groups "an account's order takes its own lines out of the
    account's bag" and "an agent's cart after its order".

## Determinism

Deterministic but for Adyen's answers and the clock (the link's 20 minutes, the checkout's six
hours). The revision is a keyed digest of what the checkout holds and of how many contact or
typed-address saves it took (`edits`), the same for the same state.

## Acceptance checks

The owner's six cases, each marked tested, simulated or untested in
[the store's status](../current/digital-status.md): guest on WebMCP; guest on the remote MCP,
the link opened in another browser; account on WebMCP and through MCP OAuth; sign-up with the
checkout found again; the refusals (stale revision, changed total, expired, unsupported country,
a second link, a retired network token); a host wallet (not offered: untested).

## Out of scope

- A host's own wallet (ChatGPT's): no such method is declared or simulated; the hosted link is
  the path. Untested with a real host wallet.
- Adyen Pay by Link (another product: a link made by `/paymentLinks`); this is Hosted Checkout.
- The saved card: `complete_checkout` keeps it for existing clients; the steps here never offer it.
- Lune (the store's own chat) and the widgets' buttons keep their current paths.
- An address book per account: the saved places are the demo's own, the same for every account.
- A checkout made from lines the agent named (no `cart_id`) has no cart to take lines out of.
