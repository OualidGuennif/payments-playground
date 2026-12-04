---
type: Component
title: "Account bag: a signed-in shopper's bag is kept with the account and joined to a guest's"
description: "The agentic store keeps a signed-in shopper's bag on the server. At sign-in a guest's bag stays; when the account already holds pieces too, a modal asks to keep both or only the new bag."
tags: [component, agentic, bag, account, sign-in, modal]
status: draft
scope: component-account-bag
generated:
  by: claude-code/fable-5.2
  at: 2026-12-04T23:30:00Z
sources:
  - id: storefront
    resource: ./agentic-storefront.md
    title: "The storefront's spec: the bag page, the shared modal block, the header's session"
  - id: store
    resource: ./adyen-agentic-commerce.md
    title: "The store's spec: customer accounts, the session cookie, the browser API"
  - id: webmcp
    resource: ./webmcp.md
    title: "WebMCP: the page's tools read and write the same bag"
  - id: merge
    resource: ../../apps/adyen-agentic-commerce/src/lib/bagMerge.ts
    title: "The decision table (joining), keep both (mergeBags), the caps"
  - id: merge-tests
    resource: ../../apps/adyen-agentic-commerce/src/lib/bagMerge.test.ts
    title: "Two bags at sign-in; keep both"
  - id: sync
    resource: ../../apps/adyen-agentic-commerce/src/lib/bagSync.ts
    title: "meet, choose, follower: what the page does with the two bags; canAsk"
  - id: sync-tests
    resource: ../../apps/adyen-agentic-commerce/src/lib/bagSync.test.ts
    title: "Signing in with a bag, the shopper's answer, the account's bag afterwards"
  - id: bag-writes
    resource: ../../apps/adyen-agentic-commerce/src/lib/client.ts
    title: "The browser's bag: every write goes through writeCart, which notes a change to an account's bag"
  - id: bag-writes-tests
    resource: ../../apps/adyen-agentic-commerce/src/lib/client.test.ts
    title: "A change is noted where it is written, also when nothing listens"
  - id: component
    resource: ../../apps/adyen-agentic-commerce/src/components/BagSync.tsx
    title: "The layout's component: the two routes' calls, the marks, the modal (BagAsk)"
  - id: component-tests
    resource: ../../apps/adyen-agentic-commerce/src/components/BagSync.test.tsx
    title: "The modal's words, its two answers, busy and not saved"
  - id: server
    resource: ../../apps/adyen-agentic-commerce/src/server/accounts/bag.ts
    title: "The bags collection, the owner tag, parseBag (whole or nothing)"
  - id: server-tests
    resource: ../../apps/adyen-agentic-commerce/src/server/accounts/bag.test.ts
    title: "The two routes: signed out, another account, a bad line, the cap"
  - id: adr-033
    resource: ../decisions/ADR-033-paid-lines-leave-the-bag-and-the-conversation-resolves-it.md
    title: "ADR-033: a confirmed order takes its own lines out of the bag"
  - id: settle
    resource: ../../apps/adyen-agentic-commerce/src/lib/bagSettle.ts
    title: "The settlement's rules: the ledger (lower), what an order takes (taken), the bag without it"
  - id: settle-tests
    resource: ../../apps/adyen-agentic-commerce/src/lib/bagSettle.test.ts
    title: "A bought bag empties; a later piece, added units and a piece added again stay"
  - id: live
    resource: ../../apps/adyen-agentic-commerce/src/lib/bagLive.ts
    title: "The page's one sync, shared by the layout's component and the page's WebMCP tools"
  - id: server-settle
    resource: ../../apps/adyen-agentic-commerce/src/server/commerce/bag-settle.ts
    title: "The account's copy and an agent's cart after an order: settleOrder, settlePending, lowerLedgers, settlePendingCart, lowerCartLedgers"
  - id: server-settle-tests
    resource: ../../apps/adyen-agentic-commerce/src/server/commerce/bag-settle.test.ts
    title: "Paid elsewhere, added since, put back, webhook replay, recovery, a second browser, who may read an outcome, a UCP cart"
---

# Account bag

## Intent

Owner, 2026-12-03: "si je me connecte je retrouve mon panier, que j'étais en train de faire en
mode guest. Et si j'avais déjà des articles dans mon compte, tu demandes dans une modale au
client s'il veut garder ses anciens articles en plus ou garder uniquement le nouveau panier."
Until now the bag lived in the browser alone (`localStorage`), so an account had no bag to come
back to. The account now keeps one, and a sign-in joins it to the guest's without losing
either by surprise.

## Data sources

| Source                                  | What is read                               | Owner   | Freshness   |
| --------------------------------------- | ------------------------------------------ | ------- | ----------- |
| The browser's `localStorage` bag        | The bag the page and the tools show        | Browser | Per change  |
| SQLite collection `bags` (customer id)  | The account's bag: lines and when it moved | App     | Per request |
| The store's session cookie              | Which account, if any                      | App     | Per request |
| The catalogue                           | Which variant ids exist                    | Repo    | Per request |

## Inputs

- `GET /api/account/bag`: asked by every page on load, a guest's too.
- `PUT /api/account/bag` `{ lines: [{ variantId, quantity }], owner?, settled? }`: signed in
  only; at most 20 lines, each a different catalogue variant with a whole quantity from 1 to 10;
  `owner` is the tag the browser holds for the account it believes it saves for; `settled`
  names the checkouts whose orders that copy already lost its pieces to (ADR-033).
- `GET /api/checkouts/<id>/outcome`: what the store knows of a checkout begun from the bag, asked
  by the browser that holds that bag.
- The shopper's choice in the modal: **Keep both** or **Keep only this bag**. An agent in the
  page gives the same answer through the WebMCP tool `resolve_cart` ([WebMCP](webmcp.md)).

## Outputs

- `GET` answers `{ lines, owner }`: the account's lines (none when it never kept a bag) and
  `owner`, an opaque tag of the account (a hash, never the email or the id), which the browser
  keeps beside its bag to know that bag already is this account's. Signed out: 200 `{ lines:
  [], owner: null }`, as `GET /api/session` answers a guest, so a guest's page logs no failed
  request. Both answers are `Cache-Control: no-store`.
- `PUT` answers the same shape with the lines kept. Signed out: 401 `sign_in_required`. A line
  with an unknown variant, a quantity out of range or a variant named twice, or more than 20
  lines, is refused whole: 400 `invalid_bag`, nothing saved. An `owner` that is not the
  signed-in account's tag (another account signed in since, in another tab): 409
  `bag_owner_changed`, nothing saved, and the browser forgets its mark.
- **At sign-in** (any page load or session change that finds a signed-in shopper whose browser
  bag is not yet marked as this account's):

  | The account's bag | The browser's bag  | What happens                                     |
  | ----------------- | ------------------ | ------------------------------------------------ |
  | empty             | empty or pieces    | The browser's bag becomes the account's; no question |
  | pieces            | empty              | The account's bag fills the browser; no question |
  | pieces            | the same pieces    | Nothing; no question                             |
  | pieces            | different pieces   | The modal                                        |

- **The modal** (the store's shared modal block): "You already have a bag", one line saying
  how many pieces the account kept and how many are in the bag made just now, then **Keep
  both** (the primary action: quantities of a same piece add up, at most 10 of a piece and 20
  lines, the new bag's lines first) and **Keep only this bag** (the account's earlier pieces
  go). Closing it another way keeps both: nothing is dropped without the shopper's word. An
  answer the store did not keep says so ("That was not saved. Your bags are unchanged: try
  again.") and leaves both bags as they were. The question waits on a page where it would cut
  into something else (`/checkout`, `/sign-in`, `/sign-up`, `/consent`, `/device`,
  `/back-office`, `/console`) and comes on the next page (`canAsk`).
- **A confirmed order takes its own pieces out, and nothing else** (owner, 2026-12-04,
  ADR-033; until then only the store's own checkout page emptied the bag, whole, so a payment
  made on Adyen's hosted page left the paid pieces in it). The order is the one Adyen's
  `AUTHORISATION` webhook places; the shopper's return places none
  ([ADR-034](../decisions/ADR-034-agentic-sessions-settled-by-webhook.md)). A checkout made from the bag holds a
  ledger: a count of bag units per piece, the lines it took. Every later change of the bag
  lowers a count to what the bag still holds and never raises it (`lower`), so a piece removed
  and added again, or units added since, are new intentions that stay. When the store has an
  order for that checkout, each piece loses `min(ledger, order, bag)` units (`taken`), once per
  checkout. No checkout page, hosted page or page tool empties a bag whole. One path still
  does, unchanged: the store's own chat mirrors its bag into the site's, and a bag paid in
  the chat empties the site's ([Ask agent](ask-agent.md)).
  - **An agent's cart** (the remote MCP): a checkout made from a UCP cart keeps that cart
    (`cartId`) and the same ledger, lowered when the cart is updated. When its order is
    written, the cart loses the order's lines the same way, once (`settled` on the cart), and
    an order whose settlement did not finish is settled at the next read of that cart
    (`settlePendingCart`). A checkout made from lines the agent named settles no cart.
  - **In the browser** (every bag, a guest's too): the ledgers are kept beside the bag
    (`velune-bag-held`, at most five checkouts; `velune-bag-settled`, the last twenty checkouts
    settled). The cart's Checkout button and the page's `begin_checkout` tool set a ledger; each
    page load, and any page or tool that learns of an order, asks `GET
    /api/checkouts/<id>/outcome` for each ledger and settles (`settleUp`): `paid` with the
    order's own lines, `open` (the ledger waits), `gone` (canceled, expired or not this
    caller's: the ledger is dropped, nothing leaves) or 401 for an account's checkout read with
    no session (unknown: the ledger waits for the sign-in).
  - **On the server** (an account's copy): when the order of an account's checkout made on the
    site is written, its lines leave the account's copy at once (`settleOrder`), so a payment
    made on a phone settles with no browser. The checkout keeps the server's ledger (`bagUnits`,
    lowered at each save of the account's bag, reset when the bag is sent to the checkout
    again). The copy records what each order took (`settlements`, the last twenty), and `GET`
    and `PUT` answer their ids as `settled`. An order written whose settlement did not finish
    is settled at the next read or save of that bag (`settlePending`).
  - **Two copies, one settlement each.** A browser whose bag is the account's and holds no
    change of its own takes the account's copy, already settled, and takes nothing out itself.
    One that holds a change of its own settles its bag with its own ledger and saves it, naming
    the settlement. A browser that saves a copy without naming a settlement the account
    recorded (a second browser that never began that checkout) loses that order's pieces in
    what is saved, and takes the store's answer. A bag that joins an account (the table above,
    or the modal's answer) names none and loses nothing to that account's earlier orders.
- **Afterwards** the browser's bag is the account's: every change is saved to the account, and
  another browser signed in to the same account opens on that bag at its next page load. A change the store
  missed (offline, a page left at once) is marked in the browser (`velune-bag-unsaved`) and sent
  at the next visit instead of being overwritten by the account's copy. A browser bag the
  account cannot keep (more than 20 lines, a piece no longer sold) stays in the browser only.
- **Signing out** leaves the bag in the browser and forgets the mark; the account keeps its
  copy.
- The page's WebMCP tools read the browser's bag, so they see what the page shows, before and
  after the choice ([WebMCP](webmcp.md)). A checkout begun by the page's conversational tools
  is remembered as the bag's own (`bagCheckoutMemory` in `src/lib/client.ts`, the memory the
  cart's Checkout button uses) and holds a ledger, so its confirmed order takes its pieces out
  of the bag, and of the account's, the same way. The tools and the modal share one sync
  (`src/lib/bagLive.ts`): a meeting, an answer, a save and a settlement run one at a time.

## Invariants

1. An account's bag is read and written by that account's session alone; no token, no agent
   and no other account reaches it. Tests: `bag.test.ts` "signed out, there is no bag to read
   and nothing is saved", "what is saved is read again, by that account alone", "a browser
   saving for another account than the one signed in is refused".
2. No piece leaves a bag without the shopper's word: the only path that drops lines is **Keep
   only this bag**, and a failed read or save changes nothing in the browser. Tests:
   `bagSync.test.ts` "a store that does not answer changes nothing", "an answer the store did
   not keep changes neither bag and is asked again".
3. The question is asked only when both bags hold pieces and differ, never over a payment, a
   sign-in, a consent or a console, and not again once answered. Tests: `bagMerge.test.ts` "two
   bags at sign-in"; `bagSync.test.ts` "where the question may be put".
4. The account's bag holds catalogue variants only, 1 to 10 of each, at most 20 lines. Tests:
   `bag.test.ts` "a bag with anything off is refused whole and the kept one stays".
5. The browser stores no email and no customer id for this: the mark (`velune-bag-owner`) is an
   opaque tag. Test: `bag.test.ts` "an account that never kept a bag has none, and its tag
   names no one".
6. A change made in the browser is never overwritten by an older account copy, also when it is
   made while a save or a read is on its way: the page's moves (a meeting, an answer, a save)
   run one at a time, and a save that the bag outran is followed by another. Tests:
   `bagSync.test.ts` "a change the store missed is sent at the next visit instead of being
   overwritten" and the group "changes that cross a save or a read".
7. A change to an account's bag is noted as unsaved by the write itself, not by whoever hears
   it, and the layout's sync sends a noted change as it starts, on any page: a bag emptied by a
   paid order before the sync listened (a checkout page that loads already paid) still empties
   the account's, so paid pieces never come back from it. Only the account's own copy taking
   the browser's place is written without the note. Tests: `client.test.ts` "a change to an
   account's bag is noted where it is written".

8. A confirmed order takes out of a bag only what its checkout took from it, once: a piece or
   units added since, and a piece removed then added again, stay; an order the store does not
   confirm takes nothing. Tests: `bagSettle.test.ts`, the group "a confirmed order takes its own
   units out of the bag"; `bagSync.test.ts` "a guest's bag loses what the order holds, on any
   page, and keeps what was added since", "an order the store does not confirm takes nothing:
   open, unknown, or no answer", "the same order read again takes nothing more", "a piece
   removed then added again while the payment waited stays".
9. Paid pieces do not come back from another copy of the bag, and no copy loses them twice.
   Tests: `bagSync.test.ts` "an account's bag: the store took the pieces, and this browser takes
   the account's copy", "an account's bag with a change of its own: the paid piece leaves, the
   change is saved", "a second browser's unsaved copy does not bring the paid piece back", "a
   guest's bag joining an account loses nothing to that account's earlier orders", "a bag that
   joins an account and moves during that save loses nothing to its earlier orders".
10. The account's copy settles on the server, with no browser, once, and an id opens nothing.
    Tests: `bag-settle.test.ts` "paid on another device, with no browser of the store's: the
    bought lines are gone", "a webhook, its replay and the shopper's return settle once", "an
    order written whose settlement did not finish is settled at the next read of the bag", "an
    agent's own checkout, or a guest's, moves no account's bag", "an account's checkout answers
    that account's session only; an id opens nothing", "the settlement's trace counts pieces
    and names no one".
11. An agent's cart loses its order's lines once, and keeps what was added since. Tests:
    `bag-settle.test.ts`, the group "an agent's cart after its order".

## Determinism

Deterministic: the merge, the decision table, the settlement, the routes. Two browsers changing
the same account's bag at once: the last save wins. Authorised is not captured: the settlement
follows the order the store wrote on Adyen's authorisation.

## Acceptance checks

- Unit tests for the merge and the decision table; route tests (signed out, another account,
  a bad line, the cap); the page's rules with a stand-in browser and store (each answer, a
  refused save, quick changes, a session that ended); the modal's markup.
- In a browser at 375 and 1440 px, light and dark: a guest bag kept after sign-in on an empty
  account; an account's bag found again on a second browser; both with pieces: the modal, then
  each action; a paid order empties the account's bag.

## Out of scope

- A bag for an agent's token (UCP carts are apart), a wishlist, a bag shared between accounts.
- Merging two live browsers line by line; a history of bags.
