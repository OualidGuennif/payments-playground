---
type: Component
title: "WebMCP: the agentic store's pages hand an agent in the shopper's browser its shopping and checkout tools"
description: "When a browser exposes document.modelContext, every shopping page registers fourteen tools (catalogue, cart, sign-in and sign-up pages, seven checkout steps) that act as the page's buttons do; no tool pays or takes a credential."
tags: [component, agentic, webmcp, browser-agent, sign-in]
status: draft
scope: component-webmcp
generated:
  by: claude-code/fable-5.2
  at: 2026-12-03T23:22:00Z
sources:
  - id: store
    resource: ./adyen-agentic-commerce.md
    title: "The store's spec: the browser API, the cart, checkouts, the customer session"
  - id: chatgpt
    resource: ./chatgpt-app.md
    title: "The two sign-in doors: OAuth through /mcp, the site's own sign-in for a browsing assistant"
  - id: tools
    resource: ../../apps/adyen-agentic-commerce/src/lib/webmcp.ts
    title: "The shop tools, their schemas, the return a sign-in gets (resumePath), all-or-none registration"
  - id: checkout-tools
    resource: ../../apps/adyen-agentic-commerce/src/lib/webmcp-checkout.ts
    title: "The checkout steps as page tools: the bag's lines, the bag's remembered checkout"
  - id: checkout-spec
    resource: ./conversational-checkout.md
    title: "The conversational checkout: the steps' contract, answers and invariants, shared with /mcp"
  - id: tools-tests
    resource: ../../apps/adyen-agentic-commerce/src/lib/webmcp.test.ts
    title: "Naming and size budgets, schemas, registration, the tools against the real API, signing in"
  - id: register
    resource: ../../apps/adyen-agentic-commerce/src/components/WebMcpTools.tsx
    title: "Registers the tools on a shopping page; reads the session from GET /api/session"
  - id: resume
    resource: ../../apps/adyen-agentic-commerce/src/lib/resume.ts
    title: "Where a sign-in returns: a dead checkout goes to the bag (resumeAfterSignIn)"
  - id: resume-tests
    resource: ../../apps/adyen-agentic-commerce/src/lib/resume.test.ts
    title: "A kept page, an open checkout, and an unknown, cancelled or expired one"
  - id: draft
    resource: https://webmachinelearning.github.io/webmcp/
    title: "WebMCP, W3C Web Machine Learning Community Group draft: document.modelContext"
---

# WebMCP

## Intent

An agent built into the shopper's browser, or an assistant that browses the site in its own
browser (ChatGPT without the store's plugin), does on the page what the shopper would: search,
fill the bag, open the checkout. The page offers these as tools, so the agent does not click
through the interface. Owner, 2026-12-03: such an agent must also know, at once, **that a
sign-in is needed, where to open it and where to go on afterwards**, without asking the shopper
for a password in the chat. The remote `/mcp` server and its OAuth are apart and unchanged
([ChatGPT app](chatgpt-app.md), two sign-in doors).

## Data sources

| Source                                 | What is read                                  | Owner   | Freshness   |
| -------------------------------------- | --------------------------------------------- | ------- | ----------- |
| `GET /api/catalog`                     | Products, variants, prices                    | App     | Per call    |
| The browser's `localStorage`           | The shopper's bag and the bag's open checkout | Browser | Per call    |
| `GET /api/session`                     | Whether the session cookie names a customer   | App     | Per call    |
| `POST /api/checkouts`, `.../:id/lines` | The bag's checkout, made or reused            | App     | Per call    |
| `POST /api/conversation/:tool`         | One checkout step, run for the page's session | App     | Per call    |
| The address bar (`location.pathname`)  | The page a sign-in returns to                 | Browser | Per call    |
| `WEBMCP_ORIGIN_TRIAL_TOKEN` (public)   | Sent as `Origin-Trial` on pages               | Owner   | Per request |

## Inputs

When the browser exposes `document.modelContext` (W3C draft; Chrome origin trial, or the
`#enable-webmcp-testing` flag), every page but the shopper's own (`/account`, `/consent`,
`/device`, `/back-office`) registers at load, with no click, fourteen tools
(`src/lib/webmcp.ts`, `src/lib/webmcp-checkout.ts`), each with an `inputSchema` and an `outputSchema`, and tells a browser
that waits for late tools when they are in (`waitForToolsUntil`, Chrome 160):

| Tool               | Input                                        | Does                                      |
| ------------------ | -------------------------------------------- | ----------------------------------------- |
| `search_catalog`   | `query`, `category`, `max_price_eur`, `limit` | Reads the catalogue (read-only)          |
| `view_cart`        | none                                         | Reads the bag and `signed_in` (read-only) |
| `add_to_cart`      | `product_id`, `colour`, `size`, `quantity`   | Adds a variant, or lists the choices      |
| `update_cart_item` | `variant_id`, `quantity` (0 removes)         | Changes a line                            |
| `start_checkout`   | `email` (the shopper's own), `account`       | Makes or reuses the bag's checkout, opens it |
| `start_sign_in`    | none                                         | Opens the store's `/sign-in` in this tab  |
| `start_sign_up`    | none                                         | Opens the store's `/sign-up` in this tab  |

Then the seven steps of the [conversational checkout](conversational-checkout.md), under the
same names, descriptions and input schemas as on `/mcp` (`begin_checkout`,
`set_checkout_contact`, `set_checkout_destination`, `list_delivery_options` (read-only),
`select_delivery_option`, `prepare_payment`, `get_checkout_status` (read-only); contract in
`src/lib/conversation.ts`). The store runs each for the page's session through `POST
/api/conversation/:tool`. The page adds one thing: `begin_checkout` sends the bag's lines the
catalogue still knows and resumes the checkout remembered beside the bag (replacing one that is
paid, ended, gone or another account's), then remembers the live one as the bag's own, as the
cart's Checkout button does. A checkout the agent names itself is answered as it stands.

`start_checkout` invents no email, opens the checkout page and keeps the bag
([storefront](agentic-storefront.md), Bag); the shopper gives their contact, chooses the
delivery and pays there. `/mcp` says to try these tools first on the site
([MCP Apps widgets](mcp-apps-widgets.md#outputs)).

## Outputs

- **Answers** match each tool's `outputSchema`, a refusal included (`added: false` with
  `choose_colour`, `choose_size`, `sold_out`; `started: false` with `empty_cart`,
  `invalid_email`, `refused`).
- **The session:** `view_cart` and a started checkout carry `signed_in`, read from
  `GET /api/session`; a read that fails counts as signed out.
- **Asking for a sign-in:** nothing a guest can do asks for one. Only `start_checkout` with
  `account: true` (the shopper wants the checkout on their account), signed out, makes no
  checkout and answers `{ started: false, reason: "sign_in_required", next_action:
  "start_sign_in", next }`. These names are the store's own, not WebMCP's.
- **`start_sign_in`:** signed out, it opens `/sign-in?next=<return>` in the same tab (a
  navigation inside the page, as `start_checkout` does) and answers `{ started: true,
  signed_in: false, url, returns_to, next }`: the page's URL for a host that must open it
  itself, and the words that an opened page proves no sign-in. The shopper signs in on the
  page, or in the secure sheet the host may draw over the form (ChatGPT's, reported by the
  owner 2026-12-03); the store neither triggers nor draws that sheet. The return is the
  store's choice, never the agent's: the current page's path without its query when it is a
  shopping page, else `/cart` (`resumePath`). Signed in already: `{ started: false, reason:
  "already_signed_in", signed_in: true }`, nothing opens. Asked on `/sign-in` or `/sign-up`:
  `{ started: false, reason: "sign_in_open", signed_in: false, next }`, nothing opens.
- **`start_sign_up`:** as `start_sign_in`, for `/sign-up?next=<return>`, only when the shopper
  chose to create an account: `{ started: true, signed_in: false, url, returns_to, next }`, the
  words saying an opened page is no account; `already_signed_in` signed in; `sign_up_open` on
  `/sign-up` itself. It takes no input.
- **The checkout steps** answer the shared contract: the checkout's view, the list of delivery
  options, or `{ error: { code, message, fields?, choices? } }`. `prepare_payment` answers the
  payment page's link (`next_action.url`) and navigates nowhere: opening it is the shopper's
  move. The page reads the store's three answers (a checkout, the options, a refusal) through
  one reader (`readStepAnswer`); any other body, or no answer, is `store_unavailable`, never a
  guess. Test: "the page reads each of the store's three answers, and anything else as no
  answer".
- **After the sign-in** the form loads the return page afresh, so its tools register again;
  the bag is the same (`localStorage`), and `start_checkout` reuses the bag's remembered
  checkout instead of making a second.
- **The return, checked on the server:** `/sign-in` and `/sign-up` keep a `next` only when it
  is a path on this site (`safeNext`), and send one that names a checkout which is unknown,
  cancelled or expired to `/cart` (`resumeAfterSignIn`).

## Invariants

1. No tool pays, lists orders or touches consent and grants: no input takes a payment
   instrument or card data, `prepare_payment` only answers the page where the shopper pays, the
   status names its own checkout's confirmation alone, and `/account`, `/consent`, `/device` and
   `/back-office` register none. Tests: "no tool pays or reads orders", "the step tools take no
   credential and no card data", "no tools on the shopper's own pages".
2. The fourteen tools register under one signal, all or none, and leave when the page does.
   Tests: the "registration" group.
3. The tools hold no secret and see only what the page itself shows; `start_checkout` sends no
   email the shopper did not give. Test: "start_checkout with no email invents none".
4. No tool takes a password, a code, a cookie or a token, and `start_sign_in` and
   `start_sign_up` take no input at all: the agent cannot name where a sign-in returns. Tests: "start_sign_in takes nothing from
   the agent", "the return is this page's path".
5. `start_sign_in` never says the shopper signed in, opens nothing when they already are, and
   opens nothing again on the sign-in page (no loop). Tests: "claims no sign-in", "signed in
   already", "asked again on the sign-in page".
6. A guest's browsing, bag and checkout never ask for a sign-in; `account: true` signed out
   makes no checkout. Tests: "a guest checkout never asks for a sign-in", "a sign-in that never
   happens leaves the guest path open".
7. A sign-in never returns outside this site or to a dead checkout. Tests:
   `src/lib/resume.test.ts`; the store's `safeNext` tests.

## Determinism

Deterministic: the tools, their schemas, the return path and the server's check of it. Not the
store's: whether an agent picks a tool, and whether its host shows a sign-in sheet.

## Acceptance checks

- `bun test src/lib/webmcp.test.ts src/lib/resume.test.ts`: names and descriptions within the
  draft's rules and Chrome's budgets (name 30, description 500, parameter 150, output 1.5K
  characters), each answer matching its `outputSchema`, all-or-none registration and its
  readiness hint, the bag and checkout calls against the API, and the sign-in group.
- In a browser, a stand-in `document.modelContext` sees the fourteen tools register on `/shop` and
  leave on `/back-office`; signed out, `start_checkout` with `account: true` answers
  `sign_in_required` and stays; `start_sign_in` opens `/sign-in?next=%2Fshop`; a wrong
  password leaves the page, the bag and the guest path as they were; after a sign-in the page
  is `/shop` again, `view_cart` says `signed_in` with the same bag, `start_sign_in` answers
  `already_signed_in`, and two `start_checkout` calls give one checkout.
- In ChatGPT's own browser (the owner's account): the tool call, the store's page, whether the
  secure sheet shows, the session, the resumed step. The agent cannot run this one.

## Out of scope

- Paying inside a tool: the payment is a page the shopper opens (Adyen's hosted page, or the
  checkout page `start_checkout` opens).
- Drawing or triggering a host's sign-in sheet; any private host API; a second sign-in system.
- The remote `/mcp` server, its OAuth and the plugin ([ChatGPT app](chatgpt-app.md)).
