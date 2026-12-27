---
type: Component
title: "MCP Apps widgets: the agentic store's carousel and bag inside an agent host, and its plugin"
description: "The product carousel and the bag the agentic store serves as MCP Apps UI resources, rendered inside ChatGPT, Claude or the store's Ask panel, their bridge, and the plugin ZIP."
tags: [component, agentic, mcp, mcp-apps, widgets, chatgpt, plugin]
status: draft
scope: component-mcp-apps-widgets
generated:
  by: claude-code/opus-5.6
  at: 2026-12-26T23:50:00Z
sources:
  - id: store
    resource: ./adyen-agentic-commerce.md
    title: "The store's spec: UCP tools, grants, checkout and payment these widgets call"
  - id: adr
    resource: ../decisions/ADR-017-mcp-apps-ui-on-the-ucp-server.md
    title: "ADR-017: MCP Apps UI on the UCP server"
  - id: widgets
    resource: ../../apps/adyen-agentic-commerce/src/widgets
    title: "The widgets' source: app, logic, bridge, CSS"
  - id: resources
    resource: ../../apps/adyen-agentic-commerce/src/server/mcp/widgets.ts
    title: "The UI resources and prompts served on /mcp"
  - id: plugin
    resource: ../../apps/adyen-agentic-commerce/plugin/atelier-velune
    title: "The plugin package served as a ZIP"
---

# MCP Apps widgets

Split out of the [store's spec](adyen-agentic-commerce.md) on 2026-11-25 so each stays under the
600-line cap. The store's invariants 28 to 30 are invariants 1 to 3 here; tests that cite "28 to
30" mean these.

## Intent

A shopper who talks to an AI agent in a host that renders MCP Apps (ChatGPT, Claude, or the store's
own Ask panel) sees the store's product carousel and bag inside the conversation and can tap
instead of typing. The widgets are a view and a remote control for the shopper's own grant: they
hold no token, no card data and no authority the agent does not already have.

## Data sources

- The store's UCP tools on `/mcp` (search, lookup, product, cart, checkout, saved cards,
  `complete_checkout`), called through the host on the shopper's grant.
- The store's catalogue images, from `PUBLIC_ORIGIN` or inlined by the Ask panel as `data:image/`.

## Inputs

- **Shopper in an agent host's UI ([ADR-017](../decisions/ADR-017-mcp-apps-ui-on-the-ucp-server.md)):**
  the host shows the product carousel or the bag inside the conversation. Its buttons call the UCP
  tools through the host themselves (search, next page, add to bag, quantities, checkout, pay with
  a listed saved card); it never writes to the assistant. The carousel is compact (about two cards
  across the Ask panel, 4:3 pictures, two-line titles, the composition under the title
  when the product's description names it (`compositionOf`), 44 px hit areas) and its cards share
  eight rows, a CSS subgrid (picture, title, composition, price, colours, sizes, action, details),
  so each row starts at one height in every card and a part a card lacks leaves its row empty
  (owner, 2026-11-30, after Apple's guidance on alignment; checked in the iOS Simulator). A
  picture sits in a 4:3 frame of its own (`.pic`): Firefox spread a loaded image's own height
  over every row of the card (owner's screen, 2026-12-01; checked in Firefox 161 and Chrome). The
  price sits at the right of its row; the colours, the sizes and the action each stand a little
  apart from the row above (owner, 2026-12-01). A product's colours and its sizes each sit on one line the shopper swipes sideways, which keeps
  its place after a tap while the rail shows the same answer; the rail's last card holds "Show
  more" while the collection has a next page: its page joins the rail, a product listed once, and
  the rail stays where the shopper is (`withMore`; owner, 2026-12-05: "More" under the rail
  replaced what was shown and read as broken); under the rail "My bag (N items)" sits in the
  middle and opens the bag (`bagLabel`), the count ("20 of 42 shown") at the right; in the store's own panel the header has
  no TEST badge, the page already saying it is a sandbox, while another host shows it (owner,
  2026-11-30). A tap on
  a card (Add to bag, a chip, the stepper) redraws the rail at the same place, so the card tapped
  stays in view; a new answer (a search, the agent's next carousel) and a return from the
  Bag tab start at the first card (the DOM is not unit-tested; checked in the iOS Simulator). A
  tap on Add to bag keeps the collection in view: the card's button becomes a `−` count `+` stepper for that variant, "Added to bag" shows briefly as a green pill over that
  stepper, where the shopper tapped (owner, 2026-11-30), and the Bag tab carries a
  round count that bumps; only a bag the agent shows, or a tap on the Bag tab, opens the bag. In
  the store's own panel, while the widget has no lines of its own, that count is the site's bag
  (`velune.bagCount`) and the tap starts the cart from it (`siteBagCount`, `siteBagCall`; if that
  fails the view says "Your bag holds N pieces." with "Show my bag", never "empty"). The
  two views slide in (none under reduced motion) (`src/widgets/logic.test.ts` "in the bag"). Each
  card's "View product
  details" opens the product's page,
  `/products/<id>?variant=<id>` on `PUBLIC_ORIGIN`, through the host's link opening (`ui/open-link`,
  else `openExternal`); the Ask panel opens it as its own page. Every call is the host's `tools/call` on
  the shopper's grant; the widget holds no token and no card data, and from the host's first
  message on it posts to the host's origin only (keeping `"*"` for the handshake and for an opaque
  `"null"` host origin). It shows the store's refusals in its own plain words for the codes it
  knows, says nothing more where its pay area already says it (`missing_buyer_email`,
  `spend_limit_exceeded`), and for any other code, or none, a general sentence
  ("The store needs a change to this bag before payment."): the store's own text, written for
  agents, never reaches the shopper, in the bag or after a refused tap (`src/widgets/logic.test.ts`
  "no store message reaches the shopper in the store's own words"). A bag the store answered with
  an order leads with a confirmed header (a 44 px tick, "Payment confirmed", the amount paid and
  the order's label) and clears any older note; there is no "Paid on Adyen TEST" line (owner,
  2026-11-30; `src/widgets/logic.test.ts` "only a bag the store answered with an order leads with
  Payment confirmed"). While that paid bag is the widget's, the carousel leads with the same
  header, slim, and "View the order" on the store's own pages, and the Bag tab reads "Order" with
  a tick until a new piece is added (`bagTab`, `src/widgets/logic.test.ts`; owner, 2026-12-05;
  not yet seen in a browser). A missing email reads "Add
  your email to continue to payment." in another host and never sits beside "Checkout ready."; in
  any host that Pay opens `continue_url`. That panel alone, never another host or `window.openai`,
  hears `velune/notifications/total-in-view` once an open checkout's Total row has been in the
  shopper's view ([ask agent](ask-agent.md), invariant 2; `src/widgets/bridge.test.ts` "the total in
  view"). When that panel also says who is shopping (`velune` in the host
  context and in `host-context-changed`: signed in, connected, saved-card count, budget left;
  [ADR-021](../decisions/ADR-021-durable-ask-grant-step-up-and-in-chat-checkout.md)), an open
  checkout leads with one action: Pay in chat (a listed saved card), Raise budget &
  pay in chat, Allow & pay in chat, or "Show my saved cards" when the checkout was read before the
  connection; a budget leads only when nothing else is to fix; each but paying opens
  `#velune-…?checkoutId=` in the panel, and "Continue on website checkout" comes last (`src/widgets/logic.test.ts` "one action leads"). A welcome offer ([ADR-020](../decisions/ADR-020-pay-identity-welcome-offer-and-seasons.md))
  shows as a "Welcome offer (-5%)" row and the tote as a line with no stepper, never sent back in
  an update (`src/widgets/logic.test.ts` "the welcome offer"). In the bag a line's amount sits at
  the right of its name, with "2 × €119.00" under it past one piece (a paid line reads "Qty 2 ·
  €119.00 each"), the tote reads "Free", and the totals say "Delivery", "Free" at no cost. Every
  action wears the store's ink, black in light and the light ink in dark, in every host (owner,
  2026-11-30: "go en noir"). The bag's button reads "Checkout · €X" in another host. In the store's own panel the bag in view
  takes its next step by itself, each step once (`owedStep`, `takeOwed`; owner, 2026-12-05: no
  two taps before the express wallets): a bag with pieces becomes a checkout, and for a guest, or
  an account with no saved card (`offersExpress`), the card shows "Checkout" (`continue_url`, the
  checkout page with every method) and asks the panel for the express wallets, drawn right under
  it (`#velune-express?checkoutId=`: the panel draws Google Pay, Apple Pay and PayPal in the chat,
  the widget's frame cannot); a step the store refused leaves the bag and its own button
  (`src/widgets/logic.test.ts` "the bag in view takes its next step by itself", "Express payment
  is offered where no saved card pays in the chat, nowhere else", "each action is an overlay link on the store, never a payment").

## Outputs

- **MCP Apps UI:** `initialize` announces `resources`, `prompts` and boutique stylist instructions;
  `prompts/list` and `prompts/get` serve `personal-stylist`. `resources/list` serves
  `ui://widget/product-carousel-v2.html` and `ui://widget/cart-checkout-v2.html`
  (`text/html;profile=mcp-app`, inline script and style; `resources/read` keeps v1 aliases; unknown
  URI `-32002`), with `_meta.ui.csp` images from `PUBLIC_ORIGIN` only and `openai/widgetCSP` adding
  that origin to `redirect_domains`. A widget links only to `PUBLIC_ORIGIN` and draws an image
  only from it or from a `data:image/` URL (PNG, JPEG, WebP, GIF or SVG), the form in which the
  Ask panel hands it the store's own images. `search_catalog` and `get_product` name the carousel;
  cart and checkout tools (`complete_checkout` included) name the bag (`_meta.ui.resourceUri`,
  alias `openai/outputTemplate`, `ui.visibility` `["model","app"]`, `openai/widgetAccessible`,
  `openai/toolInvocation`). `bridge.ts` deduplicates host payloads, ignores stale
  `openai:set_globals` after `ui/initialize`, keeps updates silent via `setWidgetState` in ChatGPT
  and structured `ui/update-model-context` elsewhere, and falls back on `openExternal`. The bag
  offers "Save a test card" and "Refresh cards" when no saved card is present. `complete_checkout`
  is destructive and open-world, cancel tools destructive. `src/widgets/` builds into
  `src/server/mcp/widgets.gen.ts` with a source hash check.
- **WebMCP first on the site (owner's brief, 2026-12-02):** the `initialize` instructions of
  `/mcp` and `/mcp/code` end on one sentence, `WEBMCP_PREFERENCE` (`src/server/mcp/widgets.ts`):
  an agent that must use the website directly checks the page's WebMCP tools first and falls
  back to the page only where they do not cover the action. The plugin's skill, and so the
  `personal-stylist` prompt, holds the same words under "On the website", and `/docs/webmcp`
  quotes them. A `tools/call` result that sends the shopper to the site (`requires_escalation`
  with a `continue_url`) carries a second text block, `WEBMCP_HANDOFF_HINT`; the UCP body, its
  `structuredContent` and the URL are unchanged, and no other result has the block. No tool is
  added, nothing is said on REST, and the connector stays the first choice ("directly").
- **Plugin package:** `GET /downloads/atelier-velune-plugin.zip` packages `plugin/atelier-velune/`
  (`plugin.json` meeting OpenAI listing limits, `mcp.json` with Agent Plugins `$schema`,
  `${PUBLIC_ORIGIN}/mcp` and `extensions["com.openai"].auth` `mixed` with CIMD, `personal-stylist` skill,
  icons), without hooks or app references. The Docs no longer offer or describe the ZIP (owner,
  2026-12-04); `/docs/mcp#connect` explains the direct MCP connection.
- **Refusals:** a widget never shows a raw code; the store's payment lock (`payment_in_progress`)
  reads as "A payment for this bag is already in progress."

## Invariants

1. (Store 28.) The UI resources (v2 URIs and v1 aliases) answer where `tools/list` does, load
   nothing outside `PUBLIC_ORIGIN`, match their sources' hash, and serve
   `prompts/list`/`prompts/get` (`src/server/mcp/widgets.test.ts`).
2. (Store 29.) A widget has no authority: its buttons call UCP tools (named `saved_card`,
   single-attempt idempotency keys, extending the open bag) and never send the assistant a
   message, and the bridge pins parent origin and suppresses stale host `toolOutput` / composer
   text (`src/widgets/logic.test.ts`, `src/server/mcp/widgets.test.ts`, `src/widgets/bridge.test.ts`).
3. (Store 30.) The plugin ZIP holds its listed files, `$schema`, `${PUBLIC_ORIGIN}/mcp`, OpenAI
   `mixed` access with OAuth CIMD ([chatgpt-app](chatgpt-app.md), invariant 9) and valid listing fields, with no app reference or hook
   (`src/server/mcp/plugin.test.ts`).
4. The WebMCP sentence is the same, word for word, in both servers' instructions, the skill, the
   prompt and `/docs/webmcp`; the hand-over hint rides only on a `requires_escalation` result
   with a `continue_url`, as one extra text block beside an unchanged body
   (`src/server/mcp/widgets.test.ts` "a hand-over to the site carries the WebMCP hint beside the
   body, never inside it", "the hint needs both an escalation and a URL to open";
   `src/server/mcp/codemode.test.ts`; `src/server/mcp/plugin.test.ts`;
   `src/components/docs/docs.test.tsx`).

## Determinism

No model runs in a widget. Its view is a pure function of the last tool result it was handed
(`src/widgets/logic.ts`); its buttons map one tap to one tool call.

## Acceptance checks

- Both widgets in a browser inside a stand-in host (both bridges, both modes, 375 and 1440 px,
  light and dark); in ChatGPT, the owner's own account: the carousel renders, a by-hand "Add to
  bag", and a saved-card payment after the host's confirmation.
- In the Ask panel: one frame per conversation, product pictures as `data:image/` URLs.

## Out of scope

- A widget that pays without the host's confirmation, or holds a card or a token.
- Hooks or app references in the plugin package.
