---
type: Component
title: "Account bag: a signed-in shopper's bag is kept with the account and joined to a guest's"
description: "The agentic store keeps a signed-in shopper's bag on the server. At sign-in a guest's bag stays; when the account already holds pieces too, a modal asks to keep both or only the new bag."
tags: [component, agentic, bag, account, sign-in, modal]
status: draft
scope: component-account-bag
generated:
  by: claude-code/fable-5.2
  at: 2026-12-03T23:55:00Z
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
- `PUT /api/account/bag` `{ lines: [{ variantId, quantity }], owner? }`: signed in only; at
  most 20 lines, each a different catalogue variant with a whole quantity from 1 to 10; `owner`
  is the tag the browser holds for the account it believes it saves for.
- The shopper's choice in the modal: **Keep both** or **Keep only this bag**.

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
- **Afterwards** the browser's bag is the account's: every change is saved to the account, and
  another browser signed in to the same account opens on that bag at its next page load. A paid
  order empties both (the browser's bag empties and that change is saved). A change the store
  missed (offline, a page left at once) is marked in the browser (`velune-bag-unsaved`) and sent
  at the next visit instead of being overwritten by the account's copy. A browser bag the
  account cannot keep (more than 20 lines, a piece no longer sold) stays in the browser only.
- **Signing out** leaves the bag in the browser and forgets the mark; the account keeps its
  copy.
- The page's WebMCP tools read the browser's bag, so they see what the page shows, before and
  after the choice ([WebMCP](webmcp.md)). A checkout begun by the page's conversational tools
  is remembered as the bag's own (`bagCheckoutMemory` in `src/lib/client.ts`, the memory the
  cart's Checkout button uses), so its paid order empties the bag, and the account's, the same
  way.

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

## Determinism

Deterministic: the merge, the decision table, the two routes. Two browsers changing the same
account's bag at once: the last save wins.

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
