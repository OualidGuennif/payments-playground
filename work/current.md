# Current work

Task state only. One entry per open task, newest first. At most 150 lines, 10 per entry. Finished
tasks are deleted: the commit message and knowledge/ keep what matters. Status: ACTIVE,
WAITING-OWNER, MEASURING, BLOCKED, BACKLOG. An entry is `## <title> — <STATUS>`, then the lines
`- Owner decision:`, `- State:`, `- Next:` (with who), `- Blocker:`, `- Evidence:`.

## Security fixes from the claude-security scan of 2026-12-06 — ACTIVE

- Owner decision: 2026-12-06 and 07, in chat: patch all 54 findings and ship the first fixes now; no Claude subagents for now, reviews through pi with DeepSeek 4.1 flash, thinking high.
- State: pushed to develop up to `4123ec4` (pi review OK, `bun run check` exit 0, receipt in `.aeion/reviews/`); release v0.34.1 cut on develop with its PR `develop → main`. The commits: F3 loopback-only pre-consent redirect (`d5cef72`), F7 timelines in full only for their maker (`2ee9da0`, `7dbcbe9`, `2444625`, `2c4f8f5`), F17 a 256 KiB body cap on the agentic store (`4948bb9`), Æion Template v4.3.0 (`4123ec4`, owner). `bun run check` exit 0 on `4948bb9`. The first pi review was NOT OK; its 3 points are fixed in `7dbcbe9`. The second hung and was stopped. Plugin run paused: F3 and F7 earned, F1, F2, F4 to F6 and F8 to F16 declined, F17 shipped by hand, F18 to F20 open, F21 to F54 not started.
- Next: owner said "Oui, merge" (2026-12-07) and "push en prod + release" (2026-12-08). `main` had drifted to 1 required approval after v0.34.0 (PR #63 merged 2026-12-06 with none); on the owner's "Fais-le" (2026-12-08) the agent set it back to 0 as knowledge/operations/github-protection.md records, read back: 5 strict checks, conversations, enforce_admins, no force-push or deletion. Agent: release v0.34.2 on develop (v0.34.1 plus the security batch), push, green CI on PR #64, merge commit, tag, publish, read prod. Meanwhile, committed on develop, not pushed (2026-12-08): `0e7b4f8` F18/F20 (OAuth requests and clients bounded), `3c22497` the agentic batch (F22, F23/F24, F25, F30, F33, F38, F52, F54), `968d9e1` the platform and digital batch (F16, F21, F26, F27, F34 with renewal and partial-order cancel, F36, F41, F47, F48, F53), then F40 (local servers on loopback). Then `539e868` (F33 follow-up), `e5bd623` (webhook correlation, F41 follow-up), `62b8888` (rate limit per IPv6 /64), `0143109` (F43 known-browser token). Every NOT OK point of pi r6, 2c1, 2c2, 2d and final-b is fixed; final-a and final-c answered OK (final-c's two low points, a device token per account switch and failure rows never pruned, fixed with F44: passkey challenges capped per requester). pi answered OK on that commit (`5d87b91`). Then `3e35fd7` F46 (a link holder starts at most three 15-minute holds on an account's checkout) and F51 (30 sign-ins of any outcome per address or /64 a quarter hour, 20 sessions per account); a pi round on both must answer OK before the receipt, `bun run check` and the push. Agent next: F49, F51, F32, F29, F2/F42, then F4 to F6 and F8 to F15.
- Blocker: none.
- Evidence: `CLAUDE-SECURITY-20261206-172101/.claude-security-run/patch-20261206-214924/progress.md`; `.aeion/tmp/check-f17.log`; `.aeion/tmp/review-f3f7.out`.

## Next.js 16.5 release, digital UI asks, chat asks, CSP (owner, 2026-12-05) — WAITING-OWNER

- Owner decision: 2026-12-05, in chat: Next.js 16.5 and Eden 1.4.10; the pass's number on the browser's clock; a Postman link in wiki tip 01; a better API-only card form; the chat's bag (Checkout and express wallets at once, "My bag", a working "more" at the rail's end, Apple Pay and Google Pay on one row); a CSP on every app from Adyen's recommended list.
- State: v0.31.1 (Next 16.5.0, `@elysia/eden` 1.4.10) went live first (PR #58, `main` `85bbb0b`). v0.32.0 followed on the owner's "Oui, release" after the screenshots (2026-12-05): PR #59 merged as `main` `366390c`, `main` CI `47560574713` green, tag `v0.32.0` and GitHub release; Render deployments `8314665524` (digital, success 19:37:22 UTC), `8314665530` (agentic, 19:39:03), `8314665513` (styling, 19:37:49) and `8314665526` (landing, FAILED 19:36:59: Render's own `bun install` on Bun 1.3.14 ignored `bun.lock` and stopped on the release-age rule; the page stays on v0.31.1's deploy, without its CSP). Read in prod, no payment: the three apps send the Content-Security-Policy on pages and APIs; digital `/sessions` draws Drop-in (12 methods, the card's three Secure Fields), `/api-only` draws the new card form, the styling workbench draws Drop-in, the agentic chat shows the carousel, "My bag (1 item)", then Checkout with Apple Pay and Google Pay on one row and PayPal under them; no policy violation in the console anywhere. The fix for the landing (`SKIP_INSTALL_DEPS` on the static service) is cut as v0.32.1 on develop. Not exercised: a wallet payment, Safari, the widget in ChatGPT.
- Next: v0.33.0 is released on the owner's "Oui, release" and "pousse tout en prod" (2026-12-06): PR #61 merged as `main` `ed7e497`, PR and `main` CI green (`47637753853`), tag `v0.33.0` and GitHub release, develop fast-forwarded. It carries the four asks of 2026-12-05 (Google Pay's saved-card button and Apple Pay on the right; the voice chat verifies the bag and the payment and a paid order shows in the chat; a delivery chosen on the checkout page counts again with the chat open; the 3DS challenge of digital "API only" as a popup) and `.bun-version`. Render: the four deploys of `ed7e497` are live (10:19 to 10:21 UTC). The landing deployed for the first time since v0.31.1: its build log reads "Using Bun version 1.4.5 via .bun-version", `bun install` from the lockfile, and the served page equals `apps/landing/index.html`. Read in prod, no payment: the three apps answer 200 with their Content-Security-Policy; digital `/api-only` draws the card form's three Secure Fields and serves the popup's styles and `--backdrop-strong`, console clean. Still wrong: the landing's response has no Content-Security-Policy header and its build still installs, so the Blueprint's newer settings (the CSP header of v0.32.0, `SKIP_INSTALL_DEPS` of v0.32.1) never reached the service. Who: owner, a Manual Sync of the Blueprint in Render's dashboard; then the agent reads the header. Not exercised anywhere: a wallet payment, Safari, the chat's paid state in a browser, voice with a microphone, the popup with a real issuer's page, a 3DS payment in production. The owner asked about the scanner alert on `.github/workflows/pr-review.yml` (off: no variable, no secret) and wants nothing deleted. `sharp` stays out of `bun.lock`. Dated: drop the `cross-spawn` release-age exclude on 6 Dec, the Next excludes on 9 Dec. FIXED and released in v0.33.1 (owner's asks of 2026-12-06 from his phone in prod): one API-only payment had made two orders (`397d67db`, `8baf2856`) because the form stays under the 3DS popup of v0.33.0 and took a second tap on Pay (reproduced locally: two clicks 150 ms apart, two orders). Now the form takes one payment at a time, `/payments/details` files its answer under the order Adyen names, a capture's webhook goes to the order that asked, the Back Office timeline follows every refresh and each action, the result card and the wiki's checkout come into view, and the full-screen challenge is a white page with the page under it hidden. Seen locally in a browser at 375 px and 1440 px: four clicks make one order, Authorised after the challenge, the result in view and focused, a cancel's API call in the timeline 361 ms after the click, the wiki's checkout at the top after Start. iOS Simulator's Safari: two taps give one onSubmit, and the full-screen challenge is white down to the keyboard. Not verified: a real iPhone, the result's scroll in Safari, a capture's webhook end to end (its test only), a payment in production. The two crossed TEST orders stay as they are. RELEASED as v0.33.1 on the owner's "Oui, release" (2026-12-06): PR #62 merged as `main` `315b6c8`, PR and `main` CI green (`47645160138`), tag `v0.33.1` and GitHub release, develop fast-forwarded; the four Render deploys of `315b6c8` are live (11:41 UTC). The PR's first CI run failed `doc-links --diff origin/main` (three linked docs untouched); `knowledge/architecture/payment-lifecycle.md` now states the new correlation order and the details rule (`2bb27f1`, `60c740e`, reviewed). Read in prod, no payment: the four hosts answer 200 and digital `/api-only` serves the `threeds-full` rules and `--color-issuer-page`. The flaky test `apps/adyen-agentic-commerce/src/lib/webmcp.test.ts` (its `/ada/i` pattern matched a random `dec_`/`rev_` id about once in 150 runs) is fixed on develop: the two ids, checked on their own, are left out of the text the pattern reads. Who: owner, a try of the five fixes on his phone. Owner, 2026-12-06 ("pousse en prod une fois done"): Apple Pay's wording at Google Pay's size in the agentic Drop-in, the order page as a till receipt, order numbers ECFR000000001 and on (a SQLite count; the link keeps the random id), released as v0.34.0 on the owner's "Oui, merge": PR #63 merged as `main` `2e77683` (PR CI green, release review OK on the PR); Render served the new stylesheet 150 s later (receipt classes and Apple Pay's padding read in prod, no payment). The owner keeps nine digits (2026-12-06, "nickel"); the cut end of his message is dropped (he no longer remembers it). Not seen: a real ECFR order on screen (no webhook reaches localhost), Apple Pay in Safari.
- Blocker: none for the fixes; the owner's Blueprint sync for the landing's CSP header.
- Evidence: work/handovers/ac0cbd5a-510c-49ed-8f30-7c28aef8e429.md; `.aeion/reviews/` receipts of `4b429af` and of develop's head; `.aeion/tmp/check-release-032.log`; `.aeion/tmp/review-032.out`; `.aeion/tmp/shots/prod-chat-bag-express-v0320.jpg`; the landing's failed deploy `dep-dca6ffs9v7es73fftfag` (Render logs); ADR-035's verified entry.

## Agentic v0.27: the ChatGPT app rebuilt around a guest — WAITING-OWNER

- Owner decision: 2026-12-03, in chat: "yes go with the plan !" (guest `/mcp`, sign-in at tool level, two payment doors; two releases, v0.27.0 = slices 1-4 and 6, v0.27.1 = 5, 7, 8).
- State: v0.27.2 LIVE (PR #49, `main` `2bb5721`, tag v0.27.2, deploy read back with no token at 19:08 UTC on 2026-12-03: `get_order` and `get_profile` list `noauth` + `oauth2`, both still answer the challenge). Before it: v0.27.0 LIVE (PR #47, `main` `3450f34`, tag v0.27.0, deploy checked read-only). Released from `develop` (`a635316` guest `/mcp`, `0c85dde` review 20's fixes and the owner's Shopper changes: a card under the header, named Lune, "Ask Lune" doors, a confirmation on +, the bag's count on the product page). It carries v0.26.3: PayPal express paid end to end in the sandbox lightbox signed in by the owner on 2026-12-03 (45.95 EUR authorised, order placed). Reviews 20 (NOT OK, fixed) and 21 (OK, two low findings left).
- Next: v0.27.1 LIVE too (PR #48, `main` `ff437c6`, tag v0.27.1: the owner's polish asks of 2026-12-03 and review 21's two low findings). Open, asked 2026-12-03: ChatGPT (a plugin chat on iOS) answered `get_profile` with "Connect this app with OAuth to use this action." and no sign-in prompt. Read in prod: the descriptor, the metadata, the plugin ZIP and `/oauth/authorize` for ChatGPT's client are right; that sentence is not the store's. The production trace (owner signed in to the Back Office): ChatGPT connected as a guest at 16:17 UTC and sent eight tool calls, all with `openai/` keys, and never sent `get_profile`; no `/oauth/authorize` since 2026-11-19; none of ChatGPT's 76 tool calls since 2026-11-18 ever got a challenge. So the call is stopped on OpenAI's side before the store. Not known: why ChatGPT starts no OAuth (its connector's auth setting, or the iOS surface). Owner, same day: "Oui, déploie": `get_order` and `get_profile` list `noauth` + `oauth2` so the call reaches the store's challenge (ADR-031 decision 3 amended), and `get_profile` publishes OpenAI's profile schema; released as v0.27.2 (reviews 27 and 28 OK). Proven the same evening in the production trace: ChatGPT sent `get_profile` as a guest (19:18 UTC), got the challenge, the owner approved on the store's page (19:23:45), a token was issued and `get_profile` answered as ChatGPT with the profile. Owner then asked for a simpler page behind ChatGPT's Connect button: the connect step (one card, no store chrome, password note under the field, new consent card) is built and checked locally (`bun run check` green, 1026 store tests); the owner saw it in the pane and shaped it (three changes asked and made), then decided two sign-in doors: OAuth through the plugin or `/mcp`, the site's own `/sign-in` when an assistant browses the site (WebMCP), where ChatGPT may draw its own credential sheet; released as v0.27.3 (review 29 OK, one low finding: the Shopper's backdrop on a sign-in page, next release); then the owner tries the browser door in ChatGPT (who: owner). Bug, owner 2026-12-03, fixed in v0.27.4: `continue_url` opened signed out from a signed-in ChatGPT shows the bag but refuses delivery with "could not find" (an account's checkout, a signed-out viewer; ADR-031 decision 6 says ask to sign in). Other audit gaps against OpenAI's page: this session's handover, item 00. Then: Lune remembers a shopper's preferences (spec first); then slices 5, 7, 8 in a later release (who: agent). State at 21:02 UTC: v0.27.5 LIVE (PR #52, `main` `45b00d4`, tag v0.27.5): the WebMCP tool `start_sign_in` (six tools, `signed_in` in `view_cart` and a started checkout, `sign_in_required` only on `start_checkout` with `account: true`, a dead checkout as a return goes to the bag; spec `knowledge/components/webmcp.md`), read back in production; the owner sent ChatGPT's own sign-in sheet over the production page. Next, owner 2026-12-03: the account keeps its bag; at sign-in, when the account's bag and the guest's both hold pieces, a modal asks to keep both or only the new bag (as v0.27.6; who: agent): built (spec `knowledge/components/account-bag.md`; `GET`/`PUT /api/account/bag`, `src/lib/bagSync.ts`, `BagSync` in the layout) and seen locally in the pane: a guest bag kept at sign-in, the modal and its two answers, Escape keeps both, a second browser opens on the account's bag, the question waits off a busy page; committed on develop (`5b87e14`, then `f1ec587` for review 35's two findings), not pushed; review 36 answered NOT OK with one finding (a paid order's emptied bag is missed when the checkout page loads already paid, so the account's bag brings the paid pieces back): fixed (the write notes the change, the sync sends it as it starts; seen in the pane on a checkout page), reviews 37 and 38 OK, develop pushed (`dfd7325`, Release v0.27.6), v0.27.6 LIVE (PR #53, `main` `93ff825`, tag v0.27.6; read back in production signed out: `GET /api/account/bag` 200 with `owner: null`; a sign-in with a bag, the modal and a paid order are for the owner to try). Then, owner 2026-12-03: one conversational checkout for the remote MCP and WebMCP (mode, contact, delivery, destination, an Adyen Hosted Checkout link, one status), `network_token` retired (ADR-032; spec `knowledge/components/conversational-checkout.md`). Built: the steps on the server, both adapters (nine tools on `/mcp`, fourteen page tools), the hosted link (Adyen refuses `channel` with `mode: hosted`: omitted), the retirement (400 `network_token_retired`, schema URL 410), specs, ADR, limits, CHANGELOG and the test matrix (`knowledge/current/digital-status.md`) written; verified locally with real Adyen TEST in both channels, two hosted payments authorised (guest page route, guest remote MCP), two defects found there and fixed test first (the page read the options as `store_unavailable`; the checkout page named the demo's home); committed on develop (`3f3764f`), full check green on it; review 39 NOT OK with one finding (an account taking a guest's checkout read the guest's name and street): fixed test first (`ownShipTo`); review 40 NOT OK with one more (an account's email put on the checkout made the guest's address its own): fixed (`shipToEmail`). Owner, 2026-12-04: no billing address block on Adyen's page (the request carries the address the order goes to), GET for both redirect methods (Adyen refuses them on a hosted session: set on the store's own form sessions), the save-card box for a signed-in account, and "deplot to prod once done". v0.28.0 LIVE (2026-12-03 23:58 UTC): reviews 41 and 42 OK, PR #54 merged (`main` `8b3ee5d`, CI green), tagged; production read back as a guest with no payment (23 tools, the handler schema 410, `checkout_mode_required`, a hosted TEST link for a pickup order with no billing address block). Left (who: owner): refresh the ChatGPT connector's tools and try the steps there; open the TEST link sent in chat. Not verified anywhere: a ChatGPT host, a real webhook on a hosted payment, a host wallet, a 3-D Secure redirect with the GET methods. Owner's WebMCP test of 2026-12-04 (two TEST payments confirmed) and his QA brief: paid lines stayed in the bag, a start resumed an old checkout, the bag question had no tool, an account typed its address, the welcome offer could not be asked for. Decision: ADR-033. Built on develop (who: agent): the bag's settlement (browser, account copy and an agent's UCP cart), start against resume, `resolve_cart`, `list_saved_addresses`, `apply_welcome_offer` (17 page tools, 25 on `/mcp`); 1212 store tests green (review 43 NOT OK with two findings, both fixed test first); three hosted TEST payments checked locally (guest page tools, account page tools, guest remote MCP) and the two-bag question answered by tool; matrix A to N in `knowledge/current/digital-status.md`. Full check green, review 44 OK, develop pushed (`eb66358`, 2026-12-04); the verdict is in `.aeion/reviews/` (its commit comment was not posted: the session's permission refused it). Owner, 2026-12-04: "pousse en prod": v0.29.0 LIVE (PR #55, `main` `691770b`, CI green, tag v0.29.0, GitHub release); production read back as a guest with no payment (25 tools with `list_saved_addresses` and `apply_welcome_offer`, `checkout_mode_required` with its `actions`). Left (who: owner): refresh the ChatGPT connector's tools. Next, owner 2026-12-04: the site's Docs rewritten around five flows (the store, Ask Lune, WebMCP with a Dot screenshot the owner sends, the MCP app with Code Mode, Poppy), the plugin ZIP download out of the Docs, and a new README with the live address first: built on develop (five pages `store`, `lune`, `webmcp`, `mcp`, `poppy`; the old addresses redirect; 1217 store tests), seen in the pane at 375 and 1440 px, light and dark (commit `9a9e4a5`, local). Owner, same day: cut the useless text and the slogan headings ("The 5 journeys"), stay concise, improve the humanizer skill, redo; he sent his capture of ChatGPT's sign-in sheet: second pass committed on develop (short pages, the capture on `/docs/webmcp`, the README trimmed; 1218 store tests; seen in the pane at 375 and 1440 px, light and dark); Owner, same evening: "yes all good, pousse en prod", and no mention of him in the Docs (the use case no longer names an owner): v0.30.0 LIVE (PR #56, `main` `2c94e9c`, CI green, tag v0.30.0, GitHub release; reviews 47 to 49 OK; two fixes before the merge: the built home page keeps its TEST marker, and `src/pictures.d.ts` gives a fresh checkout the picture's type). Production read back with no token on 2026-12-04: `/healthz` ok on TEST, the six Docs pages say "Adyen Sandbox" and never "owner", the capture answers 200 as a JPEG, the four old addresses answer 307 to their new page. Left (who: owner): refresh the ChatGPT connector's tools. Next, owner 2026-12-04: no `GET /sessions/{id}` in the agentic store, the webhook settles on the server and the page shows Adyen Web's `onPaymentCompleted` (ADR-034, as Digital does): v0.31.0 LIVE (owner, 2026-12-04: "Oui, lance la release"; PR #57, `main` `4c3d738`, CI green, tag v0.31.0, GitHub release; reviews 50 to 52, the first NOT OK with three findings fixed in `ff8f5a9`: the page's wait for the order is bounded by `src/lib/acceptedWait.ts`). Seen on localhost at 1440 and 375 px with a TEST card and SIMULATED signed webhooks: a refusal and its retry, an accepted payment then its order, an accepted payment then a late refusal. Production read back with no token on 2026-12-04: `/healthz` ok on TEST, the five Docs pages answer 200 and none names `GET /sessions/{id}`, `/docs/store` shows `onPaymentCompleted`. Not verified anywhere: a real Adyen webhook placing an order in production (who: owner, one TEST payment, then Back Office, Log: webhook), the express wallets and the card-save pages in a browser. Known wart: at 375 px the checkout's "Apply welcome offer" row wraps one word a line.
- Blocker: none for the release; the browser door can only be tried by the owner in ChatGPT.
- Evidence: knowledge/current/digital-status.md (v0.26.0 to v0.27.5 rows); this session's handover (the plan's slices and OpenAI's contract as read 2026-12-03).

## Agentic v0.24.0: chat carousel tidy and one-sheet chat checkout in black — WAITING-OWNER

- Owner decision: 2026-11-30: "Oui, go" (carousel); "Oui, go en noir" (seven-point checkout plan).
- State: v0.24.0 to v0.24.3 live (PRs #39 to #42: Firefox rows, cross-spawn, Bun 1.4.5, TS 7, catalog).
- Next: the owner tries the chat checkout and Firefox; signed-in sheet not run (who: owner).
- Blocker: none; remove the Pi (12-04) and `cross-spawn` (12-06) release-age excludes (who: agent).
- Evidence: knowledge/current/digital-status.md (v0.24.0 to v0.24.3 rows); ask-agent.md inv. 23.

## Digital v0.19.0 and v0.20.0: wiki tips, home pass, seasons, footer — WAITING-OWNER

- Owner decision: 2026-11-29, in chat: "Oui, go" to the ADR-027 plan and "go PR et go main";
  then the pass's barcode, name and arc, and "Bref déploie en prod".
- State: v0.20.0 live (PR #35, main `9f40759`, tag v0.20.0, CI green); read back in prod, no payment.
- Next: the owner looks at `/`, `/wiki`, `/wiki/tips` in prod, on the iPhone too (who: owner).
- Blocker: none.
- Evidence: knowledge/current/digital-status.md (v0.19.0 and v0.20.0 deploy rows); ADR-027, ADR-028.

## Agentic ADR-030: risk data and WebMCP token, kept out of v0.20.0 — WAITING-OWNER

- Owner decision: 2026-11-29: ADR-030 stays uncommitted until the owner says to commit it.
- State: only in `git stash` stash@{0} on develop, backed up in `.aeion/tmp/adr030-wip/`.
- Next: commit it or not, and the three TEST risk fields in the Customer Area (who: owner).
- Blocker: none.
- Evidence: `git stash list`; this session's handover.

## Digital: the 3DS challenge is unreadable on the dark theme — WAITING-OWNER

- Owner decision: 2026-11-28, in chat, with a screenshot: "c'est une catastrophe la page 3DS sur fond noir" (Sessions, Drop-in, Adyen's TEST Mastercard); "Oui, release" after the screenshots.
- State: v0.17.0 live (main `1d7f28f`, tag v0.17.0, CI green); the rules are in the served stylesheet; the challenge itself paid locally on TEST only (three flows, 375 px and desktop).
- Next: in prod, dark theme, a challenge on the iPhone and in Safari (who: owner).
- Blocker: none.
- Evidence: knowledge/current/digital-status.md (v0.17.0 deploy row); GitHub release v0.17.0.

## Page width on large screens, three apps — WAITING-OWNER

- Owner decision: 2026-11-27, in chat: centre and narrow the content like ElevenLabs and Voyage Privé, from UI/UX guidelines and Apple's principles; 2026-11-28 "Oui, go", then "Oui, release".
- State: v0.16.0 live (main `973785c`, tag v0.16.0, CI green); widths checked in prod at 1710 px in the three apps; other widths, light theme and the docked Shopper checked locally only.
- Next: look at the three apps on the 15-inch MacBook and say if the column feels right (who: owner).
- Blocker: none.
- Evidence: knowledge/current/digital-status.md (v0.16.0 deploy row); GitHub release v0.16.0.

## Digital v0.18.0: ADR-023 redirect, ADR-024 profiles, ADR-025 wiki, ADR-026 shopper — WAITING-OWNER

- Owner decision: 2026-11-28: Sessions redirect through Adyen Web, Refused only; own TEST credentials sealed, HMAC required; the wiki as three pages ("Oui, vas-y"); "Oui, fusionne".
- State: v0.18.0 live (main `ef4f65a`, tag v0.18.0, CI green); in prod the guide is served and two visitors get two shopper references; every payment was made locally on TEST only.
- Next: in prod, the guide's look and a payment through it (webhook step), a payment under an own profile (add it again), five `DECLINED` on an order (who: owner).
- Blocker: none.
- Evidence: knowledge/current/digital-status.md (v0.18.0 deploy row); GitHub release v0.18.0.

## v0.14.0: Personal Shopper tone, chat Add to bag, page transitions — WAITING-OWNER

- Owner decision: 2026-11-27, in chat: "yes GO !!!!" to the v0.14.0 plan; a personal question gets only the store's generic line; "Oui, release" after the screenshots.
- State: v0.14.0 live (main `7a1b274`, tag v0.14.0, CI green); page and picture fades checked in prod; the store line and the chat Add to bag stepper checked locally on TEST.
- Next: in prod, ask the Personal Shopper something personal and tap Add to bag in its card (who: owner).
- Blocker: none.
- Evidence: knowledge/current/digital-status.md (v0.14.0 deploy row); GitHub release v0.14.0.

## Agentic v0.11.0 to v0.13.0: owner checks in prod — WAITING-OWNER

- Owner decision: 2026-11-27, in chat: the v0.11.0 plan and "Merge"; "Oui, merge" for v0.12.0
  (PR #27); the pasted v0.13.0 plan and the Safari fixes, "jusqu'en prod".
- State: all three live (CI green); guest modal, guest checkout, Test cards, footer and
  signed-out sheet checked in prod; payments made locally on TEST only.
- Next: in prod, a signed-in Pay, a new account's welcome offer and a TEST card through Drop-in; on the iPhone, a signed-in chat payment and a website checkout with its email step (who: owner).
- Blocker: none.
- Evidence: knowledge/current/digital-status.md (v0.11.0 to v0.13.0 deploy rows).

## Flagship storefront on the agentic store (ADR-019) — WAITING-OWNER

- Owner decision: 2026-11-27, in chat: implement the six-slice flagship plan and ship it to prod.
- State: v0.10.1 live on Render (main `8a558f6`, tag v0.10.1; v0.10.0's agentic build failed on a
  test importing packages/ui, fixed); guest flows, feed, rail and sheet checked in prod.
- Next: visual yes on prod, a signed-in check with the one-click budget and a payment (who: owner).
- Blocker: none.
- Evidence: knowledge/current/digital-status.md (v0.10.1 deploy row); GitHub release v0.10.1.

## Ask agent on the agentic store, a PAP agent — WAITING-OWNER

- Owner decision: 2026-11-26, v0.9.1 released; same day "fixe tout": canonical host, account email
  on the receipt when signed in, delivery standard/express/pickup point with preset places, test live.
- State: v0.9.3 live (delivery, account receipt, onrender host 308; guest flows checked live). The
  voice password's value is in ask-agent.md, config.test.ts and CHANGELOG.md, repository public.
- Next: signed-in receipt and delivery with the owner's throwaway account (who: owner, then agent); rotate `VOICE_MODE_PASSWORD` on Render (who: owner); Pi exemption ends 12-02.
- Blocker: none.
- Evidence: knowledge/current/digital-status.md (v0.9.3 deploy row); GitHub release v0.9.3.

## v0.7.1: ChatGPT widget fixes, card-save return, MCP stylist & ZIP — WAITING-OWNER

- Owner decision: 2026-11-19, in chat: fix widget checkout revert and composer leak, fix `/account`
  card-save 3DS return, expose stylist instructions/prompt on `/mcp`, fix plugin ZIP, ship to `main`.
- State: v0.7.1 merged via PR #18 (`10b59cb`), CI `44434136862` green, tag `v0.7.1`, Render live
  (`dep-dbv4mejm8hqs73almun0`, 01:06:53 UTC); live `/healthz`, `/docs/chatgpt`, ZIP, `/api/return`, `/mcp` 401 verified.
- Next: Refresh ChatGPT MCP connector, test card save on `/account#cards` and live widget checkout (who: owner).
- Blocker: needs the owner's ChatGPT and browser.
- Evidence: knowledge/current/digital-status.md (v0.7.1 deploy row); GitHub release v0.7.1.

## ChatGPT pays with a saved card through the v0.6.0 consent — WAITING-OWNER

- Owner decision: 2026-11-18, in chat: test ChatGPT buying with a card saved in the account.
- State: v0.6.0 live (main `c072111`); no agent has paid with a saved card through the consent yet.
- Next: save a TEST card, reconnect ChatGPT with a budget, ask it to pay (who: owner); read the Back Office trace (who: agent).
- Blocker: needs the owner's ChatGPT.
- Evidence: knowledge/current/digital-status.md (v0.6.0 deploy row).

## Passkeys on v0.4.0: owner browser check — WAITING-OWNER

- Owner decision: 2026-11-17, ADR-015 approved; agents choose freely between saved card, front payment and a network token (number and expiry only, ContAuth, brand from /cardDetails).
- State: v0.4.0 released and deployed (main `e96de08`); passkeys tested only with a software authenticator; a network-token payment Authorised locally on Adyen TEST.
- Next: register a real passkey and sign in with it, locally on :8003 and on Render (who: owner).
- Blocker: needs the owner's device.
- Evidence: knowledge/current/digital-status.md (v0.4.0 row); ADR-015.

## Render: two-client check and clean-up after v0.2.0 — WAITING-OWNER

- Owner decision: 2026-11-15, Bun + Next.js everywhere (v0.2.0); 2026-11-17, v0.3.0 and v0.3.1 (the limits key on `CF-Connecting-IP` first).
- State: one client is limited whatever `X-Forwarded-For` it forges, seen from one client only; the three apps served v0.3.1 (`main` `7f7a242`) when this was written.
- Next: at 429 on agentic `/mcp`, another network still gets 401, or Render's logs; delete the `ipp-endless-aisle` service in the Render dashboard; add WEBMCP_ORIGIN_TRIAL_TOKEN to .env.example and Render if wanted (who: owner).
- Blocker: needs a second network or the Render dashboard.
- Evidence: knowledge/current/digital-status.md (v0.3.0 and v0.3.1 deploy rows).
