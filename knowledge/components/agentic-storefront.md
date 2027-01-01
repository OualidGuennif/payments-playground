---
type: Component
title: "Agentic storefront: the flagship pages, the 42-piece catalogue, its OpenAI product feed and the Personal Shopper's place on the page"
description: "The human face of the agentic store: catalogue data, product feed, header and Developers menu, GSAP motion, cart and unified checkout, and the Personal Shopper rail and sheet (ADR-019)."
tags: [component, agentic, storefront, catalog, feed, gsap, checkout]
status: draft
scope: component-agentic-storefront
generated:
  by: claude-code/opus-5.6
  at: 2027-01-01T01:50:00Z
sources:
  - id: adr
    resource: ../decisions/ADR-019-flagship-storefront.md
    title: "ADR-019: why the flagship storefront, the feed, GSAP and the inline Personal Shopper"
  - id: adr-020
    resource: ../decisions/ADR-020-pay-identity-welcome-offer-and-seasons.md
    title: "ADR-020: the Pay email modal and its email check, the first-order welcome offer, seasons a month early"
  - id: store
    resource: ./adyen-agentic-commerce.md
    title: "The store's spec: UCP, MCP, PAP, accounts, payments (unchanged by this doc)"
  - id: ask
    resource: ./ask-agent.md
    title: "The Ask agent's spec: the chat behind the Personal Shopper"
  - id: catalog
    resource: ../../apps/adyen-agentic-commerce/src/server/catalog
    title: "The catalogue data (products.ts: 42 products, colours, sizes, feed attributes) and the OpenAI feed (openai-feed.ts)"
  - id: pages
    resource: ../../apps/adyen-agentic-commerce/src/app/page.tsx
    title: "The home page"
  - id: page-transition
    resource: ../../apps/adyen-agentic-commerce/src/app/template.tsx
    title: "The template every page enters through: a short fade and rise on each navigation"
  - id: shop
    resource: ../../apps/adyen-agentic-commerce/src/app/shop
    title: "The shop page (filters in components/shop/ShopBrowser.tsx)"
  - id: product
    resource: ../../apps/adyen-agentic-commerce/src/app/products
    title: "The product page"
  - id: components
    resource: ../../apps/adyen-agentic-commerce/src/components
    title: "Storefront components: ProductCard, VariantPicker, DevelopersMenu, ThemeSwitch, shop/, motion/ (GSAP)"
  - id: developer-links
    resource: ../../apps/adyen-agentic-commerce/src/lib/developerLinks.ts
    title: "The Developers menu's links, shared by the header and the mobile menu"
  - id: theme
    resource: ../../apps/adyen-agentic-commerce/src/lib/theme.ts
    title: "The theme's storage key and the head script that applies it before first paint"
  - id: welcome-offer-tests
    resource: ../../apps/adyen-agentic-commerce/src/server/commerce/welcome-offer.test.ts
    title: "The welcome offer's tests: eligibility, amounts, the claim's refusals, the tote's pictures"
  - id: seasons
    resource: ../../apps/adyen-agentic-commerce/src/lib/seasons.ts
    title: "The season of a UTC date: its tote, its top bar line, its ambience"
  - id: activity
    resource: ../../apps/adyen-agentic-commerce/src/lib/activity.ts
    title: "The store's visible-time clock and count, its clock a copy of packages/ui's (ADR-036)"
  - id: ambience-field
    resource: ../../apps/adyen-agentic-commerce/src/lib/ambience-field.ts
    title: "The ambience's particles on one canvas and the drift, a copy of packages/ui's"
  - id: seasonal
    resource: ../../apps/adyen-agentic-commerce/src/lib/seasonal.ts
    title: "The season's home copy and Ask questions, and the day's turn of its pieces"
  - id: payment-methods
    resource: ../../apps/adyen-agentic-commerce/src/lib/payment-methods.ts
    title: "The card brands a session names, Cartes Bancaires first"
  - id: payment-session-tests
    resource: ../../apps/adyen-agentic-commerce/src/server/payments/adyen.test.ts
    title: "The payment session's tests: the methods, the order line, card keeping per account"
  - id: payment-session
    resource: ../../apps/adyen-agentic-commerce/src/server/payments/adyen.ts
    title: "The Adyen session request: the order's methods, the card save's brands, the store mode"
  - id: checkout-refresh
    resource: ../../apps/adyen-agentic-commerce/src/lib/checkoutRefresh.ts
    title: "When the checkout page reloads, waits for the chat's express wallets or shows a fresh read (refreshOf)"
  - id: checkout-refresh-tests
    resource: ../../apps/adyen-agentic-commerce/src/lib/checkoutRefresh.test.ts
    title: "refreshOf's tests: reload a moved unpaid bag, never a paid one, wait while the chat holds it"
  - id: accepted-wait
    resource: ../../apps/adyen-agentic-commerce/src/lib/acceptedWait.ts
    title: "What a page does with a read of its checkout after Adyen Web accepted a payment (afterAccepted)"
  - id: accepted-wait-tests
    resource: ../../apps/adyen-agentic-commerce/src/lib/acceptedWait.test.ts
    title: "afterAccepted's tests: an order, a reopened or canceled checkout, the end of the wait"
  - id: connect
    resource: ../../apps/adyen-agentic-commerce/src/lib/connect.ts
    title: "Whether a sign-in belongs to the connect step, and for which agent (connectStep)"
  - id: connect-tests
    resource: ../../apps/adyen-agentic-commerce/src/lib/connect.test.ts
    title: "connectStep's tests: a consent request and the device page are the step, any other page is not"
  - id: test-cards
    resource: ../../apps/adyen-agentic-commerce/src/lib/testCards.ts
    title: "The Adyen TEST cards and the 3-D Secure TEST password shown above Drop-in on the checkout"
  - id: openai-feed
    resource: https://developers.openai.com/commerce/specs/feed
    title: "OpenAI: product feed schema (read 2026-11-27)"
verified:
  - at: 2026-11-30
    check: "Local TEST: chat Pay paid EUR 89.00 and 98.95 (TEST Visa). iOS Simulator, Safari bar at the top and at the bottom: sheet above the keyboard, page hidden, latest message on the composer, carousels in full, drags leave the page still, page back after a send or a close; real LLM."
  - at: 2026-11-27
    check: "v0.11.0 local (TEST), check green on b866dbc: guest Pay modal opened Drop-in; a new account paid EUR 89.50 with 5 % off and the tote (TEST Visa, Authorised), order and account show both; Shopper widget Pay opened the modal; 1440, 1024 docked, 390 px, light and dark."
  - at: 2026-11-27
    check: "Local (127.0.0.1:8003, TEST): a guest checkout paid with Adyen's TEST Visa, Authorised (WF5LWXPHDFWRSV75); Pay with no email marked, centred and focused the field; rail 440 px with Ctrl+K at 1440, sheet 447/812 px at 375, light and dark, no overflow."
---

# Agentic storefront

## Intent

The store a person sees at `agentic.payments-playground.com`: a modern editorial fashion
storefront where a shopper browses, asks the Personal Shopper, and pays on Adyen TEST without
being asked twice who they are. Agents keep using UCP, MCP and PAP exactly as before
([store spec](adyen-agentic-commerce.md)); they get the richer catalogue for free. Owner decision
2026-11-27 ([ADR-019](../decisions/ADR-019-flagship-storefront.md)).

**Counts.** Owner decision 2026-12-11 ([ADR-036](../decisions/ADR-036-privacy-first-analytics-and-console.md)):
the store counts its visitors without a cookie, in its own SQLite (`src/server/analytics/`, a copy
of the platform's `analytics.ts`): `POST /api/activity` takes a page's view or visible seconds from
the store's own pages only (`Sec-Fetch-Site` or `Origin`, 120 a minute per address), sent by
`components/ActivityTracker.tsx` from the root layout on every route change; starting a payment
session (`/api/checkouts/:id/session` and `express-session`) counts a TEST; the console's
Analytics tab reads them.

## Data sources

| Source                                  | What is read                                                | Owner | Freshness          |
| --------------------------------------- | ----------------------------------------------------------- | ----- | ------------------ |
| `src/server/catalog/products.ts`        | 42 products: ids, colours, sizes, prices, feed attributes   | Repo  | Shipped with build |
| `src/server/catalog/art.ts`             | One original SVG drawing per product shape and colour       | Repo  | Shipped with build |
| `src/lib/seasons.ts` and the clock (UTC) | The season: its tote, top bar line and ambience            | Repo  | Per request        |
| `src/lib/seasonal.ts` and the clock (UTC) | The season's home copy, Ask questions and the day's pieces | Repo  | Per request        |
| The store's orders                      | Whether an account has ordered (welcome offer)              | App   | Per request        |
| The site session and the Ask session    | Signed in or not, the account email, an agent connection    | App   | Per request        |

## Inputs

- **Shopper:** category, search and filter choices; colour and size; bag edits; delivery choice;
  in the Pay email steps (the `/checkout` modal) an email, then a password (sign in or a new account) or Pay as guest with a name and a phone, and
  the welcome offer; Drop-in; the Personal Shopper's messages and one-click budget.
- **Feed reader:** `GET /api/feeds/openai.json` and `GET /api/feeds/openai.jsonl`, no credentials.

## Outputs and refusals

- **Catalogue:** five categories in this order: clothing, footwear, bags, accessories, essentials
  (14, 7, 7, 9 and 5 pieces; twelve winter pieces joined on 2026-11-30, owner: "more pieces,
  always classy"). Every product has a subtitle, a description of two or three
  sentences, material, care, fit, origin, three highlights, gender, weight in grams, packed
  dimensions in centimetres and a demo rating with a review count, shown as demo data. Over UCP,
  a product's and a variant's `description.plain` ends with "Composition: … Care: …", so an agent
  can say what a piece is made of and how to wash it (owner, 2026-11-30; `ucp-shapes.test.ts`). A markdown
  keeps the paid price in `price` and the earlier one in `compareAt`. Pictures are the SVG drawings
  at `/api/art/<variant>.svg`.
- **Product feed:** one row per variant with the spec's current names: `item_id` (the variant id),
  `group_id` (the product id), `listing_has_variations`, `variant_dict` (colour and size), `title`,
  `description`, `url`, `brand`, `seller_name`, `seller_url`, `image_url` (the SVG drawing; the
  spec's examples are JPEG and PNG, so a reader that wants a photograph gets none), `availability`
  (`in_stock` or `out_of_stock`), `price` as "amount EUR" (the price before a markdown when there is
  one, with `sale_price` the paid price), `gtin` (a valid EAN-13 in GS1's 200 to 299 in-store
  range, stable per variant id), `mpn`, `condition`, `product_category`, `color`, `size`,
  `size_system` (EU, absent for one size), `gender`, `age_group`, `material`, `pattern`, `weight`
  with `item_weight_unit` (g), `dimensions` (cm), `target_countries` and `store_country` (FR),
  `shipping_price` (standard delivery, free from 100 EUR), `accepts_returns`,
  `return_deadline_in_days` (30), `return_policy` (`/legal#returns`), `review_count`,
  `star_rating`, `is_eligible_search`, `is_eligible_checkout`, `seller_privacy_policy` and
  `seller_tos`. No `additional_image_urls`: each variant has one drawing. JSON answers
  `{ "items": [...] }`; JSONL one row per line. Both are public and cacheable for 300 s.
- **Header:** a slim seasonal sandbox bar ("Winter Edition · Agentic Commerce Sandbox · 5% off &
  free Winter Tote on your first order"; its first two parts under 640 px); the wordmark (ATELIER
  VELUNE, VELUNE under 640 px); from 1280 px, in the window's centre, New and the five departments
  then, after a hairline and in the muted colour, the Developers menu (Connect an agent, Technical
  docs, Back Office, OpenAI product feed, Agent console); on the right what a shopper does: Ask
  Lune, the only framed pill, then quiet controls without a frame (`.icon-btn`, 44 px): the theme
  switch (system, light, dark, kept in `localStorage` and applied by a head script before the
  first paint), Sign in (a person icon) or the account's initial on every width (it follows
  `velune:auth-changed` at once) and the bag, an icon whose count is a small badge from one item (owner, 2026-12-03:
  five framed pills of the same weight read as a mess). Below 1280 px a menu icon holds the
  departments, the Developers links and the theme, never the account. Header items never wrap onto a second line. Page width (UI policy): every page, the
  header's row and the footer sit on one centred column of at most 1140 px (`.page-frame`, side
  margins `clamp(16px, 4vw, 48px)`), so the wordmark and the bag line up with the content (owner,
  2026-12-03: a header wider than the page read as misaligned); beside the docked Shopper the
  row keeps the window and its left edge follows the content's. The Adyen TEST notice stays on
  `/legal` alone (owner, 2026-12-03: not in the footer, not on the modals). The footer
  (`SiteFooter`, owner 2026-12-03, after Apple's Human Interface Guidelines) shows the brand with
  one line, then three groups on the same column, Shop (the departments), Help (Returns, Terms
  of service, Privacy: anchors of `/legal`) and Developers, with 44 px rows under a finger and a
  denser list under a pointer, then one row: the copyright. A product card (`ProductCard`) keeps
  one rhythm: the name on one line (two on a phone, where every card keeps room for two), a
  line about it, the price on its own line (a sale price beside the old one), then the swatches
  on a row of one height, so a grid's cards are all the same height.
- **Connect step** (owner, 2026-12-03, after ChatGPT opened the store's sign-in from a chat): the
  pages an assistant opens in its own sheet or popup, `/consent/:id`, `/device`, and `/sign-in`
  or `/sign-up` when their `next` leads to one of those (`src/lib/connect.ts`), are one card under
  the store's name and nothing else (`ConnectShell`, `data-connect`): no seasonal bar, header,
  footer, ambience or Shopper, so no link leads out of a sign-in, and the card is centred on any
  height; the footer's Terms and Privacy stay under the card, opening `/legal` in a new tab. The sign-in there has its title and, under the password, one small line: "Your
  password stays on this page: <agent> never sees it."; the agent's name comes from the pending
  request. The consent card shows the store's and the agent's marks joined, "Connect <agent>",
  the masked account, the permissions as one list with the tick on the right, the budget only
  when the agent asks to pay, the warning beside the decision, then Allow over Deny, each the
  card's width. A sign-in from the store itself keeps the usual page. The Personal Shopper is
  not drawn on `/sign-in` or `/sign-up`, where a password is typed. An account's open checkout
  read with no session (an agent's `continue_url` opened in an assistant's webview) says so above
  the summary and offers Sign in, which returns to that checkout; its delivery choice waits for
  the sign-in, and the link carries no token (`src/server/commerce/commerce.test.ts`, "an
  account's checkout asks a signed-out viewer to sign in").
- **Home:** follows the store's season (`src/lib/seasonal.ts`, owner 2026-11-30: no spring outfit
  in winter): the eyebrow "Winter edition · 42 pieces", the hero's materials line, its Ask question
  ("Help me pick an outfit for a winter evening") and its picture, one of the season's hero pieces
  that turns each UTC day; five department tiles; "The winter edit", eight of the season's pieces
  that turn by one place each UTC day (`src/lib/seasonal.test.ts`); a Personal Shopper section
  with the season's three questions, which open the panel and send the question at once (owner,
  2026-11-30), and a dark band that opens straight on the three ways to shop (yourself, your
  agent at the MCP address, the feed links), with no visible title (owner, 2026-11-27).
- **Shop:** every filter applies in the browser as the shopper taps or types (department, New in,
  for women or men, price band, on sale, colour, size; sort featured, new, price, rating) and the
  address follows (`/shop?category=…&q=…` and the rest), so links and the Personal Shopper's
  `open_page` open the same view; 2 columns, 3 from 768 px, 4 from 1280 px; under 1024 px the
  filters are a bottom sheet. A card's markdown price sits beside its struck earlier price on a
  row that wraps, so a 375 px card never scrolls the page sideways (2026-11-30, 2026-12-03). A card says
  "1 colour" or "N colours"; tapping or hovering one of
  its swatches shows that colour's picture and points the card's link at that variant.
- **Product page:** sticky picture with colour thumbnails, badge, demo rating labelled "(demo
  data)", price with the struck earlier price on a markdown, colour swatches, a size grid, Add to
  bag (the button says "Added to bag ✓" for a moment), "Ask Lune" with the Shopper's mark right under it, then how many of the chosen variant the bag holds with its link, the composition with
  percentages and the care under the description, in view (owner, 2026-11-30), folds (details,
  fit, delivery and returns), an "OpenAI feed & UCP data" fold with the variant's UCP id and feed row,
  and Complete the look (the best-rated piece of up to four other departments that suits the same
  shopper). Opening a fold never widens the page: both columns may shrink (`min-w-0`) and the feed
  row scrolls inside its box.
- **Bag:** two columns from 1024 px (lines, then a sticky summary); each line has its drawing,
  colour and size, a quantity stepper (1 to 10) and Remove; the summary shows how far the bag is
  from free standard delivery (`FREE_SHIPPING_FROM`, the server's own threshold), the subtotal and
  the total: an estimate with standard delivery at first, then the store's own price of the
  bag's checkout once read (`bagSummary`: a delivery or a welcome offer chosen on its page
  earlier still stands, is named, and is what the wallets charge), then Checkout, a line "OR"
  and "Express payment", in that order (owner, 2026-12-03); the express wallets sit in a
  rounded, bordered box under that title, centred, 40 px high under the 44 px Checkout, and no
  note stands under either action (owner, 2026-12-03, same day)
  (`ExpressPay`: Apple Pay and Google Pay share a row and PayPal has its own (owner, 2026-12-05);
  one of the two alone takes the row; each is clipped to one pill in its own cell, since two
  wallets on one row ran under each other in production on 2026-12-03, and wears its mark alone
  (`buttonType: "plain"`); the cell shows the keyboard's focus,
  `.express-wallets`; on the bag's own checkout, made or reused
  500 ms after the bag settles and drawn again for each new bag; the contact from the wallet,
  and from Apple Pay's sheet the delivery address too, invariant 17;
  while the chat shows its own wallets for that checkout the page's wait, `useChatHold`; owner,
  2026-12-02). It asks for no email and sends none. Checkout opens
  the bag's checkout and keeps the bag: the bag empties only once the store's answer names an
  order, so Back from the checkout shows it again (owner, 2026-12-02: a guest lost the bag on
  Back). The browser remembers the bag's open checkout (`velune-bag-checkout`), and a second
  Checkout sends the bag's lines to that one (`POST /api/checkouts/:id/lines`) instead of making
  another; a checkout that is paid, closed, expired or not this shopper's gets a new one
  (`src/lib/bagCheckout.ts`). A signed-in shopper's bag is also kept with the account, and a
  sign-in joins it to the guest's, asking in a modal when both hold pieces ([account
  bag](account-bag.md)).
- **Checkout:** the title, then two columns from 1024 px: the steps Contact, Delivery and Payment,
  and a sticky order summary (above the steps on a phone). A signed-in shopper's receipt goes to
  their account email, labelled "Your account", and they are never asked for one; an account with
  no order yet may apply the welcome offer in one tap. A guest reads "Add your email to continue:
  sign in, create an account or continue as a guest" with "Add your email", which opens the Pay
  email modal; Delivery and Payment stay locked ("Add your email in step 1 first.") until the
  checkout has an email (owner, 2026-11-27), then Drop-in opens and scrolls into view. Once Adyen
  answers with an order, the page replaces itself with `/orders/:id` at the top, so Safari never
  keeps the payment form's scroll on a shorter page (owner, 2026-11-27). The summary shows
  a welcome offer as a green "Welcome offer (-5%)" row and the free tote line with its picture.
  Above Drop-in, a folded "Test cards" lists four Adyen TEST cards
  (`src/lib/testCards.ts`, the values of `packages/ui/testData.ts`) that copy without spaces, and
  the 3-D Secure challenge's TEST password, `password` (owner, 2026-11-27).
- **Order page** (`/orders/:id`; owner, 2026-12-06): a till receipt fed out of a printer's slot,
  light paper in both themes: "Your order is on its way!" and the day it arrives by, but "Order
  received, payment pending." while Adyen has not authorised it; the order number, date, payer,
  status, lines, total, address, Adyen reference, and a barcode drawn from the number. An order's
  number is `ECFR` and nine digits from a SQLite count, ECFR000000001 first (`src/lib/orderNumber.ts`,
  `nextCount` in `src/server/core/db.ts`); older orders keep their eight characters. The number only
  names the order: its link keeps the random `ord_` id, so counting cannot open another's order.
- **Drop-in** (`DropinPanel`; owner decision 2026-11-27): an order's session lists the store's
  methods in `allowedPaymentMethods` (`ORDER_PAYMENT_METHODS`, `src/server/payments/adyen.ts`;
  the same list serves a session made in Adyen's hosted mode, which the checkout page never
  makes: it is the conversational checkout's payment page, `src/server/commerce/hosted.ts`):
  cards (Cartes Bancaires first, then Visa, Mastercard, American Express, Discover, Diners and
  UnionPay; TEST in euros shows all but Discover), Apple Pay, Google Pay, Klarna (its
  three ways to pay), PayPal, Wero, MB WAY, Bizum and Pix; cards are named by those brands,
  never as `scheme` (which lets in every brand the account has), and Drop-in reads them from the
  session (owner, 2026-11-27). The card asks first for the cardholder's name, optional, and sets
  `autoFocus`, `keypadFix` and `disableIOSArrowKeys` for iOS Safari. Adyen shows only what the merchant account offers for France in euros, so MB WAY
  (Portugal), Bizum (Spain) and Pix (Brazil, in reais) stay hidden here; the owner keeps them
  listed. The session carries one line item, the whole order at its amount, since Adyen offers
  Klarna only when the line items add up to it. A card save's session lists the card brands alone, with no
  line item, and an express session has none either (invariant 17). Apple Pay and Google Pay sit above the list
  as express buttons (`instantPaymentTypes`), "Buy with", black on the light theme and white on the
  dark one, with round ends like the store's buttons (the pay button and PayPal's too; fields keep
  12 px corners); Apple Pay shows only in Safari, on a domain registered for it in the Adyen TEST
  account. An account's session asks before keeping a card ("Save for my
  next payment": `askForConsent`, `CardOnFile`) and shows its saved cards (Drop-in always shows them, and only an owner's session names a shopper);
  a guest's has neither.
  The form wears the store's colours in both themes through Adyen Web 6's CSS custom properties on
  `.dropin-surface` (surfaces, labels, outlines, the pay button at rest, hover and press, the focus
  ring, corners, type). The pay button's lock is an image of Adyen's: a filter of the store
  (`--pay-lock-filter`) turns it black on the dark theme's light button. The card fields, drawn in Adyen's frames, take the theme's text and
  background when Drop-in mounts; a switch of the header's theme mounts Drop-in again on the same
  Adyen session, with no new session (a card number typed before the switch is typed again), but
  never while a payment is in flight or once Adyen has answered it. The chat draws no Drop-in:
  its express wallets are `ExpressPay` (invariant 17), and the frameless `flat` form of the
  removed chat sheet is gone (2026-12-02).
- **Pay email modal** (`PayIdentityModal` on `/checkout` only: the chat has no payment sheet any
  more, its bag offers Express checkout or this page, owner 2026-12-02; [Ask](ask-agent.md); it
  opens by itself for a guest who still owes a contact, invariant 18):
  "Add your email address", one field and Continue, then the email check below. An account's email shows
  "Welcome back" with the email and Change, a password ("Sign in & continue to payment") or a
  passkey; the checkout is then claimed for the account with the welcome offer asked (the store
  grants it to a first order only), and the header and the Personal Shopper follow at once
  (`velune:auth-changed`); "Continue as guest instead" stays. A new email offers "Create an
  account & get 5% off" (name optional, a password of 12 to 128 characters, the saving, the
  seasonal tote's picture and the new total shown) or "Pay as guest" (the standard total, no
  account). Pay as guest then asks, on the same card, for a first name, a last name and a phone
  number for the delivery, all three required (owner, 2026-12-02). They go with the email through
  `POST /api/checkouts/:id/email` `{ email, firstName, lastName, phone }`: a name of 1 to 60
  characters, a phone of 6 to 15 digits kept as `+` and digits (else 400 `invalid_buyer_details`).
  The email is set once; a checkout that has its email but lacks a detail (one an agent handed
  over) takes the three alone. The store keeps them on the checkout, on its order and in a guest
  record (`guests`, keyed by a hash of the lowercased email, replaced when given again or when an
  order with the three is placed, never read back from a typed email), and it
  refuses a payment session for a checkout no account owns that lacks one (409
  `missing_buyer_details`). The Back Office shows a name as its initial and a phone as its last
  two digits (`maskEmails`). When the check
  answers 429, the modal offers Pay as guest and Sign in. A centred card from 640 px; below, a
  bottom sheet that rises (`.velune-sheet`, still under reduced motion) from the bottom of the
  visual viewport (`ChatOverlayModal`, which follows `window.visualViewport`), so it sits above the
  iOS keyboard and never under the address bar (owner's iPhone screenshots, 2026-11-27 and
  2026-11-30, ADR-021); its title and close button, and a `header` when it has one,
  stay in view while its body scrolls (owner, 2026-11-30); fields take focus by themselves only
  with a fine pointer. Escape and the backdrop close it, focus stays inside, 16 px fields on touch
  screens. The checkout page (`CheckoutPay`) reloads when its total or lines move, so its Drop-in
  is priced right, but never once the checkout is paid, and never while one of the chat's express
  wallets is paying that checkout (`chatPays` in `src/lib/client.ts`; owner, 2026-11-30): a reload
  would end the wallet's Adyen session mid-payment. Wallets that are only shown hold nothing
  back: they show with every bag, and a page that waited for them kept the old fee and total
  after a delivery chosen on it (owner, 2026-12-05). The rule is `refreshOf`
  (`src/lib/checkoutRefresh.ts`, tested): wait while the chat pays, reload an unpaid bag that
  moved, else show. Over the Personal Shopper its buttons say the shopper stays in the chat ("Sign in &
  return to chat", "Create account & apply 5% off").
  Its backdrop is frosted dark glass (`.velune-scrim`: blur over the scrim at 55 %, 70 % without
  blur; owner, 2026-11-30); the filters sheet's and the Personal Shopper sheet's darken the page
  in both themes (`--color-scrim`: the ink in light, black in dark, where the ink turns light).
- **Email check** `POST /api/session/check-email` `{ email }`: another site (the proxy, then
  `Origin` and `Sec-Fetch-Site` read again) or no `X-Velune-Check: 1` gets 403 `forbidden`; 15
  calls per client address per 15 minutes, counted before the body is read (429 `rate_limited`
  with `Retry-After`); 400 `invalid_email` for a malformed address; else 200 `{ "exists": boolean
  }` with nothing more, `Cache-Control: no-store`, never sooner than 45 ms after it began. The
  trace keeps the email masked. It never asks for the playground's basic auth: it is a guest's
  way to Drop-in on a public checkout. Sign-in keeps one refusal, "Wrong email or password".
- **Welcome offer:** `POST /api/checkouts/:id/claim` `{ applyWelcomeOffer?: boolean }` (signed in,
  else 401 `sign_in_required`; another key 400 `invalid_request`) binds an open checkout to the
  signed-in customer and their email (another customer's: 404 `not_found`; paid, closed or being
  paid: 409). With `applyWelcomeOffer` and no order on the account, the checkout takes the season's
  offer: 5 % off the item subtotal (rounded to the cent) and a "{Season} Tote Bag Edition" line at
  €0.00; the answer says `welcomeOfferApplied`. `POST /api/checkouts` takes the same flag for a
  signed-in shopper. Free delivery is judged on the subtotal before the discount. The payment
  session checks again, and so does the form's last step before Adyen (`pay-intent`, for a form
  opened before another checkout of the account was paid): an account that has ordered since loses
  the offer and the step is refused (409 `welcome_offer_ineligible`), so the page reloads with the
  new total before paying. An agent pays a checkout carrying the offer only on that account's own
  grant; any other agent's payment is refused (409 `welcome_offer_account_only`) and the offer
  stays, while a complete with no instrument still hands the checkout to the shopper. A claimed
  checkout's buyer (the account's email and name) shows over UCP and MCP only to that account's
  own grant with `profile`. The
  payment record and the order keep the offer, and the order's amount check prices with it. The
  checkout, the order page, the account's orders, UCP answers (a negative `discount` total and the
  tote line at 0) and the Back Office show it; `GET /api/account` says `firstOrderEligible`. The
  tote's picture is `/api/art/velune-welcome-tote-<season>.svg` (four names, any other 404); it is
  no catalogue product, feed row or id an order can name.
- **Seasons** (`src/lib/seasons.ts`, UTC): winter from 21 November, spring from 21 February, summer
  from 21 May, autumn from 21 August, each to the 20th before the next. The layout reads the season
  per request; it names the tote and the top bar, and a faint ambience (`SeasonalAmbience`, owner 2026-12-11: light snow,
  petals, motes or leaves on one canvas, `src/lib/ambience-field.ts`, a copy of
  `packages/ui/ambience-field.ts` kept equal by its test, settling into a low drift; no pointer
  events, light and dark) draws it in digital's quiet tone, its drift 16 px high (11 on a phone). Reduced motion hides it. `packages/ui/seasons.ts` holds the same dates for
  the other apps; this app's image is built from its own folder, so it keeps its copy, and
  `packages/ui/seasons.test.ts` fails if the two differ
  ([ADR-029](../decisions/ADR-029-digital-seasonal-ambience.md)).
- **Layers:** the ambience `z-10`, the minimised Personal Shopper `z-30`, the header and its menus
  `z-40`, the open Personal Shopper `z-50`, the Pay email modal and the chat's overlays (card
  save, budget, chat-pay confirmation) `z-[60]`. Opening the Personal
  Shopper closes the header's menus (`velune:close-menus`); opening the Menu or the account menu on
  a phone minimises an open Personal Shopper.
- **Personal Shopper:** the Ask panel under its new name, called Lune in its own header: a rail from 1024 px (440 px, 520 px from 1280 px)
  that is a card under the seasonal bar and the header (which both keep the whole window and
  stay on top, the header above the rail so its menus open over it), 12 px lower, its top
  rounded (`--rail-top` in `globals.css`; owner, 2026-12-03); a sheet of
  88 or 96 % of the dynamic viewport below with only the composer in its footer, held to the
  bottom of the visual viewport (`#ask-panel[data-sheet]` in `globals.css`, `useVisualViewport`):
  the iOS keyboard shrinks it to the visible height with its header and composer in view, the
  minimised bar rides 12 px above the keyboard, and a conversation read to its end stays there,
  also while an answer's widget takes its height (`stillAtEnd` in `askLogic.ts`, tested)
  (owner's iPhone screenshots, 2026-11-30: it sat under the keyboard). While the keyboard is up
  the page behind an open sheet is hidden (`html[data-ask-keyboard]`, set by `AskPanel`): iOS
  Safari paints the page in the strip under its address pill and keyboard bar, where it clips
  fixed boxes, so products showed under the composer. An open or wide sheet on a phone holds the
  page still (`html:has(#ask-panel…)` in `globals.css`: no overflow, no overscroll): a drag on its
  header, on the scrim or past the conversation's end scrolled the page behind it and folded
  Safari's bars (owner, 2026-11-30). iOS still scrolls the page to bring the focused composer into
  view, so after a keyboard that came up over the sheet, `AskPanel` puts the page back where it
  stood when the sheet opened (or where a link opened under it landed), once the keyboard is down
  or the sheet closes or minimises; a docked rail or a minimised bar leaves the page free. Tested
  with Safari's address bar at the bottom (Compact) and at the top. As in a messaging app, a
  short conversation sits on the composer with its latest message at the bottom, and opening the
  sheet shows the latest message (owner, 2026-11-30). It has Cmd/Ctrl+K, a
  header line and three questions per kind of page (before the first message), the bag's count,
  and the widget with its express wallets as one card; Pay opens its overlays above it and never
  leaves the chat unless the shopper taps "Continue on website checkout"; it reads the site
  session as soon as it changes and steps aside on a phone when a product or checkout page opens
  ([Ask spec](ask-agent.md), Panel; ADR-021).
- **Transitions:** each page enters with a short fade and an 8 px rise (`app/template.tsx`,
  CSS keyframes, about 240 ms, filled backwards so no transform stays on the page), and a
  product's picture fades in when its colour changes; neither runs under reduced motion, and the Personal Shopper, outside the template,
  keeps its conversation across pages. Nothing else snaps either (owner, 2026-12-03): a content
  fold (`.fold`: the product page's sections and its feed data, the test cards, an agent's
  permissions, the consent's details, a trace's row) opens and closes over its own height in
  260 ms where the browser animates to `auto` (`interpolate-size`) and fades in elsewhere; a
  header menu drops in (`.menu-pop`); the docked Shopper slides in while the page makes room at
  the same pace; Drop-in and the express wallets hold their place with a pulsing block
  (`.skeleton`, named for a screen reader) instead of a line of text; and a link whose page takes
  more than 150 ms runs a thin accent bar under the header (`NavProgress`) until the page
  arrives, 8 s at most. All of it is still under reduced motion.
- **GSAP entrances** (`motion/`: the shop's grid, the revealed sections, the home hero) animate
  opacity and transform only, never `visibility`, so what they animate is still hit: a card
  clicked as `/shop` hydrates opens its product (AEI-56; e2e test in `tools/e2e/agentic.e2e.ts`,
  motion on and the CPU slowed 4 times). Their rise can still move a small link from under a press
  made as the page hydrates: the home hero's button, 0/5 with the CPU slowed 4 times (AEI-68).
- **Glass** (`.velune-glass`, `.velune-glass-pill`, ADR-021): the sticky header, the Personal
  Shopper's rail, sheet and minimised bar, the overlays and the header menus (Menu, Developers,
  account) are translucent and
  blurred in both themes, opaque under `prefers-reduced-transparency: reduce`; Drop-in keeps an
  opaque card and text keeps AA contrast.

## Invariants

1. The 13 product ids and their variant ids that existed before ADR-019 stay. Test:
   `src/server/ucp/ucp-shapes.test.ts` "search pages ten by default and its cursor walks the rest
   once" (every product listed once across pages).
2. Category filters on MCP, UCP REST and WebMCP accept the five categories. Tests:
   `src/server/ucp/identity.test.ts` "search reads UCP's categories (any of) and price range; the
   old category still works"; `src/lib/webmcp.test.ts` "search returns compact products within
   1.5K, filtered like the shop".
3. Motion never runs under `prefers-reduced-motion: reduce`.
4. A signed-in shopper is never asked to sign in or for an email by the cart, the checkout or the
   Personal Shopper. Tests: `src/server/ask/agent.test.ts` "a signed-in shopper is never sent to a
   sign-in form", "a signed-in shopper's receipt email"; `src/server/ask/api.test.ts` "a signed-in
   shopper's checkout carries their account email from the start, masked".
5. Ratings and review counts are labelled demo data wherever a person reads them.
6. The feed has one row per variant, unique ids, valid and unique EAN-13s in the 200 range, the
   spec's names and money format, and the same rows in JSON and JSONL. Tests:
   `src/server/catalog/openai-feed.test.ts` (six tests).
7. The shop's filters keep only matching pieces, split prices into bands that cover every piece
   once, read a plural search word as its singular and sort without reordering the catalogue.
   Tests: `src/components/shop/filter.test.ts` (seven tests).
8. The checkout's test cards are Adyen's published TEST numbers, the same values as the suite's
   shared list. Test: `packages/ui/testData.test.ts` (outside the app: its image carries no
   package source, and `src/selfContained.test.ts` refuses an import that leaves the app).
9. A season starts on the 21st of November, February, May and August (UTC), leap days included.
   Test: `src/lib/seasons.test.ts` (three tests).
10. The email check answers `{ "exists": boolean }` only, and only to the store's own pages, with
    the header, under its limit and with a valid email; its trace never holds the email; the modal
    picks no path on an unclear answer. Tests: `src/server/accounts/customers.test.ts` "the email
    check" (four tests); `src/components/payIdentity.test.ts` (three tests).
11. The welcome offer is asked for, never applied by itself; it goes to an account with no order,
    once, priced on the server and checked again before the payment session, at the form's
    `pay-intent` and before an agent's payment, which needs that account's grant (a refusal leaves
    the offer in place); a claimed checkout's buyer reaches no other agent; the payment's amount
    is the discounted total. A checkout without it keeps its catalogue prices and three totals.
    Tests: `src/server/commerce/welcome-offer.test.ts`; the UCP and checkout price tests unchanged.
12. A guest's email stays set once: a second `POST /api/checkouts/:id/email` is 409 `email_set`.
    Test: `src/server/accounts/customers.test.ts` "a checkout handed over without an email takes
    one at its link, once".
13. A payment session lists exactly the store's methods: an order's `ORDER_PAYMENT_METHODS`, with
    one line item at the order's amount, an express session's the three wallets and a card save's the card brands, both with no line item, and none lists `scheme`. Only an account's session can keep a card, an order's only once
    the shopper ticks the box; a guest's names no shopper reference and no store mode. Test:
    `src/server/payments/adyen.test.ts`.
14. A guest's checkout with no email, or with an email but not the three details ("Add your
    details"), shows Delivery and Payment locked, with no payment form and no Pay button. Tests:
    `src/components/CheckoutPay.test.tsx` "a guest with no email sees step 1's button and steps 2
    and 3 locked", "a guest's checkout with an email but no details keeps steps 2 and 3 locked".
15. Opening the checkout never empties the bag: only a paid order of the bag's own checkout does,
    and a second Checkout reuses the open checkout it remembers. Tests:
    `src/lib/bagCheckout.test.ts`; `src/lib/webmcp.test.ts` "start_checkout makes the server's
    checkout from known lines, then opens its page".
16. A guest pays only after giving a first name, a last name and a phone number: the guest route
    refuses an email without them, a payment session refuses a checkout no account owns that
    lacks one, the three are kept in the guest record, and the Back Office never shows a name or
    a phone in full. Tests: `src/server/commerce/guest.test.ts`;
    `src/server/back-office/back-office.test.ts` "a guest's name and phone are masked".
17. Express checkout (owner, 2026-12-02) is Adyen's Apple Pay, Google Pay and PayPal Components
    on one Sessions session that lists those three alone and may start without the buyer's
    email (`POST /api/checkouts/:id/express-session`). When a wallet authorises, its email, name
    and phone and the claim of the checkout reach the store in one step, for that session only
    (`/express-contact`, `claimExpressPayment`), with the session's claim key, which the
    express-session answer gives that browser alone and the store keeps only hashed: the
    session's id alone names nothing on the four routes that take one (`expressPayment`; the
    form's `pay-intent` knows no express session): 404 `not_found`, Adyen not asked, nothing
    written. The contact is checked like a guest's and never
    replaces one already given, a contact the store refuses claims nothing, and a claim it
    refuses (another payment, a bag or a price that changed, a session a newer one replaced)
    saves no contact. Nothing is claimed earlier, so a wallet that stops (PayPal shares no
    phone, a closed sheet) never keeps the checkout from its own page, and nothing ever frees a
    hold on the browser's word. Nor does a browser settle a payment: a form shows what Adyen
    Web tells it (`onPaymentCompleted`, `onPaymentFailed`), the order is the `AUTHORISATION`
    webhook's, and `GET /sessions/{id}` is never called
    ([ADR-034](../decisions/ADR-034-agentic-sessions-settled-by-webhook.md)). The page's wait for that order is bounded
    (`src/lib/acceptedWait.ts`, `acceptedWait.test.ts`): it reads while visible, ends when the
    store lets go with no order or after the hold's 15 minutes and one more, and then says the
    payment is unconfirmed. A shopper's authorised payment whose checkout still lacks the
    contact places no order and is held like an amount mismatch. An account's checkout needs no
    contact from the wallet. Each express session is a new payment attempt and only the newest
    may claim, so the browser starts one per checkout at a time: wallets drawn at once (React
    mounts twice in development) share one request (`sharedStart`), and a claim refused because
    the bag, its session or its welcome offer changed (`checkout_changed`,
    `welcome_offer_ineligible`; `repricedRefusal`) draws the wallets again on a new session, its
    reason left on screen until the next tap, while the page reads the store's price again (the
    bag page's summary, the chat's bag), so the total shown is the one the wallets charge (owner, 2026-12-02: Google Pay answered "Payment failed", its wallet on a replaced
    attempt). Apple Pay's sheet also asks where the order goes (owner, 2026-12-03: "nowhere to
    enter the address"; Adyen's Apple Pay express guide: `requiredShippingContactFields` with
    `postalAddress`, `onShippingContactSelected`), unless the checkout goes to a pickup point
    (`needsAddress`); a delivery that moves between an address and a pickup point after the
    wallets were drawn, even at the same price, refuses the claim (`checkout_changed`), so the
    wallets are drawn again and ask what the new delivery needs. A wallet's address is delivered in Europe only
    (`DELIVERY_COUNTRIES` in `src/lib/delivery.ts`: the EU, Iceland, Liechtenstein, Monaco,
    Norway, Switzerland, the United Kingdom, at the same fees; owner, 2026-12-03: France alone
    left nothing to choose in Google Pay on TEST, whose test profiles hold no French address):
    the sheet says so on another country (`shippingContactInvalid` on `countryCode`) and the
    store checks the address again with the claim (`expressAddress`: a name and a city of 1 to
    60 characters, a street of 1 to 100, a country of that list, a five-digit postal code in
    France and 3 to 10 letters, digits, spaces or hyphens elsewhere; else 400
    `invalid_delivery_address`, nothing claimed).
    Apple Pay's total never moves: the fee follows the method and the subtotal, never the
    address. Google Pay's sheet (owner, 2026-12-03: "I still cannot choose the address and the
    delivery in Google"; Adyen's Google Pay express guide) asks the address too, in the same countries
    (`allowedCountryCodes`, and `SHIPPING_ADDRESS_UNSERVICEABLE` from `onPaymentDataChanged`),
    and offers standard or express with the store's own fee and total for each, which the
    session answer carries (`delivery.options`); the choice goes with the claim (`delivery`),
    becomes the checkout's method and sets the payment's amount, and a refused claim leaves the
    checkout and the payment as they were. Since a wallet may change the amount, an express
    session is made not payable (`payable: false`), and Adyen Web's `beforeSubmit` asks the
    store to make it payable once, at the amount the store itself holds for that payment
    (`POST /api/checkouts/:id/express-payable`, `makeExpressPayable`): never an amount from the
    browser; only the checkout's newest express session, on an open checkout no other payment
    holds, and for Apple Pay and Google Pay only while that session's claim holds it. It sends no
    line item, so Adyen takes the amount a delivery moved
    ([API notes](../references/adyen-checkout-api-notes.md)). The payment's `payable` keeps the
    wallet that asked and how it ended: `asking` (a second ask is `payment_in_progress`),
    `given` (the browser has the data that pays; the same wallet at the same amount goes on with
    it, anything else is `checkout_changed`) or `failed`, for good. Once Adyen has answered, the
    checkout is read again: the data goes to the browser only if the checkout is open, the session
    still its newest, and its hold still there (PayPal, which has not claimed yet: nobody else's).
    In every other case, an update refused or unanswered included, the data is kept back, this
    session's own hold ends at once, and the session claims and asks nothing more. A payment
    that fails after the sheet changed the delivery reads the page's price again, and draws the
    wallets again once Adyen's answer has released the checkout. One the store stops at
    `express-payable` is ended by the page itself, since Adyen Web calls `onPaymentFailed` for no
    wallet stopped there (6.49.0; e2e test in `tools/e2e/agentic.e2e.ts`): the page reads the price
    again in the same case, and draws the wallets again on a new session, the reason left on
    screen, unless that session may still pay (`sessionOver`). The address is kept on
    that payment's record once its claim passed and on the order it pays (`shipTo`), never on
    the checkout: another payment of the same checkout ships to the place its page shows. The
    order page shows "Delivered to": the whole address to the order's own signed-in account,
    the postal code and city (and the country when it is not France) to anyone else; the Back Office shows the name as an initial and
    no street; no agent, UCP answer or trace carries it. PayPal's lightbox (owner, 2026-12-03;
    Adyen's PayPal express guide) shows the shopper's PayPal address and, for an order that
    ships, the same two deliveries: an address outside the delivery countries is refused in the
    lightbox (`onShippingAddressChange`, `COUNTRY_ERROR`), and each opening or change goes
    through the store (`POST /api/checkouts/:id/express-paypal`, `updateExpressPayPal`), which
    prices the delivery now chosen itself and sends Adyen the PayPal order's amount and delivery
    methods (`/paypal/updateOrder`); the browser names a method, never an amount. Adyen takes
    that amount only as the order's first amount plus the delivery selected (422 otherwise,
    seen on TEST 2026-12-03), so PayPal's session, for an order that ships, is made payable at
    the price without delivery (`express-payable` with `wallet: "paypal"`, `paypal.base`), and
    the lightbox adds the delivery. Asking so binds the session to PayPal (`payable.wallet`) and
    gives no right by itself: any other wallet's claim, a PayPal claim on a session not bound to
    it, and one before the lightbox took its delivery from the store, is refused before it claims
    (`checkout_changed`, wallets drawn again), and its webhook places an order only if it names
    PayPal (`paymentMethod` `paypal`); otherwise the payment waits for a person, as an amount
    mismatch does. PayPal's claim
    ships by the method the store last sent, at that amount, with the address of the approved
    order. PayPal shares a phone only when the merchant's PayPal account asks for one, so its
    claim alone, on a session bound to it, may come with the email and the name without a phone
    (`phoneWaived` on that payment), and its order is placed so; every other way of paying
    still needs a guest's phone. An order is only placed for the amount Adyen authorised, equal to
    the payment's. A payment recorded before `payable` existed counts as given once it has its
    final amount, and names no wallet.
    Tests: `src/server/commerce/express.test.ts`; `src/server/commerce/express-payable.test.ts`;
    `src/server/commerce/express-orders.test.ts` (every order of the steps); `src/lib/sharedStart.test.ts`;
    `src/lib/delivery.test.ts` "an order's delivery line";
    `src/lib/bagCheckout.test.ts` "the bag's summary"; `src/lib/expressContact.test.ts`;
    `src/server/payments/adyen.test.ts` "an express session lists Apple Pay, Google Pay and
    PayPal alone, guest or account".
18. The checkout page asks a guest's contact by itself: a checkout that arrives owing the email,
    or a guest's name and phone, opens the Pay email modal at that step with no tap, once; an
    account's, a complete guest's, a closed checkout and a payment's return open nothing.
    Tests: `src/components/CheckoutPay.test.tsx` "the contact modal opens by itself".
19. A sign-in is the connect step only when its `next` is a consent request or the device page;
    there it carries the password note naming the agent and no line about the account, and on
    the store it is unchanged.
    Tests: `src/lib/connect.test.ts`; `src/components/SignInForm.test.tsx`.

## Determinism

The catalogue and the feed are pure functions of the build and `PUBLIC_ORIGIN`.

## Acceptance checks

- `bun run check` green; the invariants' tests pass.
- In a browser at 375 and 1440 px, light and dark: home, shop, a product page, cart and checkout
  read cleanly; a signed-in shopper is never asked who they are.
- At 1440x900 and 390x844, light, dark and reduced motion: the seasonal bar, Sign in in the header,
  the Menu above the minimised Personal Shopper, the header whole above the docked rail, the
  ambience faint and absent under reduced motion, a product fold that leaves the page's width.
- Pay with no email, on `/checkout` and in the Personal Shopper: an account's email signs in and
  Drop-in opens; a new email creates an account and pays the discounted total with the tote on
  the order, and a second order gets no offer; Pay as guest opens Drop-in at the standard total.
- `/sign-up` with an email that has an account offers "Sign in as" with the email prefilled; in
  dark mode an autofilled field stays dark.
- Drop-in on TEST: Google Pay above the list in Chrome, only the listed card brands and the listed
  methods the account offers for France, the store's pay button and card fields in light and dark
  (and after a theme switch) at 375 and 1440 px, and a card payment Authorised.

## Out of scope

Photographs (the SVG drawings stay until real pictures exist); `apps/adyen-digital`,
`apps/adyen-v6-styling` and `apps/landing`; any change to the agent protocols' contracts.
