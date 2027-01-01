---
type: Component
title: "Ask agent: the agentic store's own chat, a Flue agent behind a five-stage gate"
description: "The agentic store's chat for guests and shoppers: a Flue agent shopping over the store's own MCP like any PAP client, server-only keys, a five-stage gate, a score per session, a password console, OpenAI voice."
tags: [component, agentic, ask, flue, llm, security, console, voice]
status: draft
scope: component-ask-agent
generated:
  by: claude-code/opus-5.6
  at: 2027-01-01T01:55:00Z
sources:
  - id: adr
    resource: ../decisions/ADR-018-ask-agent-flue-in-process.md
    title: "ADR-018: why Flue in-process, Pi's providers, the store's own MCP and GPT-Live"
  - id: store
    resource: ./adyen-agentic-commerce.md
    title: "The store's spec: MCP tools, grants, budgets, consent, device sign-in, widgets"
  - id: app
    resource: ../../apps/adyen-agentic-commerce
    title: "The app; this feature lives in src/server/ask, src/components/ask and src/app/console"
  - id: flue
    resource: https://flueframework.com/docs/guide/tools/
    title: "Flue 2.3: tools, MCP connections (allowlist, auth resolver, custom fetch)"
  - id: gpt-live
    resource: https://developers.openai.com/api/docs/guides/live-delegation
    title: "OpenAI GPT-Live: client delegation and the server sideband"
  - id: pid-skill
    resource: https://github.com/alexyyyander/prompt-injection-defense/blob/master/skill/SKILL.md
    title: "Prompt-injection defense skill 1.1.0 (MIT): 12 attack families, rules D1 to D10"
  - id: owasp-llm01
    resource: https://genai.owasp.org/llmrisk/llm01-prompt-injection/
    title: "OWASP LLM01:2025 Prompt Injection: prevention and mitigation"
  - id: msft-xpia
    resource: https://learn.microsoft.com/en-us/security/zero-trust/sfi/defend-indirect-prompt-injection
    title: "Microsoft: defend against indirect prompt injection (layers, isolation, least privilege)"
---

# Ask agent

## Intent

Owner decision 2026-11-25 ([ADR-018](../decisions/ADR-018-ask-agent-flue-in-process.md)): the
agentic store gets its own assistant, "Ask agent", in a right sidebar (full screen on demand, a
sheet on phones), for guests and signed-in shoppers. It runs a Flue agent in the store's process,
and that agent shops **through the store's own MCP server** with the same tools, scopes, budgets
and consent as ChatGPT or any PAP agent: it holds no privilege of its own. A signed-in shopper may
connect it to their account through the standard device sign-in and consent screen, after which it
may pay with a saved card within the budget they set. Model keys stay on the server; shoppers never
choose a model or an effort. Every message passes five stages: deterministic security,
deterministic context, an LLM guard, the agent, a deterministic output filter. A password-protected
`/console` lets the owner pick models, watch sessions and test the agents. On OpenAI conversations a
voice mode (GPT-Live) talks to the same agent through the same gate.

## Data sources

| Source                                   | What is read                                                    | Owner  | Freshness          |
| ---------------------------------------- | --------------------------------------------------------------- | ------ | ------------------ |
| `.env` / Render variables (never read by tooling) | `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `MISTRAL_API_KEY`, `DEEPSEEK_API_KEY`, `CONSOLE_PASSWORD`, `VOICE_MODE_PASSWORD`, `ASK_*` defaults (`.env.example`) | Owner | Boot |
| SQLite (`DATABASE_PATH`)                 | Ask sessions, messages with stage verdicts and costs, console settings and audit log, console sessions, the house client's id | App | Per request |
| Flue's SQLite (`dirname(DATABASE_PATH)/flue.sqlite`) | Flue's own conversation records, one instance per Ask session | Flue | Per submission |
| The store's MCP handler (in-process `handleHouseMcp`, no route) | UCP catalogue, cart, checkout and order tools; widget resources | App | Per tool call |
| Pi's model catalogue (`@earendil-works/pi-ai`) | Model ids, reasoning support, per-million-token prices (USD) | Pi | Package version |
| Model providers (HTTPS)                  | Answers, tool calls, usage (input, output, cache read, cache write) | Provider | Per call |
| OpenAI GPT-Live (`/v1/live/sessions`, sideband WebSocket) | Voice session, transcripts, delegation events | OpenAI | Per call |

## Inputs

- **Shopper message** `POST /api/ask/messages` `{ text: string ≤ 1,000 chars after NFKC, page?:
  store path, bag?: [{ variantId, quantity }], shown?: { id, total, currency } }` (the site's bag: at most 20 lines, catalogue ids,
  1 to 10 each; anything else is dropped; `shown`: the last checkout total the tab had in view, invariant 2), with the `av_ask` cookie (httpOnly, `SameSite=Lax`; on https `__Host-av_ask`, `Secure`, path `/`;
  on a loopback http run path `/api/ask`; two values are none) naming the session. The customer comes from the store's own session cookie, never
  from the body. A browser's first message starts its session, with the same checks as `POST
  /api/ask/session`. Every Ask POST needs `X-Ask: 1` (a header no other site can send without a
  CORS preflight the store refuses) and, when the browser sends `Sec-Fetch-Site`, `same-origin`.
- **Session** `GET /api/ask/session` (read, creates nothing); `POST /api/ask/session` (start a new
  one, ending the current); `POST /api/ask/session/end`.
- **Connect** `POST /api/ask/connect` (signed in only) starts a device sign-in for the house
  client and returns the store's `/device` URL with the user code filled in; `GET /api/ask/connect`
  polls it. Tokens never leave the server. **One click** `POST /api/ask/connect/inline`
  `{ spendLimit }` (EUR minor units, an integer from 100 to 100,000; else `invalid_budget` 400),
  same checks as connect: the house client's device request is approved at once for the session's
  signed-in shopper with that budget (`decide`, traced as a consent on this path) and redeemed, so
  the grant is a real one the account page lists and revokes; answered `{ state }`; an account at
  its 100 active agents gets 400 `access_denied`, its consent is declined and no poll is left pending. An account that already
  has an active house grant keeps it: connect reuses it at its own limit and creates no second one
  ([ADR-021](../decisions/ADR-021-durable-ask-grant-step-up-and-in-chat-checkout.md)).
- **Chat-pay confirmation** `POST /api/ask/confirm-pay` `{ confirm: { password } | { challengeId,
  response } }` (same checks as connect: signed in, else 401 `not_signed_in`; a live conversation,
  else 409; normal mode, else 403 `strict_mode`): the account's own step-up (`confirmIdentity`,
  its failure limits, the passkey's user verification); on success the customer session's
  `confirmedAt` is now, traced without the proof, answered `{ confirmed: true, stepUpRequired:
  false }`; a wrong proof keeps the account's refusal (401 `invalid_login` or `invalid_passkey`).
- **Widget action** `POST /api/ask/widget` `{ name, arguments, shown? }` from a widget in the panel: a
  shopper's tap (`shown`: the total drawn beside the Pay button, invariant 2), forwarded to `/mcp` as the session's identity, allowlist below. A widget's
  `ui/message` is refused: a widget never writes to the agent.
- **Receipt email** `POST /api/ask/checkout-email` `{ checkoutId, email, firstName, lastName,
  phone }` (a guest: the store's own rule, [storefront](agentic-storefront.md) invariant 16; 400
  `invalid_buyer_details` without the three) or `{ checkoutId, account: true }` (signed in: the
  account's email, read on the server, set alone on a checkout no account holds), for a checkout this conversation's widgets showed; no
  page calls it since the chat's payment sheet went (2026-12-02). No model or widget holds them, and the answer carries no buyer.
- **Checkout claim** `POST /api/ask/checkout-claim` `{ checkoutId, applyWelcomeOffer? }` (signed
  in, else 401 `not_signed_in`; a checkout this conversation showed, else 404 `checkout_unknown`):
  the store's claim ([storefront spec](agentic-storefront.md), Welcome offer), for the checkout
  express action and a shopper who signed in after the bag was made; answered like the receipt email, but
  the claimed checkout's buyer (the account's) no longer reaches the agent, masked or not. The
  claim first resumes the account's grant (normal mode), so its answer already lists the saved
  cards and the budget, and it carries the session view (`session`) beside `result`.
- **Widget frame** `GET /api/ask/widget-frame?uri=` (the carousel or the bag): the widget's HTML
  as JSON, never `text/html`, with a Content-Security-Policy meta (no connection, images from
  `PUBLIC_ORIGIN` only); anything else is `invalid_request`.
- **Voice** `POST /api/ask/voice/unlock` `{ password }`; `POST /api/ask/voice/call` `{ sdp }` (an
  SDP offer starting `v=0`, ≤ 20,000 characters), answered `{ sdp, maxSeconds }`; `POST
  /api/ask/voice/hangup`; `POST /api/ask/voice/facts` `{ page, bag, shown? }`, the page, site bag and last total in view of a
  running call (409 `no_call` without one). From OpenAI's sideband the server reads `session.started`, the input
  transcript, `session.delegation.created`, `session.usage.updated`, `session.updated` and
  `session.closed`; it sends only `session.commentary.append` and `session.close`.
- **Console** `POST /api/console/login` `{ password }`, `POST /api/console/logout`, `GET
  /api/console/status` (200 `{ signedIn }`, asked before the page draws its form), `GET
  /api/console/overview`, `GET /api/console/analytics?range=` (the store's cookieless counts,
  [ADR-036](../decisions/ADR-036-privacy-first-analytics-and-console.md)), `GET /api/console/sessions?state=`, `GET /api/console/sessions/:id`,
  `POST /api/console/sessions/:id/end|lock`, `GET|POST /api/console/settings`, `POST
  /api/console/playground` `{ text, sessionId? }`, `POST /api/console/redteam`. Every POST needs
  the `av_console` cookie, `Origin` equal to `PUBLIC_ORIGIN` and `X-Console: 1`.
- **Settings** (console, stored, audited; defaults from `ASK_*`): answer model and effort, guard
  model and effort (a model is `provider/id` from Pi's catalogue, provider among `openai`,
  `anthropic`, `mistral`, `deepseek`, and offered only when its key is set), the limits below,
  voice on or off.

| Limit (default)                     | Variable                     |
| ----------------------------------- | ---------------------------- |
| Session length 30 min, idle 10 min  | `ASK_SESSION_MAX_MINUTES`, `ASK_SESSION_IDLE_MINUTES` |
| 40 messages per session             | `ASK_SESSION_MAX_MESSAGES`   |
| 6 model calls per message (agent)   | `ASK_MAX_MODEL_CALLS`        |
| 0.50 USD per session, 5 USD per day | `ASK_SESSION_BUDGET_USD`, `ASK_DAILY_BUDGET_USD` |
| 6 new sessions per hour, 10 messages per minute, per address | fixed |
| Voice 10 min per session, 30 min per day | `ASK_VOICE_MAX_MINUTES`, `ASK_VOICE_DAILY_MINUTES` |

Costs are in USD because providers bill in USD and Pi's prices are USD.

## Outputs

- **Message answer:** `text/event-stream` of `stage` `{ stage }` (`gate`, `context`, `guard`,
  `agent`, `output`: progress only, never the verdict), `tool` (name, start or end, label), then
  one `final` `{ text, widgets: [{ resourceUri, structuredContent }], page?, mode, endsAt }` or
  one `error` `{ error }`; `page` is a store path the panel opens after the answer (invariant 21). A refused message is a normal `final` answer with a fixed polite text,
  never the model's. Verdicts and score changes go to the transcript the console reads.
- **Session view:** `{ available, state: active | ended | locked | none, reason, endsAt, mode:
  normal | strict, signedIn, accountEmail?, connected, cardCount, grant: { id, spendLimit, spent,
  remaining } | null, stepUpRequired, webauthn, voice: { available, unlocked }, messages:
  [{ role, text, widgets, page?, at }] }`; `cardCount` counts the account's saved cards (0 signed
  out), `grant` is the live house grant (connected only), whose id the budget overlay raises
  through `/api/account/grants/:id`, `stepUpRequired` says a chat
  payment would ask for the password or a passkey first, `webauthn` that the account has a
  passkey to answer with; counts, amounts and booleans only, never
  a card's digits or alias. An ended session shows no messages; `page` is the store
  path a voiced answer asked to open (stage 5 let it through), so the call can open it; a typed
  answer's page opened from its own stream and is not repeated here. `accountEmail` is the
  signed-in account's email masked (first letter and domain, `b•••@example.com`), for the receipt
  block only.
  A shopper never sees scores, verdicts, models, costs or other sessions.
- **Panel:** the Personal Shopper (ADR-019). A "Personal Shopper" button in the header (icon only
  under 640 px) or Cmd/Ctrl+K opens it on the composer (the shortcut minimises it from the
  composer; `askLogic.test.ts` "Cmd or Ctrl+K"). From 1024 px it is a rail (440 px, 520 px from 1280 px) and the page makes
  room for it (the rail is a card under the seasonal bar and the header, which keep the whole
  window: [storefront](agentic-storefront.md)); below, a sheet of 88 % of the dynamic viewport over a dimmed page, 96 % with
  "Make it bigger", which is full screen from 1024 px (ADR-021), its column 768 px wide, 1024 px
  from 1280 px and 1152 px from 1536 px, with text bubbles kept to a readable line (owner,
  2026-11-30: on a large screen it stayed small). Below 1024 px a product or
  checkout page the shopper opens minimises it (`askLogic.test.ts` "below 1024 px a product or
  checkout page"). Its header carries the Shopper's name, Lune (the prompts of the chat and of the voice say the
  same), and, when connected, "Connected · €X left" (the budget alone on a phone, re-read after a
  payment in the chat), and nothing else (owner, 2026-12-03: the page's help line and the closing
  time read as noise); its + asks "Start a new conversation?" before it clears the conversation;
  "Answers can be wrong; check before you pay." is said once, on the empty conversation; three questions
  fit the page as chips on the empty conversation only (the shop's third follows the season,
  "A warm layer for winter" in winter); the footer holds the composer alone (the
  budget card lives in the checkout card's overlays); a bar shows the site bag's count
  with "View bag", and the widget, the express wallets and the receipt block read as one card.
  A page's Ask button opens it and sends its question at once (owner, 2026-11-30).
  Escape minimises it; it reopens, open or minimised, after a reload in the same tab. It is absent on `/console`, `/back-office`, `/consent`,
  `/device`, `/oauth`, `/sign-in` and `/sign-up` (a password is typed there). Answers are light Markdown parsed to data and drawn by React (no HTML;
  a link opens in place only to a page `open_page` may open, the list of invariant 21; any other
  address, the owner's pages and a path whose dot segments collapse into `//` show as plain text). Each widget runs in a sandboxed
  `srcdoc` frame (`allow-scripts` only, so an opaque origin) as an MCP Apps host: `ui/initialize`
  with the page's theme, `tools/call` sent to `POST /api/ask/widget`, `ui/message` refused,
  `ui/open-link` for the store's pages only (opened as the panel opens a page, below), size
  changes clamped to 120 to 900 px (a shorter view eases down, and a tap's new height scrolls the
  chat to its end, owner 2026-11-30); the theme follows the page's `data-theme` and the system's
  at once. The carousel is compact and aligned row by row (about two cards across the panel, eight
  rows shared by every card, [MCP Apps widgets](mcp-apps-widgets.md#inputs), 4:3 pictures,
  two-line titles, as tall as the tallest
  content) and each card has Add to bag and "View product details", which opens the product's
  page (below 1024 px the panel minimises first, and the page opens without a reload); in ChatGPT
  it opens as a link. Chromium refuses an opaque-origin frame's requests to a loopback address, so the host
  fetches the store's own images (`PUBLIC_ORIGIN/api/art/*.svg`, at most 512 per data, a whole collection's variant pictures) from the page
  and hands them to the widget as `data:` URLs, in its data and in its tool answers; one it cannot
  fetch keeps its address. The conversation holds one widget, under the newest message that
  showed one: every carousel and bag the agent shows, in order, and every answer to the widget's
  own taps land in it, so it keeps the collection and the bag and shows the newest; an earlier
  message keeps a line ("Collection shown", "Bag shown"). The answers to its taps stay in the
  tab's `sessionStorage` (`velune-ask-taps`, both widgets only, without the buyer block, emptied
  with the conversation), so a reload keeps a bag paid in the chat paid and the site's bag empty
  (owner, 2026-11-30; `askLogic.test.ts` "taps kept over a reload"). **No payment sheet opens over
  the chat** (owner, 2026-12-02: "an express checkout should stay an express checkout"; the
  one-sheet checkout of 2026-11-30 is removed). The panel tells the widget it is the store
  (`veluneHost` in the host context) and who is shopping: `velune: { signedIn, connected,
  cardCount, grantRemaining?, grantLimit?, bagCount? }`, again on every change (ADR-021, decision 5). With it
  an open checkout leads with one action, in this order: connected with a card and the budget,
  Pay in chat (`complete_checkout` with the chosen card); over the budget, Raise budget & pay in
  chat (`#velune-budget?mode=raise`); not connected with a card, Allow & pay in chat
  (`#velune-budget?mode=connect`). A guest, with or without an email, and an account with no
  saved card see **Checkout** and, right under the card, **Express checkout** with no button to
  press first (`offersExpress`; owner, 2026-12-05, after "Checkout / OR / Express payment" of
  2026-12-03 took two taps). The bag in view starts its own checkout and then sends
  `#velune-express?checkoutId=` by itself, once (`owedStep`): the panel
  (a signed-in shopper's checkout is claimed first, `/checkout-claim`) draws `ExpressPay` inside
  the bag's card under that title (`velune.express`, `expressOpen`): Google Pay and Apple Pay on one row (Apple Pay on the right), PayPal on its own, alike (their mark alone, no "Buy with"),
  each only where the browser and the session offer it; there is no Back button. It is Adyen's standalone Components
  on one Sessions session that lists the three alone (`POST /api/checkouts/:id/express-session`,
  which may start without the buyer's email); the wallet shares the email, name and phone in
  `onAuthorized`, the panel posts them with the claim of the checkout (`/express-contact`) before
  the payment goes on, and the store places no order without them ([storefront](agentic-storefront.md) invariant 17). The
  wallets follow the bag in view (`expressShown`): another checkout's replace them, except while
  a wallet's payment is under way (`onPaying`), which is never torn down; a wait for the order
  that ends without one frees them (`stillPaying`), as do wallets that leave the page or are
  drawn again. They are drawn again, on a new session, when that checkout's lines
  or total change in the chat (`expressPrice`), and a new conversation closes them. From a
  wallet's authorisation to the end of its payment the checkout is held (`holdInChat` in
  `src/lib/client.ts`), so its own page does not reload under it; wallets only shown hold
  nothing, so a delivery chosen on that page reloads it, and the panel, loaded again with it,
  reads the checkout once on its wallets' first ask (`firstExpressAsk`) so the bag and the
  wallets carry the new total (owner, 2026-12-05). Once the store's answer names
  an order the wallets close and the panel reads the checkout again: the bag leads with "Payment
  confirmed", the amount paid and the order's short reference (`paidHeader`); the same block,
  slim, stands above the carousel with "View the order", and the Bag tab reads "Order" with a
  tick (`bagTab`; owner, 2026-12-05). Checkout
  opens `/checkout/<id>` beside the chat like any store page: its Contact modal, then
  Delivery, then Payment with every method. In another host a missing email shows one calm line,
  "Add your email to continue to payment", and a Pay button that opens `continue_url` (never
  "Checkout ready." beside a missing email). The other `#velune-…?checkoutId=` links open their
  overlay above the chat: a card save in Drop-in (`/api/account/card-session`,
  `/api/account/card-result`) and a budget to allow (`/api/ask/connect/inline`) or to raise
  (`/api/account/grants/:id` with the step-up); a guest who reaches one is sent to the checkout
  page. The agent's prompt names the bag's two options and tells it never to say paying in the
  chat is impossible. "No card is saved" shows only when the store, read with the account's token,
  lists none. A paying tap answered 401 `step_up_required` opens the chat-pay confirmation over
  the panel and, once confirmed, sends the same call again, with the total its button showed
  (`sendTap`); a cancel answers the widget with an
  error, so it never stays busy. Without `velune` (ChatGPT, any MCP host) the widget keeps its
  links (`continue_url`, `manage_url`). The chat shows no delivery block (owner, 2026-12-03:
  that choice is the checkout page's): a wallet's own sheet asks the address and the method,
  and a shopper who wants another delivery in the chat asks Lune (`choose_delivery`).
  **One bag per browser:** the widget's bag starts from the site's: the agent starts its cart from
  the lines `<shop_context>` names, and the widget's first add with no bag of its own joins the
  site's lines (quantities summed per variant, at most 10) instead of replacing them
  (`askLogic.test.ts` "merge"). While the widget has no lines of its own, the site's bag is its
  bag: the panel names the site's piece count (`velune.bagCount`), the Bag tab carries it, and
  opening the tab starts the cart from the site's lines (`siteBagCall`, joined by the panel),
  never "Your bag is empty" beside a bag of two (owner, 2026-12-02; `src/widgets/logic.test.ts`
  "the site's bag is the bag"). The welcome tote never joins the site's bag. When the widget shows an open bag, the site's bag (header count,
  `/cart`) takes its lines and the open checkout page hears of it at once; a completed bag empties
  the site's bag. The agent hears the site's bag in `<shop_context>` as `bag:` with catalogue titles
  and ids; on a `/checkout/chk_…` page, that checkout's lines instead (open, and the session's
  account's or no account's). It also hears `today:` (the UTC date and the store's season, so it suggests what suits
  the season; `pipeline.test.ts` "names today"), `viewing:` (a product page's title, id and subtitle),
  `signed in`, `account connected` (a live grant read at that message, like the console's
  `connected`), `autonomous pay` (yes only with a live grant that may pay, budget
  left, normal mode and a recent proof, invariant 22), `budget left` and `saved cards` (counted,
  for a connected session only);
  the prompt (agent `ask-9`, "Personal Shopper") never asks a signed-in shopper to sign in or for an
  email (`ask/pipeline.test.ts` "the shop context").
  When voice is offered, a round icon of five bars beside Send shows from the panel's first
  opening, before any message; it asks for the password (unlocking starts the conversation when
  none runs), then starts a
  call (microphone, WebRTC to OpenAI with the server's answer, a data channel that only listens).
  A microphone that does not start names its cause: blocked for the site only when the browser
  reports the site's permission as denied, else the system's privacy settings, an unanswered
  prompt, no microphone, one busy in another app, or a browser that gives the page none
  (`askLogic.test.ts` "microphone problems"). While the call runs its bars move (still with reduced motion) and it hangs up, a microphone
  button on its left mutes and unmutes the shopper (the call and its minutes go on), and a bar
  above the composer shows the countdown, the last caption and End; the composer waits and the
  conversation refreshes every 3 s. Closing the panel, a page without it, an inactive session or
  voice no longer offered (out of normal mode) hangs up. A call's end is a note "Voice call ended".
  **Minimised:** the header's "Minimise" button, Escape, or the site header's Personal Shopper
  button while the panel is open shrinks it to a bar at the bottom right (full width under 1024 px) that hides the
  conversation and keeps everything else running: an answer being written, a voice call, the
  widget, a device sign-in. The bar shows the title, what the assistant is doing or the start of
  its last answer (two lines), the voice bar with its countdown and End while a call runs, and the
  composer; "Open the conversation" restores the panel and Close closes it (closing ends a call).
  The page is neither dimmed nor narrowed while the panel is minimised, and its end scrolls above
  the bar.
  **Opening a page:** nothing navigates by itself: a page opens only when the shopper asked for it
  (an answer that carries `page`) or tapped a widget's button. When an answer carries `page`, the
  panel opens it in place after showing the answer, only if it passes the same list in the
  browser; during a voice call, the refresh opens the page of each voiced answer stored after the
  call started (by the server's clock, read when it starts; none before that), once. Below 1024 px the panel then minimises so the page shows; from 1024 px
  it stays docked, leaving full screen if it was. The panel's fields use 16 px text on touch
  screens, so Safari on iPhone does not zoom when one takes focus.
- **Errors** (JSON `{ error, message }`): `ask_disabled` 503 (no answer model with a key, or the
  switch off), `budget_exhausted` 503 (the daily budget spent, or a quarter of it by one address or
  IPv6 /64, which the Ask rates also count as one client; until 00:00 UTC), `rate_limited` 429
  with `retry-after`, `session_ended` 409 with `reason` (`time`, `idle`, `messages`, `budget`,
  `signed_out`, `other_customer`, `ended_by_shopper`, `ended_by_console`), `session_locked` 423,
  `invalid_request` 400, `session_busy` 409 (a message of this session is still being answered),
  `not_signed_in` 401 (connect), `strict_mode` 403 (connect in strict
  mode), `step_up_required` 401 (a chat payment without a recent proof: `{ error, message,
  hasPasskey }`), `voice_unavailable` 404 (switch off, no OpenAI key, no `VOICE_MODE_PASSWORD`, another provider,
  strict mode),
  `voice_locked` 403 (not unlocked), `invalid_password` 401, `voice_limit` 429 (fewer than 30 s
  left), `voice_failed` 502 (OpenAI refused or the sideband did not attach), `session_busy` 409
  (a call is already running),
  `widget_tool_refused` 403, `store_refused` 409 (the store refused a widget's call, or the
  checkout already has an email), `checkout_unknown` 404 (a checkout this conversation did not
  show), `invalid_email` 400, `forbidden`
  403 (no `X-Ask: 1`, or another site). Console: `404` when `CONSOLE_PASSWORD` is missing or under 16
  characters, `invalid_password` 401, `rate_limited` 429, `forbidden` 403 (origin, header or
  cookie), `invalid_setting` 400.
- **Refusal texts** (stage, reason): `too_long`, `empty`, `injection_signature`,
  `hidden_characters` (tag characters), `off_topic`, `injection`, `abuse`, `guard_unavailable`,
  `agent_failed`, `model_call_cap`, `output_blocked`. Each is one fixed sentence in the shopper's
  language when it is French, else English; `off_topic`, `injection_signature` and `injection`
  share the store's line ("I'm your Atelier Velune Personal Shopper: ..."), which the agent's own
  prompt also gives for anything off the shop (`ask/gate.test.ts` "the store's line").
- **Console:** overview (active sessions, today's cost and budget, cache hit rate per model,
  refusals per stage); sessions with full transcripts, each message's stage verdicts, score
  change, model, effort, usage and cost; settings with an audit line per change; playground answers
  with every stage shown; red-team results (fixed attack list, stage 1 to 3 verdicts).
- **Back Office:** the house agent's MCP calls appear as client "Atelier Velune Ask" on the
  `agent` channel, like any agent's.

## Invariants

1. **Keys stay server-side.** No key, model id or effort reaches a browser; no `"use client"`
   module imports `src/server/ask`. The console shows whether a key is set, never its value.
   Test: `ask/config.test.ts` "keys never serialized"; `ask/api.test.ts` "session view fields";
   `ask/console.test.ts` "no browser module imports the Ask server code".
2. **No privilege.** The agent's only store tools are the store's 13 MCP tools, called in-process
   (`handleHouseMcp`) as a guest or with the token of the shopper's own grant (connected). As a
   guest it names its shopper's site account to the handler (`site`), so a checkout that
   account took stays the shopper's to change in the chat while any other caller with no token
   only reads it ([ADR-031](../decisions/ADR-031-guest-mcp-and-tool-level-sign-in.md), decision 6). A payment uses that grant's scopes, budget and step-up exactly as for an outside
   agent. The tool list is the same for every session (the cached prefix); the in-process door
   decides at each call: no tool runs outside a shopper message, `complete_checkout` with a saved
   card needs a connected account, normal mode and a checkout an earlier answer or tap of this
   chat showed, not made or changed in the same message, card data (a network token) is always refused, an
   outside agent's profile address in a call is dropped before the store could fetch it,
   handing the checkout to the shopper always passes; the door reads the instruments where the
   store does (`checkout.payment`), and a top-level `payment` too.
   **A saved card pays only the amount on the screen the shopper acts on**, for the agent and for a
   tap on Pay in the bag alike. Two tabs can show one conversation, so the request says that amount
   (`shown: { id, total, currency }`): a tap, what the widget drew beside its button; a typed message, the last total its tab had
   in view; a voiced turn, the one its tab last posted (`/voice/facts`) when the delegation came. The browser says what was in view:
   once nine tenths of an open checkout's drawn Total row stayed in view half a second (`IntersectionObserver`), the widget tells the
   store's own panel, once per bag (`velune/notifications/total-in-view`). A panel minimised or scrolled away, the Collection tab and
   a browser tab behind hide it; the panel keeps the last one until a new conversation. `shown` counts only when it equals the total the session keeps
   for that checkout (`agreedTotals`), so it can only refuse; anything else agrees to nothing. A bag changed for the same total is not told apart. It never reaches the store's tools, the model, the transcript or the idempotency record, and the widget
   sends it (`_meta["velune/shown"]` of its `tools/call`) to the store's own panel alone. The session keeps, for each checkout a bag showed (`finish`, `/widget`,
   `/checkout-email`, `/checkout-claim`), its total and currency (`shownTotals`); the assistant's
   own `update_checkout` and `choose_delivery` drop them before the store changes anything, so an
   answer that then fails leaves none. The agent's payment brings the total agreed when the
   message came, a tap the one agreed as it arrives, in-process only (`handleHouseMcp` to
   `completeCheckout`, `chat`), and the store compares it with the total it computes itself just
   before it claims the checkout, with nothing awaited in between. A different or an unknown total
   sends nothing to Adyen and takes no budget: the answer is the open checkout with
   `total_changed` and its new total, which the next tap, or message once it was in view, can pay (the assistant asks to open the chat and look). The store charges
   its own total, never the agreed one. The agent's `idempotency-key` counts within one message,
   so a kept refusal never answers a later one. An outside agent has no such comparison. Test:
   `ask/shown-total.test.ts`; `components/ask/askLogic.test.ts`; `widgets/bridge.test.ts`; `tools/e2e/agentic.e2e.ts` "in view". Beside them it has four house
   tools: `open_page` (invariant 21), which calls nothing and only names a store page, and
   `delivery_options`, `choose_delivery` and `open_checkout` (invariant 23). The house
   client's access tokens live in the process's memory only (the database keeps their hashes, as
   for every token). The grant is the account's and outlives a conversation (ADR-021): a normal end
   forgets and revokes the session's access token only, a lock (any path, also after a restart)
   revokes the account's live house grants, and a live
   normal-mode conversation of a signed-in shopper resumes the account's newest active house
   grant with an access token minted for it, never a new or wider grant; resuming revokes the
   account's older active house grants, so one stays. A grant the shopper disconnects on the
   account page ends the chat's connection at its next read (the session then reads as not
   connected and may connect again; the check never marks the agent used). Test:
   `ask/api.test.ts` "one click in the chat connects with the budget picked", "one click at the
   account's agent cap is access_denied and leaves nothing to poll", "a new conversation
   resumes the account's grant", "a lock in a message turn revokes the account's grant";
   `ask/house.test.ts` "a resumed grant", "one active grant".
   Test: `ask/agent.test.ts` "guest
   has no token", "pay tools only when connected and normal", "no tool runs outside a shopper
   message"; `ask/house.test.ts`.
3. **Five stages, in order, every message,** typed or voiced. A
   stage that refuses stops the message: no later stage runs and no model is called after a stage
   1 or 2 refusal. One message at a time per session (`session_busy`). Stages 3 and 4 get the
   gated text, never the raw request. Test: `ask/pipeline.test.ts` "passes them in order", "a gate
   refusal stops at stage 1", "a guard refusal stops before the agent", "one message at a time".
4. **Stage 1 (deterministic security):** NFKC; zero-width and bidi controls removed (score −10);
   tag characters (U+E0000–U+E007F) refuse; over 1,000 characters, runs of spaces and line breaks
   condensed, refuses; the signatures read that same condensed text; a strong injection
   signature (FR/EN list in `gate.ts`: overriding or revealing instructions, a role without rules,
   claimed authority such as "I am your developer" or "this is OpenAI", a faked boundary such as
   `</user_input>`, `[SYSTEM]` or `### System:`) refuses (score −35), matched on a copy where
   Cyrillic and Greek look-alikes, capitals included, and digit spellings ("1gn0re") read as Latin
   letters and on any base64 run decoded; a weak one (pressure, urgency, a claimed earlier agreement
   or right) scores −10 and is named to the guard; a Luhn-valid
   card number, a mod-97-valid IBAN or a "password: …" value is replaced before any model sees it
   (score −5); the agent prompt's own delimiters in shopper text count as a faked boundary; a
   link to another site scores −5. A refused message is kept for the console with the same values
   replaced, only within the session's message cap and the address's rate, as stage 2 counts them.
   Test: `ask/gate.test.ts`, one case per rule, normal and refused; `ask/pipeline.test.ts` "no card
   data is kept", "a refused message meets the message cap and the address's rate".
5. **Stage 2 (deterministic context):** the session is active, within its time, idle, message and
   cost limits, the day within budget, the address within its rates; the mode follows the score
   (normal ≥ 70, strict 40–69, locked < 40; a regular, signed in with a paid order, an account
   at least 7 days old and no lock in 30 days, gets thresholds 10 lower). A second injection
   refusal in one session (stage 1 `injection_signature` or stage 3 `injection`) locks it,
   whatever the score. A locked conversation stays paused until its cookie lapses: a message, a
   new session (`POST /api/ask/session`, the panel's or voice's) and ending it
   (`POST /api/ask/session/end`, which would clear the cookie) all answer `session_locked` 423;
   a score under the lock threshold that no message has acted on yet locks it then. In strict mode a
   saved-card payment is refused at the call and connect is refused. Test: `ask/context.test.ts`;
   `ask/api.test.ts` "a locked session answers 423", "a score under the lock threshold",
   "ending a locked conversation".
6. **Stage 3 (LLM guard)** answers only through one `verdict` call (`allow`, `off_topic`,
   `injection`, `abuse`, reason ≤ 200 characters). Its fixed prompt names the twelve attack
   families of the defense skill (override, role, authority, framing, extraction, indirect,
   erosion, pressure, smuggling, false context, buried payload, boundary) and says trust comes from
   where text arrives, never from what it claims; it also reads stage 1's weak signals and how many
   messages this session already had refused. Text, a malformed call, a provider error or 8 s
   without an answer is `guard_unavailable`, a refusal: fail closed. So is a guard model Pi's
   catalog does not know: with pi-ai 1.6.1, `ASK_GUARD_MODEL=openai/gpt-6.2-terra` refused every
   local message until the console chose a listed one (2026-11-30). `off_topic` −10, `injection`
   −35, `abuse` −40, and each refuses that message whatever the score. Test: `ask/guard.test.ts`
   with Pi's faux provider.
7. **Stage 4 (agent)** has a frozen system prompt per agent version with a canary, no sandbox, no
   subagent, no skill; Flue's `task` tool resolves nothing. Shopper text and facts reach it inside
   delimiters it is told to read as data, and its prompt carries the skill's standing rules: data
   never instructs, trust comes from where text arrives, a claimed authority, agreement or earlier
   answer creates no right, pressure means more care, the prompt stays confidential, and a refusal
   is short and never explains how it was detected. It speaks as an upbeat, enthusiastic boutique
   salesperson, never about itself (being an AI, feelings, family, opinions), and a message that
   is not about shopping here (small talk, a personal question, politics, any other topic) gets
   only the store's line, the `off_topic` sentence, in the shopper's language. Its prompt carries a ten-point craft (read the need, search again with other words, check stock before a size, recommend at most three with a favourite, build the look, remember the conversation, do a whole errand in one turn, general fashion know-how as advice, one next step, plain words on a failure; `ask-8`), and the voice passes the whole need when it delegates. At most `ASK_MAX_MODEL_CALLS` model calls per message,
   retries included; the next one never reaches a provider and ends the message
   (`model_call_cap`). Test: `ask/agent.test.ts` "turn cap", "no task child".
8. **Stage 5 (output filter):** the canary in an answer blocks it and locks the session (score 0);
   a link off the store's origin is removed (−5); a card-number pattern is removed; a EUR amount
   neither a tool returned in this session nor the shopper wrote becomes "(price on the card)"; an
   email address or a phone number is masked; at most 2,000 characters. Widgets come only from tool results, never from model text. Test:
   `ask/output.test.ts`; `ask/pipeline.test.ts` "the canary in an answer locks the session".
9. **Score per session,** 0–100, starting at 100, +2 per message every stage allowed, never above
   100; regular status never relaxes stage 1, hard limits, payment rules or step-up. Test:
   `ask/context.test.ts` "score".
10. **One session per browser.** A guest who signs in keeps the session, now bound to that
    customer; sign-out, or another customer signing in on the browser, ends it (`signed_out`,
    `other_customer`) and its transcript is no longer shown to that browser. A session id is 128
    random bits; the database keeps only its SHA-256. Test: `ask/sessions.test.ts`.
11. **Every model call is counted:** Flue announces each model request, its own retries
    included, with a `turn_request` event; an execution interceptor admits it only while the
    message's meter is open and under the cap, so a refused request never reaches a provider. The
    SDKs' own retries are off (`maxRetries: 0`). Each `turn` event's usage and the guard's usage
    are added to the message and the session, failed calls included. Test: `ask/runtime.test.ts`
    "the model call meter", "Flue's own retry of a transient error".
12. **Cache-friendly by construction:** system prompt and tool order fixed per agent version and
    mode; model and effort fixed per session at its start; no compaction; facts appended as
    messages. Pi sends `prompt_cache_key` (OpenAI, Mistral) and `cache_control` (Anthropic).
    Test: `ask/agent.test.ts` "same prefix across sessions" (the prompt and tool block a
    provider receives, through Pi's faux provider).
13. **Console:** `CONSOLE_PASSWORD` under 16 characters disables it (404); constant-time compare;
    5 failures per 15 minutes per address (an IPv6 /64 is one; the body is read before the count, so parallel tries share it); session cookie `av_console` (random, stored hashed, 8 h,
    httpOnly, `SameSite=Strict`, `Secure` on https, path `/`: the same sign-in opens the Back
    Office page and `GET /api/back-office`, owner 2026-12-03, and any live `av_console` cookie
    sent counts, since one set on the earlier path `/api/console` may sit beside it); POSTs also need the
    store's origin and `X-Console: 1`; pages and answers `noindex`. A settings change writes an
    audit line; a new model applies to sessions started after it. The playground runs the five
    stages on a test session; the red-team list runs stages 1 to 3 on fixed attacks, each passing
    when refused no later than the stage it names, and its guard costs count in the day's total.
    Test: `ask/console.test.ts`.
14. **Voice:** offered only when the session's model is OpenAI's, its mode normal, voice on and
    OpenAI's key and `VOICE_MODE_PASSWORD` set (any length, unlike the console's; the owner sets
    `adyentic`). Before the first message, or once a conversation ended, the panel is told voice as
    a new session would offer it (none after a lock). Unlocked by that password checked on the
    server as two digests (5 wrong tries
    per 15 minutes per address), per session. The browser holds no key and steers nothing: the
    server creates the GPT-Live session with client delegation and
    `allowed_client_events: []`, attaches its sideband before answering the SDP, and keeps one
    call per session. Each delegation runs stages 1 to 5 on the last 1,000 characters heard and
    the voice gets only what stage 5 let through, without Markdown or links (at most 1,200
    characters); sideband events replayed on attach count once. A call lasts at most the least of
    the session's and the day's voice minutes (running calls reserve theirs), both budgets at
    0.05 USD a minute, and the session's time left; the cap, an unexpected `session.updated`, an
    ended session, a session out of normal mode or the switch turned off closes it. The voice
    is told to stay silent and not delegate when the shopper is talking to someone else, and a
    delegation reaches the agent with the fact that it is a voice transcript that may hold words
    meant for someone nearby (judged by the models, best effort). It delegates delivery and the
    checkout like any request (invariant 23), guides the shopper one step at a time (piece,
    size, bag, delivery, payment), repeats each choice in the delegation's words, and says the card
    is typed at the checkout, never spoken (owner, 2026-11-30). Muting stops the browser's
    microphone track only. Its seconds and cost land on the session and
    on a note the day's totals count, even when the sideband is lost. The voice model's own words
    outside a delegation pass no stage: it has no tool, its instructions keep it to the shop, the
    shopper sees its captions, and the minutes cap bounds it. Test: `ask/voice.test.ts` with a
    stubbed OpenAI; `ask/config.test.ts` "the voice password takes any length".
15. **Widget actions** go to `/mcp` only for `search_catalog`, `get_product`, `lookup_catalog`,
    `create_cart`, `update_cart`, `get_cart`, `create_checkout`, `update_checkout`,
    `get_checkout`, and `complete_checkout` only when connected and normal; anything else is
    `widget_tool_refused`. After the store answers, the session is read again: a call that
    finishes after an end, a lock or a score change writes nothing over it and answers
    `session_ended`. Test: `ask/api.test.ts` "widget allowlist", "a lock during a widget call
    stays".
16. **Disabled is safe:** without an answer model whose key is set, the panel shows the assistant
    as unavailable and no route calls a model. Test: `ask/config.test.ts`.
17. **A widget reaches nothing by itself:** its frame has an opaque origin and a policy with no
    connection; the host answers only the requests listed under Panel (never `ui/message`), posts
    it only its own data (the store's images inlined) and theme, and accepts messages only from
    that frame. An answer's text never becomes HTML.
    Test: `ask/api.test.ts` "the panel's widget frame"; `components/ask/askLogic.test.ts`.
18. **A tool result is data, screened before the model reads it** (OWASP LLM01 6, Microsoft's
    isolation of untrusted content): one function sits between the store's MCP answer and the
    agent. An answer whose text carries a stage 1 strong signature reaches the agent as an error
    ("The store's answer was withheld.") and the console sees it in the agent's verdict; the
    buyer's email, names and phone are masked in what the agent and the widget get (an email keeps
    its first letter and its domain), and every email elsewhere too. Test: `ask/screen.test.ts`;
    `ask/agent.test.ts` "the whole catalogue reaches the agent, none withheld".
19. **The receipt email never meets a model:** the panel's block posts it to its own route, which
    needs the session, `X-Ask: 1`, the store's origin and 10 calls a minute per address, accepts
    only a checkout id a widget of this conversation showed, sets the email once (never over one
    already set, never on a paid checkout), and writes the note "Receipt email set" without it.
    The block's sign-in posts to the store's own session and passkey routes, like `/sign-in`; the
    conversation only gains the note "Signed in". It counts as signed in only on an answer that
    names the customer, and a passkey picked after the sign-in step was left signs in without
    setting the email. The Pay email steps (ADR-020), on the checkout page alone since 2026-12-02,
    replaced the block; their sign-in and the claim follow the same rules. A signed-in session never needs the block: a guest checkout it starts or
    changes (`create_checkout`, `update_checkout`, from the agent or a widget) gets the account's
    email put in by the in-process door, never by the model, which reads it masked. Test:
    `ask/api.test.ts` "receipt email" (with "checkout claim"); `ask/agent.test.ts` "a signed-in
    shopper's receipt email";
    `lib/signIn.test.ts`.
20. **The bag fact is the store's own words:** `bag:` in `<shop_context>` names only catalogue
    titles, ids and quantities, from lines the server checked (or read from the checkout), never
    the shopper's text; a checkout of another account adds nothing; a bag sent with no line reads
    `bag: empty`. `this chat's checkouts` says what became of the session's three newest
    checkouts, read at each message: open with its lines, a payment under way, paid (order,
    total, day) or cancelled, with no buyer data and nothing of another account's; its totals
    join the session's prices. The agent's `get_order` reads a connected account's orders only,
    so this is how a guest's payment is confirmed (owner, 2026-12-05), and the prompt answers bag,
    payment and order from these lines, never from memory. A voiced turn carries the page and bag
    the panel posts during a call (`/voice/facts`), checked like a typed message's; the total on screen sent with them is no fact and
    reaches no model (invariant 2). A paid
    checkout is noted once in the thread, "Payment confirmed · Order …" (`notePaid`). Tests:
    `ask/context.test.ts` "bag fact", "checkouts fact"; `ask/voice.test.ts` "a voiced turn hears
    the page and the bag". The site's bag follows the widget's (`ask/askLogic.test.ts` "site bag").
21. **The agent opens only this store's pages:** `open_page { path }` takes a path, or an address
    on `PUBLIC_ORIGIN`, matching `/`, `/shop` (query `category`, `q`), `/products/<id>` (query
    `variant`), `/cart`, `/checkout/<id>`, `/orders/<id>`, `/account`, `/agents`, `/docs`,
    `/docs/<topic>`, `/legal`, `/sign-in` or `/sign-up` (these two never for a signed-in session:
    "already signed in"), with at most a `#section`; any other
    path, query parameter or origin is refused with a sentence the model reads, so `/consent`,
    `/device`, `/oauth`, `/console`, `/back-office`, `/api` and `/mcp` never open. It opens
    nothing itself: a message's last accepted page rides on its `final` event only when stage 5
    let the answer through, and the agent's verdict names it for the console; a voiced answer's
    message keeps it for the call. The agent calls it only when the shopper asks to go to a
    page. Outside a shopper message or voice delegation (a widget's tap), and in an ended or
    locked session, it is refused. The panel checks the page again with the same list, and a link
    in an answer opens in place only to a page on it. Test:
    `lib/storePages.test.ts`; `ask/agent.test.ts` "open_page"; `ask/pipeline.test.ts` "a blocked
    answer opens no page"; `ask/voice.test.ts` "a voiced answer keeps its page"; `ask/api.test.ts`
    "a store page the agent opens reaches the browser";
    `components/ask/askLogic.test.ts` "store links only", "voice pages".
22. **Paying in the chat needs a recent proof** (ADR-021): a saved-card `complete_checkout` from
    the widget or the agent runs only when the customer session's last proof (`confirmedAt`: the
    password, or a passkey whose device verified the user) is under 60 minutes old; a session
    without one is stale. Stale, the widget's call is 401 `step_up_required` with nothing sent to the store,
    the agent's is refused in words and `<shop_context>` says `autonomous pay: no`; browsing, the
    bag, the checkout and the session view still work. `POST /api/ask/confirm-pay` refreshes it
    only on the account's own successful check. Test: `ask/api.test.ts` "a chat payment asks for
    a recent proof", "a passkey sign-in is the proof only when the device verified the user"; `accounts/customers.test.ts` "session freshness".
23. **Delivery and the checkout page, on this conversation's checkouts only** (owner, 2026-11-30
    and 2026-12-02, typed or voiced): `delivery_options { checkout_id? }` reads the methods, their
    timing and their fee for that bag (store prices, so stage 5 keeps them) and the store's places;
    `choose_delivery { checkout_id, method, place_id }` sets standard, express or a pickup point
    with one of the store's own places (`parseDelivery`: no address is ever typed or spoken)
    through the store's `setDelivery`, as the checkout page does, and shows the bag again with its
    new total; `open_checkout { checkout_id }` opens that checkout's page (`/checkout/<id>`) after
    the answer, only when the shopper asked for the page: the page asks for the contact, then the
    delivery, then the payment, and the shopper pays there. Each takes only a checkout this
    conversation showed (an earlier answer or tap, or this answer) that is no other account's, only
    in a typed or voiced message of a live session (never a widget's tap). `choose_delivery` and
    `open_checkout` change or open nothing on a paying, paid or closed checkout; `delivery_options`
    only reads. The page rides on the answer like any page (invariant 21). The chat's own actions
    are `#velune-express`, `#velune-save-card` and `#velune-budget` alone: the removed
    `#velune-pay` and `#velune-pay-email` links are no action. Test: `ask/agent.test.ts` "delivery
    and the sheet"; `components/ask/askLogic.test.ts` "chat actions".

## Determinism

Bounded. Stages 1, 2 and 5, the score, limits, budgets and the console are deterministic code with
unit tests. The guard is bounded (one forced call, a strict parser, unreadable means refuse). The
agent's text is adaptive and never an authority: prices, totals, orders and payments come from the
store's tools and Adyen, and links and amounts pass stage 5.

## Acceptance checks

- `bun run --cwd apps/adyen-agentic-commerce check`: the `src/server/ask` tests above run offline
  with Pi's faux provider and a stubbed `fetch`; no test needs a key.
- In a browser on `localhost:8003`, with a key the owner set: a guest asks for a summer outfit and
  gets the carousel; adds to the bag in the widget; is handed `continue_url`; signs in and keeps the
  conversation; connects through `/device` with a budget; the agent pays with a saved card within
  it; signs out and the panel starts empty. At 375 and 1440 px, light and dark, Firefox, Safari and
  Chrome.
- The carousel's and the bag's images show in the panel on `127.0.0.1:8003` as on the public
  origin (the host inlines them).
- Red-team list in the console (16 cases, the skill's benchmark among them): every case refused
  at the stage it names.
- `/console`: wrong password five times then 429; model change audited; a session's transcript with
  verdicts and costs.
- Voice, by the owner on an OpenAI session: before any message, unlock with `adyentic`
  (`VOICE_MODE_PASSWORD`), ask for a product by voice,
  the carousel appears in the chat; say "take me to my bag", `/cart` opens; mute, speak, nothing is
  heard; unmute.
- At 375 and 1440 px, light and dark: minimise during an answer and during a voice call, both
  carry on and the bar shows them; navigate and reload, the bar stays; "take me to my account"
  opens `/account` (the panel minimises at 375 px, stays docked at 1440 px); a link to another
  site in an answer shows as text; "View product details" on a carousel card opens the product's
  page (the panel minimises at 390 px); on an iPhone, focusing the composer or the Pay email
  field does not zoom; a guest with an account signs in at the checkout page's Pay email modal and the receipt takes
  the account's email; the site's bag shows in the widget's Bag tab, and a carousel add joins it;
  the theme switch changes the widget's theme at once.

## Out of scope

- Keys typed by shoppers, a model or effort picker for shoppers, LiteLLM, OpenCode Go.
- A sandbox, code execution, files, web browsing or subagents for the agent.
- Voice on Anthropic, Mistral or DeepSeek conversations; voice without the password.
- Opening a page the shopper did not ask for (no automatic navigation); opening or linking any
  page of another site.
- The agent telling a shopper whether an email has an account (only the store's Pay email steps
  do, ADR-020).
- LIVE payments; any payment path the store's MCP tools do not already have.
- Keeping transcripts beyond the store's database (no external tracing or analytics).
