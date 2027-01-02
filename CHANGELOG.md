# Changelog

Every notable change, newest first ([Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
[SemVer](https://semver.org/)).

## [Unreleased]

- Improved: The Personal Shopper's message rules read the condensed text, 1,000 characters at most (#112)
- Improved: A passkey sign-in confirms a chat payment only when the device checked a code or biometrics (#112)
- Fixed: An agent whose session key is unusable now gets the 400 `invalid_session` answer (#112)
- Fixed: The knowledge check reads a STALE banner right under a title, and not one shown in a code block (#112)
- Fixed: The pay button's lock shows in the store's dark theme, and alerts read in the styling app's Dark theme (#112)
- Improved: A new passkey in the agentic store can use a stronger signature (ES384) when the shopper's device supports it.
- Improved: In the online checkout, a payment's confirmation is written only to an order of the visitor who started it. (#109)
- Fixed: In the online checkout, a redirect payment made under a saved profile is confirmed with that profile. (#109)
- Improved: The agentic store checks the page around it when a shopper adds a passkey.
- Improved: The agents that work here follow Æion Template 6.4.2 (#106)
- Fixed: An Apple Pay or Google Pay payment stopped at its last step no longer blocks the checkout for 15 minutes. (#111)
- Fixed: PayPal express pays an order with a delivery fee, and Google Pay one whose delivery changed in its sheet. (#111)
- Improved: The shopping assistant's WebSocket library has no known vulnerability. (#113)

## [0.36.3] - 2026-12-28

- Improved: The shopping assistant runs on a hono version with no known vulnerability.
- Chore: The dependency scan fails when it reads nothing, and Semgrep is installed by hash without a container. Seven advisories in
  packages that only CI installs are accepted in `osv-scanner.toml`, for one named file, until 2027-03-31.
- Chore: The optional outer loop and the review example use claude-code-action 1.0.298.

## [0.36.2] - 2026-12-27

- Improved: The agents that work here follow Æion Template 6.2.0.

## [0.36.1] - 2026-12-27

- Improved: The shopping assistant pays with a saved card only a total the shopper already saw in the chat. A checkout made or changed
  in the same message waits for their next one. When the total changed since it was shown, neither the assistant nor the Pay button in the
  chat pays it: the bag comes back with the new total first. With two tabs open, each pays only the total it shows itself (AEI-168).
- Improved: The checkouts run Adyen Web 6.50.0: Adyen's default look is near-black, with tighter corners and lighter headings.
- Improved: The styling themes and their CSS export use the token names Adyen Web 6.50.0 reads for the pay button and alerts.
- Improved: The styling panel shows Adyen's translucent default colours in its colour pickers.
- Improved: The security page says when a security update may be merged before its 14-day wait is over.
- Fixed: A text pasted in the chat can no longer make the assistant send an address for the store to fetch, with the shopper's data in it.
- Fixed: A Google Pay or Apple Pay payment the store stops at the last step no longer leaves the bag or the chat waiting.
- Fixed: The styling panel and its CSS export now name the saved settings Adyen Web 6.50.0 no longer reads instead of dropping them.

## [0.36.0] - 2026-12-26

- New: The rules of the playground are written down in `knowledge/spec/spec.json`, each with the tests that check it.
- Improved: An agent's payment now counts in its spending limit until its outcome is known. A retry takes a new `idempotency-key`.
- Improved: Only a client key with Adyen's `test_` mark is now accepted.

## [0.35.11] - 2026-12-22

- **The static landing gets `Strict-Transport-Security: max-age=31536000` (AEI-89).** `render.yaml`
  sets the header the three Next.js apps already send (AEI-18), without `includeSubDomains` or
  `preload`. It takes effect after the release and a Blueprint Manual Sync in Render's dashboard,
  which the landing's Content-Security-Policy is also waiting for.
- **Dated dependency waivers, and the first one (AEI-89).** The security policy lets the owner waive,
  in `osv-scanner.toml` and until a set date, an upstream advisory with no patched version or whose
  fix is still in the 14-day quarantine. The first entry is hono's GHSA-fchq-xxfc-3c5m (Low, AWS
  Lambda adapters this repository does not use), until 2026-12-30; AEI-85 bumps hono and removes it.

## [0.35.10] - 2026-12-19

- **Fixed: PayPal's login in `e2e:paypal` fails at once and under its own name (AEI-60)**: the
  login steps (the sandbox, the email, the password or Next button, the login click) are each
  bounded at 20 s, name the window's path and race PayPal's error page, so a RETRY before the login
  is named in seconds, not at the 240 s timeout, and a missing login form (a captcha, an anti-bot
  check or 2FA) is named, never worked around. `fillSecret` is bounded too. The trail adds the
  test's steps and PayPal's own failed calls (paths and statuses only, the order token cut) and is
  printed on green runs as the reference. The runbook states the RETRY record (4 of 9 runs in
  AEI-54, 1 of 4 in AEI-60, where PayPal's review page failed before asking the store for its
  shipping callback) and a green trail; a unit test holds the e2e lock's vanished-claim refusal.

## [0.35.9] - 2026-12-19

- **Fixed: a product card clicked while the shop arrives opens it (AEI-56)**: on a slow device, a
  click on a product card while `/shop` was still loading sometimes opened nothing. The store's
  GSAP entrances (shop grid, revealed sections, home hero) now animate only opacity and movement,
  never `visibility`, so the click reaches the card's link. An e2e test clicks the first card with
  motion on and the CPU slowed 4 times.

## [0.35.8] - 2026-12-18

- **Playwright e2e before every push of develop and every release (AEI-54)**: `bun run e2e`
  (headless Chromium, under 3 minutes, run locally, not in CI) proves in a real browser that each app mounts Drop-in, a TEST card is `Authorised`, the
  agentic store's PayPal Express creates its PayPal order and its console signs in; `bun run e2e:paypal`
  pays with PayPal's sandbox buyer. `@playwright/test` 1.65.2 (owner's yes). AGENTS.md, `pr-review`
  and `ship` require them. Playwright gets an explicit environment
  (its own debug and reporter variables are refused) and no failure of a test or of its
  `beforeEach`/`afterEach` keeps a page snapshot or a typed value. One run per checkout, under a lock
  taken over by one run only. The PayPal Express click waits for PayPal's click handler (its frame's
  `DOMContentLoaded`), and each PayPal step fails under its own name. Against a deployed store,
  `e2e:paypal` requires the confirmed receipt ("Your order is on its way!") and fails named on a 404
  or a pending receipt; the transient "Adyen accepted the payment" is checked in a local run only.

## [0.35.7] - 2026-12-15

- chore: update Æion Template to v4.7.0 (#81)
- **`packs/` ships in the source archive (AEI-33)**: the root test helpers moved to `tools/testing/` so
  the repository keeps nine top-level folders without leaving the Aeion Packs out of `git archive`.

## [0.35.6] - 2026-12-14

- **Updated Æion Template to v4.6.7** (from v4.5.2): adds the headless `factory` execution profile
  (`AEION_PROFILE=factory` / `tools/aeion-settings --profile factory`, `factory-run` and
  `goldfish-spec` skills, session-bound sign-off receipts in `.aeion/sign-off/<session>.json`) and
  fixes `.claude/hooks/guard-path.py` so `retro` reads and `test_hooks.py` pass cleanly inside
  linked git worktrees (such as Orca agent workspaces) (v4.6.0, v4.6.1).
- **Æion Template v4.6.7: the factory sign-off examines every change since the base and binds each
  session (AEI-20).** Files changed through the shell, a generator or a script are checked too, not
  only those an edit hook logged; Devin and Droid sessions without a native id get a per-session
  nonce, Antigravity sessions are keyed on `conversationId`, and the shared per-clone fallback key
  gets a finding and no receipt; a partly staged index is a finding; every `doc-links` `RULE` line
  is kept. v4.6.2 is skipped: its sign-off always reported a listing failure when `.aeion/` is
  ignored, which v4.6.3 fixes.
- **Æion Template v4.6.7: `doc-links --worktree` matches CI's L3 and Antigravity gets a
  SessionStart (AEI-23).** `doc-links --diff BASE --worktree` checks the tree a commit would take
  against the merge base (the index when something is staged, otherwise what `git add -A` would
  stage) instead of a union of diffs, so a doc reverted after its commit fails the factory sign-off
  as CI fails it. Antigravity registers SessionStart and is told its sign-off receipt and
  `tools/aeion-settings sign-off <session> --run`; a Stop with findings answers `decision: continue`
  once, after a normal finish only. v4.6.4 makes the template suites ignore the caller's `AEION_`
  profile and use a private temporary folder.
- **Æion Template v4.6.7: Antigravity system messages carry no repository data, and the guards
  refuse CLI credential stores (AEI-23).** Antigravity's SessionStart `injectSteps` and Stop
  `continue` reason now hold only adapter-owned text; the branch, status, commits, task titles,
  repo-health output and sign-off findings are read as data through a tool call, the findings from
  `.aeion/stop-findings/<session>.txt` (v4.6.6). The shared guards refuse the CLIs' credential
  stores (gh, Docker, kube, gcloud, Gemini CLI) and commands that print a stored credential, such
  as `gh auth token`, `git credential fill` and `kubectl config view --raw` (v4.6.7).

## [0.35.5] - 2026-12-13

- **The three Next.js apps send `Strict-Transport-Security: max-age=31536000` (AEI-18).** One
  year, without `includeSubDomains` or `preload`, on every page and API answer of digital, styling
  (`SECURITY_HEADERS` in `packages/platform/security.ts`) and the agentic store (its
  `next.config.ts` copy, checked against the platform's in `security.test.ts`). The static landing,
  whose headers `render.yaml` sets, is not covered by this change.

## [0.35.4] - 2026-12-13

- **Agentic Render Docker build no longer times out on Argon2id tests, and CI builds all three
  Render images.** `apps/adyen-agentic-commerce/package.json` runs `bun test --timeout=60000` and
  `apps/adyen-agentic-commerce/Dockerfile` calls `bun run test` so Argon2id-heavy tests in
  `customers.test.ts` never hit Bun's 5 s default timeout on Render builders. `.github/workflows/ci.yml`
  now runs `Docker build (Render images)` on every pull request so any Render Docker build failure is
  caught before merge.

## [0.35.3] - 2026-12-12

- **A reused refresh token or code ends its grant.** At the agentic store's token endpoint, a
  refresh token already replaced, or a code already exchanged for tokens, presented again by its
  own client revokes the grant and every token under it, with the same `invalid_grant` answer and
  a `refresh_reuse_detected` or `code_reuse_detected` trace row (RFC 9700 §4.14.2, RFC 6749
  §4.1.2). A code counts only when the replay passes its TTL, `redirect_uri` and PKCE checks: a
  code replayed after its TTL or with a wrong verifier or `redirect_uri`, a code burned without
  giving tokens, a refresh token revoked at `/oauth/revoke` without a rotation, or another
  client's token, ends nothing.

## [0.35.2] - 2026-12-11

- **Æion Template 4.5.1 and 4.5.2.** 4.5.1: a headless review started by `tools/agents/run`
  (Pi, `codex exec`, `opencode run`) gets an empty input and no longer hangs from a background
  shell, and a Pi run whose session `run` named stays unwritten for 120 s stops then. 4.5.2: an
  interactive Codex or OpenCode session keeps its terminal whatever words its prompt holds.

## [0.35.1] - 2026-12-11

- **Atelier Velune's snow is quiet.** The store takes digital's quiet tone: under half the flakes
  (39 instead of 86 on a 1440 × 900 screen, 11 instead of 22 on a phone), a third smaller and none
  blurred; the drift at the page's foot is as low as digital's (16 px, 11 on a phone) under a
  shorter glow.
- **A .env edit no longer cuts the Adyen key in dev.** Next re-reads a changed `.env` with its own
  loader, which expands `$`: `bun run dev:*` now names the file, and the platform's config takes
  again as written every value holding `$` that the shell did not set.

## [0.35.0] - 2026-12-11

- **Digital's checkout fits a phone.** The flow's badge spans its line like the setup chip; in the
  inspector the four filters share the panel's width instead of cutting off Webhooks, the search
  takes a line and Copy all, Export and Clear share the next, and the four steps sit two by two.
- **Digital's front page is as quiet as its inner pages.** The seasonal ambience on the home now
  uses the same number, size and opacity of particles as the flows, and the drift at every page's
  foot is lower (16 px, 11 on a phone) under a shorter glow.
- **Digital keeps the checkout setup.** Each flow reopens on the country, amount, integration and
  3DS choice used last in this browser, a redirect return included, instead of the market its
  language suggests (the United States for an English browser). A Saved setups button beside the
  setup chip opens a sheet that shows the current settings before they are saved under a suggested
  name and keeps up to 15 to load, overwrite or delete. Reset to defaults in Checkout settings
  forgets the last setups only. Only an edit is kept: the setup a page opens on and the defaults
  Reset applies are not written back.
- **A like in digital's header.** A heart and the count sit before Feedback. One like counts per
  browser session, with no unlike and at most five new likes a day from one network. The first
  like fills the heart green and throws small green hearts that fall off the page, unless the
  reader asked for reduced motion. The GSAP setup moved to `src/lib/gsap.ts` for the whole app.
- **A feedback screenshot keeps its strict policy behind Next.** Next's page headers replaced the
  screenshot answer's `default-src 'none'; sandbox` with the pages' policy; the config now ends
  with a rule for that path.
- **Feedback with screenshots on digital.** A Feedback button in digital's header opens a small
  dialog: one of nine topics, a plain-text message and up to four PNG, JPEG or HEIC screenshots.
  The styling toolbar links to it. The server proves each image by its bytes, rebuilds PNG and
  JPEG without their metadata, removes hidden characters, card numbers (however grouped) and keys
  from the message, limits sends per client and per day, and seals everything at rest
  (AES-256-GCM, its 16-byte tag pinned on both ends) within 150 MB and 500 entries. The
  console's Feedback tab reads it as plain text, filters it, marks it and deletes it.
- **Cookieless visitor counts and a private console.** Each app counts visits, active time,
  countries, pages and TEST payments without a cookie or a stored address: a visitor is a keyed
  hash whose daily key is deleted at the day's end, and day rows fold into totals kept two years.
  One visitor adds at most 1,000 pageviews and 300 tests to a day.
  `/console` opens with `CONSOLE_PASSWORD` (16 characters at least, five tries per quarter hour),
  answers 404 without it, and is never indexed or cached. Its Analytics tab, in the agentic
  store's console too, draws a chosen range (7 days to 2 years): visitors and pageviews, session
  length, tests a day and per visitor, countries and top pages, then the days in a table and a CSV.
  A page showing one record (a checkout, an order) is counted under `:id`, never its id.
- **A lighter, livelier ambience.** The sixteen dots gave way to light snow on a canvas (22 flakes
  on a phone, at most 110, soft-edged, far ones smaller and slower) that lands on a bright drift at
  the foot of the page with a small puff; petals and leaves bounce and lie down, summer's motes
  rise from a haze. The drift's strip stays in front of the page and its forms, under dialogs, and
  never takes a click. A flow, a form or the Back Office gets under half the flakes, a third
  smaller; the digital front page keeps the full snow. Digital, styling and the agentic store;
  hidden under reduced motion and by "Hide ambience".
- **One security policy.** The root `SECURITY.md` (#65) named npm, pip and Maven rules this Bun
  repository never runs and repeated `docs/SECURITY.md`; its 14-day rule now sits there as a Supply
  chain section, written for Bun, Renovate, the Action SHAs and the image digests.

## [0.34.3] - 2026-12-11

- **The security scan's remaining findings, fixed.** The store fetches an agent's URL from the
  address it checked, uncompressed, at most 64,000 bytes for a client document and 256 KiB for a
  profile, and no longer echoes how a host resolved; trace, idempotency and unsigned webhook rows
  are bounded and kept for a while only; device sign-ins have a share per address and per client;
  no client may take a name that reads as the store's; checkout creation is rate-limited and
  abandoned checkouts are swept; a guest's contact and address never pass to an account by a
  matching email, since none is confirmed. Both servers refuse a compressed body with 415. In the
  playground, request bodies stop at 256 KiB, Adyen Web events are recorded only from the session
  that made the order (whose claim and events no flood of ids evicts), and unsigned webhooks keep a
  short summary, ten rows a delivery at most (F1, F2, F4 to F6, F8 to F13, F15, F29, F32, F42, F45, F49).
- **A dependency now waits two weeks.** `bunfig.toml`'s `minimumReleaseAge` goes from one week to
  fourteen days on the owner's ask; locked versions install as before, and the Next.js and
  `cross-spawn` exceptions end on 16 and 13 December.
- **The README's stack names Flue and Pi**, the Ask agent's runtime (Flue 2.3.1) and model providers
  (`@earendil-works/pi-ai` 1.7.0).
- **Æion Template v4.5.0.** The optional loops, off here, run with narrower rights: a loop's git
  and gh calls are bounded by `.claude/hooks/loop_rules.py`, the retro only proposes, and the path
  guard also runs on Glob.
- **From `main`, merged by the owner:** a Renovate configuration with a 14-day quarantine and a
  root `SECURITY.md` (#65), the app Dockerfiles pinned to sha256 digests (#67), and `harden-runner` auditing the
  CI job's egress (#68).
- **Æion Template v4.4.0.** A cryptography policy and `tools/security/crypto-check`, which refuses a
  forbidden algorithm in a change; a headless Pi review stopped at its deadline keeps its session;
  closure and the first calls after a compaction no longer deadlock.

## [0.34.2] - 2026-12-08

- **Security: local servers listen on loopback only.** `dev:<app>`, `dev:all` and `start:all` pass
  `--hostname 127.0.0.1` to Next, since the agentic store trusts loopback callbacks while its origin
  is loopback; `PLAYGROUND_DEV_HOST=0.0.0.0` opens a run to the network on purpose.
- **Security: the playground password can no longer be guessed at full speed.** With
  `PLAYGROUND_BASIC_AUTH_*` set, ten wrong passwords from one client (an IPv6 /64 counts as one)
  in fifteen minutes answer 429 until the window ends, on pages and API alike, and the API's rate
  limit now also counts requests that carry no password.
- **Security: a deployment sends shoppers back to its own origin only.** Sessions, payments and
  payment links build their `returnUrl` from the request's `Origin` only when it equals
  `PUBLIC_ORIGIN`; a caller can no longer pair `Origin` with its own `X-Forwarded-Host` to get a
  genuine Adyen payment link that ends on their site. Local runs keep the same-host rule.
- **Security: a few clients can no longer fill the passkey challenge store.** Each requester (an
  address or IPv6 /64 for a sign-in, the account for a registration or a confirmation) keeps at
  most twenty live challenges, its oldest giving way, and the store holds 10,000.
- **Security: right passwords count toward a sign-in limit too.** Thirty sign-ins per address or
  IPv6 /64 a quarter hour, whatever their outcome, since each runs argon2id; an account keeps its
  twenty newest sessions.
- **Security: an account's checkout link no longer blocks its payments for hours.** A browser not
  signed in to the account starts at most three payment forms and three holds on its checkout,
  each hold ending in 15 minutes however often it claims again; then the page asks to sign in to
  that account.
- **Security: a browser that switches accounts keeps its one device token.** Each account it
  signs in to gets a row for that token, so switching no longer pushes an account's other
  browsers out of its ten; spent failure counts leave the database when their window ends.
- **Security: strangers' wrong passwords no longer lock an account out.** A store sign-in also
  gives the browser a token of its own (`velune_device`, stored hashed, 90 days, kept after
  sign-out); once others' failures use up an account's ten tries, a browser that signed in to it
  before still signs in, and confirms a password, under a count of its own.
- **Security: a session's refusals are its own order's.** The digital renewal counts only refused
  AUTHORISATION webhooks filed under the session's order, and a webhook item finds its order by
  its signed fields before the payment link id the HMAC does not cover, so an item signed for a
  visitor's own order can no longer name another order's link or session and force its renewal.
- **Security: made-up paths no longer skip the rate limit.** Each client also has one bucket over
  all its paths, fifty times the per-path limit (an office or carrier address still holds a
  workshop's inspectors); an IPv6 /64 is one client for both limits; the limiter sweeps expired
  buckets at most once a second and never holds more than 50,000.
- **Security: only an order's maker renews its session or cancels it.**
  `POST /api/digital/orders/:id/sessions` and `POST /api/digital/partial-orders/:id/cancel` answer
  404 to anyone but the visitor who made the order; anyone holding its id could get a fresh Adyen
  session for it, or file an `/orders/cancel` call in its timeline.
- **Security: a payment goes only into the visitor's own order.** Digital `/payments` answers 404 to
  an `orderId` that is not a gift-card order this visitor made under the selected profile; any
  order id was written to before.
- **`/result` takes only an order id.** A `?orderId=` that is not a UUID shows no order.
- **Security: copied cURL commands are quoted.** The Back Office quotes the endpoint and the body in
  single quotes and takes only an uppercase method, and a recorded endpoint encodes its PSP
  reference, so no value from a webhook runs in the shell it is pasted into.
- **The Back Office timeline survives odd payloads.** An entry whose payload cannot be read shows
  "unreadable payload" or "This entry cannot be shown." instead of breaking the page.
- **Security: an unsigned webhook never takes a signed one's place.** An unverified copy is stored
  under its own key, so posting it first no longer turns Adyen's signed webhook into a duplicate.
- **Security: a profile delete checks its id first.** `DELETE /api/profiles/:id` answers 404 to an
  id that is not a UUID before any work and writes an audit row only when a profile was deleted. The
  rate limiter folds path segments over 64 characters, so long ids no longer mint fresh keys.
- **Security: the Ask session cookie is host-only.** On https it is `__Host-av_ask`, so a sibling
  subdomain can no longer plant a session in a guest's browser, and a request carrying two Ask
  session cookies is read as having none. Open Ask conversations start again once after the update.
- **Security: console sign-in tries meet one count.** The console reads the body before it checks
  and counts a try, so tries sent together, or with their bodies held back, no longer slip past the
  5 per 15 minutes; an IPv6 /64 counts as one client.
- **Security: UCP platform profiles are read as sent.** The agentic store asks for a profile
  uncompressed and never inflates one: a compressed answer is `profile_malformed`, so the 256 KiB
  bound counts the bytes that arrive.
- **Security: a guest's contact and street cannot be guessed.** In the agentic store's conversation
  checkout, `set_checkout_contact` and a typed `set_checkout_destination` check the revision first
  and always save with a new revision, so whoever holds a checkout's id, and so its current
  revision, can no longer tell a right guess of a name, email, phone or street from a wrong one.
- **Security: refused Ask messages count.** A message the first check refuses still counts toward
  the conversation's message cap and the per-minute rate.
- **Security: one visitor no longer spends the Ask agent's whole day.** A client, an IPv4 address or
  an IPv6 /64, may use a quarter of the daily model budget; past it, new chat and voice sessions
  answer `budget_exhausted`. Addresses of one IPv6 /64 share their message rate.
- **Security: sign-in lockouts hold.** The agentic store counts failed sign-ins per address and per
  existing account, the account's count in the database. The email typed is never a key in memory,
  and a flood of new addresses no longer pushes a locked account's count out.
- **Security: an express checkout is claimed only by its own page.** The agentic store answers a
  one-time claim key to the page that opened the express session and keeps only its hash; a claim
  without that key answers 404. Anyone who learned a session id could take the payment over.
- **Security: sign-in requests no longer pile up.** The agentic store's `GET /oauth/authorize`
  shares the agents' limit per address, takes only an S256 `code_challenge` and a `state` of at
  most 2,048 characters, and keeps at most 1,000 open consent requests, 20 per address or session,
  dropping answered and expired ones as each new one is stored. A full store answers
  `temporarily_unavailable`. One address could fill the disk, or every slot, on its own.
- **Security: unused agent clients no longer pile up.** `/oauth/register` shares the agents' limit
  per address and takes at most 10 `redirect_uris` of 512 characters. The store keeps at most
  1,000 registered clients and 1,000 cached client metadata documents that no active grant or open
  sign-in uses, dropping the oldest first; a dropped document is fetched again when its URL is
  named. A client a shopper approved stays until its grants are revoked, so one account connects
  at most 100 agents at once; a registration's trace keeps a count and the first hosts of its
  callbacks, not the callbacks.

## [0.34.1] - 2026-12-07

- **Æion Template v4.3.0** through `template-update` (from v4.1.1). A session in closure can now
  commit `Docs-Checked:` trailers alone and stop its own background tasks; a manual `/compact` is
  never refused; a headless Pi run stops at its deadline. From 4.2.x: the UI policy gains
  navigation and rendered-evidence rules, repository organization a layout and growth warnings,
  security reviews the OWASP checklists. The `pr-review` GitHub workflow, never enabled here, is
  removed; its hardened example sits in `.github/workflow-examples/`. The Bun `knowledge-check`
  stays the project's and warns on a component with screens but no `## Interface` section.

- **Security: request bodies are capped at 256 KiB.** The agentic store reads every body once,
  bounded, before any route or parser sees it: a larger one, chunked or not, gets 413 before it is
  held whole. Agents, OAuth clients and webhooks could post bodies of any size before sign-in.
- **Security: a visitor reads only their own timelines.** Each order id or recorded call is bound
  to the browser session that made it. Anyone else sees the same steps, but a recorded value shows
  only under a short list of payment keys (amount, result, PSP reference, method and the like):
  shopper IP, e-mail, IBAN, owner name and session data read `[redacted]`, as does a Back Office
  modification's reason. Orders made before this release have no recorded maker, so their payloads
  read redacted for everyone.
- **Security: no open redirect before consent.** An error in the agentic store's
  `/oauth/authorize` raised before consent redirects only to a loopback callback, http or https.
  Any other callback now gets a 400 page on the store instead of a redirect to a client-chosen
  address.

## [0.34.0] - 2026-12-06

- **The order page is a till receipt.** A paper strip comes out of a printer's slot: "Your order
  is on its way!" with the day it arrives, then the number, date, payer, status, lines, total,
  address, Adyen reference and a barcode. A payment Adyen has not authorised yet reads "Order
  received, payment pending."
- **Order numbers read ECFR000000001, ECFR000000002 and on**, counted in the store's database, on
  the order page, the account, the Back Office, the Personal Shopper's note and UCP's order label.
  The order's link keeps its random id, so a counted number opens no one else's order; orders
  placed before keep their eight characters.
- **Apple Pay and Google Pay read the same size** in the agentic store's Drop-in: Apple's
  "Buy with" stood about 16 % taller than Google's beside it.
- **Tests:** the agentic "nothing personal" test no longer fails when a random decision or
  revision id happens to hold the letters of the shopper's name.

## [0.33.1] - 2026-12-06

- **API only takes one payment at a time.** Since v0.33.0 the card form stays on the page during
  3D Secure, and a second tap on Pay started a second payment: two orders for one purchase, the
  3D Secure result stored on the wrong one, and a capture whose webhook reached the other order.
  The form now drops a second submit while a payment is under way and its button reads
  "Processing…"; the server files a `/payments/details` answer under the order Adyen names; a
  capture, cancel or refund webhook goes to the order that asked for it.
- **The Back Office shows an action at once.** A capture, cancel or refund adds its API call to
  the order's timeline right away, and the timeline follows every refresh.
- **The result comes to the screen.** After a payment the page scrolls to its result and focuses
  it, and the guide's demo scrolls to its checkout when "Start a session" is pressed; a phone
  was left on the inspector.
- **Full-screen 3D Secure on a phone:** the popup and the page under it are the issuer's white
  page, so no dark band shows above the keyboard on iOS Safari (not yet seen on an iPhone).

## [0.33.0] - 2026-12-06

- **The landing page's deploy:** a `.bun-version` file names Bun 1.4.5 for Render's own builds.
  The static site's deploys of v0.32.0 and v0.32.1 failed because Render installed the workspace
  with an older Bun that cannot read `bun.lock`; the variable added in v0.32.1 did not stop that
  install.

- **Ask Lune knows what was paid.** At each message, typed or voiced, the agent now reads from the
  store what became of the conversation's checkouts: open, a payment under way, paid with its
  order and total, or cancelled. Before, a guest who paid with a wallet in the chat was told the
  payment could not be confirmed, and a voice call answered with the bag from before the payment:
  a voiced turn carried neither the page nor the bag. The panel now sends both during a call
  (`POST /api/ask/voice/facts`), and an empty bag is said empty. Agent `ask-9`.
- **A paid order shows in the chat.** The thread gets a note "Payment confirmed · Order …", the
  carousel leads with the same confirmation and a link to the order, and the Bag tab reads
  "Order" once the bag in view is paid.

- **Digital, API only: 3D Secure opens in a popup.** The issuer's challenge used to take the card
  form's place in the page. It now opens in a popup over the form, on a dimmed page: 500 × 600 on
  a desktop, the whole screen on a phone, with "Confirming with your bank…" while the server
  answers. The form stays under it, and a refusal or a cancel gives the page back.
- **A delivery chosen on the checkout page counts again with the chat open.** Since the chat
  shows its express wallets with every bag, the checkout page under it waited for them and kept
  the old fee and total: Express was ticked and the price stayed. The page now waits only while a
  chat wallet is paying, and the chat reads the checkout again, so both show the same total.

- **Express wallets:** Google Pay's button no longer runs out of its half of the row. For a shopper
  whose Google account holds a card, Google draws another button that is never under 240 px wide;
  it now follows its cell like the plain one. Apple Pay stands on the right of Google Pay, on the
  bag page and in the chat.

## [0.32.1] - 2026-12-05

- **The landing page deploys again.** Render installed the workspace's packages for this static
  folder with a Bun that does not read `bun.lock`, and the install stopped on the release-age
  rule, so v0.32.0's landing deploy failed and the page stayed on its previous version, without
  its Content-Security-Policy. The static service now skips that install (`SKIP_INSTALL_DEPS`).

## [0.32.0] - 2026-12-05

- **Digital: the API-only card form has its own look.** Card number with the detected network's
  logo, expiry date and security code on one row, then the name on the card; each field shows its
  focus, a tick once complete and Adyen Web's own error under it, in light and in dark. Card data
  is still typed into Adyen-hosted Secure Fields only.
- **Digital: the boarding pass's number follows the reader's clock.** Its twelve digits are the
  browser's date and time to the minute, then the check digit.
- **Digital wiki: tip 01 links to Adyen's API collection on Postman.**
- **Ask Lune: the bag shows Checkout and the express wallets at once.** Opening the in-chat bag
  starts its checkout by itself and draws Express checkout right under the Checkout button, with
  no second tap and no Back button; the wallets follow the bag in view and are never torn down
  while one is paying, up to the order or the end of the wait for it.
- **Ask Lune: "Show more" at the end of the carousel, "My bag" under it.** The carousel's last
  card loads the next page into the same rail, which stays where the shopper is and survives a
  reload; the button under the rail reads "My bag (N items)" and opens the bag. "More" is gone.
- **A Content-Security-Policy on every app.** The three apps, their APIs and the landing page
  send one, built from Adyen's recommended configuration: scripts, styles and fonts from listed
  hosts, frames, images, connections and form posts left open for 3D Secure and the wallets
  (ADR-035, which supersedes ADR-005).
- **Agentic: Apple Pay and Google Pay share one row, PayPal has its own**, in the chat and on the
  bag page; a wallet alone on its row takes the whole row.

## [0.31.1] - 2026-12-05

- **Next.js 16.5.0 and Eden 1.4.10.** The three apps move from Next.js 16.4.6 to 16.5.0, three
  days after its release: its packages sit in `minimumReleaseAgeExcludes` until 2026-12-09. A
  self-hosted Next server now compresses what the route handlers answer, so every API response
  travels gzip-compressed (the agentic catalogue: 28,879 bytes down to 3,395); the Ask panel's
  streamed answer still arrives piece by piece. Eden 1.4.10 exists only under its new npm name,
  so the catalog, the manifests and the two imports say `@elysia/eden`. `next dev` no longer
  writes its upgrade reminders into an `AGENTS.md` (`experimental.agentUpgrade: false`). `sharp`
  left `bun.lock`: the version Next 16.5 asks for was under the week rule, and no app uses
  `next/image`. The four Pi entries left `minimumReleaseAgeExcludes`.

## [0.31.0] - 2026-12-04

- **The agentic store no longer asks Adyen for a session's result.** `GET /sessions/{id}` is gone,
  with the store's `POST /api/checkouts/:id/session-result` route. The payment form, the express
  wallets and the card-save form show what Adyen Web tells them (`onPaymentCompleted`,
  `onPaymentFailed`) and report nothing to the store; a refused card is tried again in the same
  form. The HMAC-valid `AUTHORISATION` webhook alone places the order, so the order page opens a
  moment after "Adyen accepted the payment", and the return from Adyen's hosted page only
  redirects. A page waits for that order for 16 minutes at most, then says the payment is
  unconfirmed. A local run places no order for these payments until the webhook is replayed.

## [0.30.0] - 2026-12-04

- **The agentic store's Docs: the 5 journeys.** One short page each for the classic store, Ask
  Lune, WebMCP (with a capture of ChatGPT's sign-in sheet over the store), the MCP app (Code
  Mode and the widgets in ChatGPT included) and Poppy (with who uses it today). Each page is an
  introduction, a diagram, a summary and a few notes. The overview lists each journey's driver,
  sign-in and payment. The glossary, the ten-minute demo and the plugin ZIP download are gone
  from the Docs. `/docs/ucp`, `/docs/code-mode` and `/docs/chatgpt` now open `/docs/mcp`, and
  `/docs/adyen` opens `/docs/store`. The UCP profile's `saved_card` handler points its `spec`
  at `/docs/mcp#saved-card-handler`.
- **A new README.** The live address first, the three playgrounds with their links, the agentic
  store's 5 journeys in one table, then how to run, check and deploy the code.
- **"Adyen Sandbox" on the pages.** The agentic store's Docs, legal page, account page and the
  README's front lines say Adyen Sandbox for Adyen's TEST environment. Nothing else changed: the
  same TEST endpoints and keys.

## [0.29.0] - 2026-12-04

- **What you paid for leaves your bag, and nothing else does.** After an order is confirmed,
  its own pieces leave the bag, on the site, in your account and in the cart an assistant
  holds, whichever page took the payment (Adyen's hosted page included) and even if you never
  come back to the chat. A piece or units you added while paying stay, and so does a piece you
  removed and added again. A payment that fails or waits takes nothing out. Migration: an
  assistant no longer removes the paid lines itself; pieces left over from an order made
  before this release are removed by hand.
- **Starting a checkout no longer brings an old one back.** `begin_checkout` without a
  `checkout_id` starts from the bag: signed out it answers the three choices (sign in, create
  an account, guest), each with the call it leads to (`actions`), and never an earlier
  checkout. A finished checkout is read by its id and is never reused.
- **Two bags after signing in, for an assistant too.** The page's `view_cart` shows the same
  question as the store's modal (`cart_resolution`), and the new page tool `resolve_cart`
  applies your answer: keep both, or keep only this bag. No checkout or payment starts while
  the question waits.
- **Saved places.** An account's checkout lists the store's saved places
  (`list_saved_addresses`, no street in the list) and ships to the one you choose by its id
  (`set_checkout_destination` with `address_id`). None is chosen for you, a pickup point asks
  for none, and an address typed for one delivery is not saved.
- **The welcome offer in the conversation.** The checkout's view says where the offer stands
  (`welcome_offer.status`: applied, available, not eligible, or for an account only), and
  `apply_welcome_offer` asks for it: 5 % off and the season's tote on an account's first
  order, as on the checkout page. The rule itself did not change. If the offer is lost before
  the payment, the new total comes back first and no link is made.
- Three new tools: `resolve_cart` (the store's pages), `list_saved_addresses` and
  `apply_welcome_offer` (pages and the remote MCP: 17 page tools, 25 on `/mcp`). A connector
  that cached the tool list refreshes it.

## [0.28.0] - 2026-12-04

- **Check out in the conversation, the same way in both channels.** The remote MCP server (the
  ChatGPT plugin) and the page's WebMCP tools now share one set of checkout steps:
  `begin_checkout` (the assistant asks once: sign in, create an account, or continue as a
  guest), `set_checkout_contact`, `list_delivery_options`, `select_delivery_option`,
  `set_checkout_destination`, `prepare_payment` and `get_checkout_status`, plus `start_sign_in`
  and `start_sign_up`, which open the store's own pages. A guest can always go on without an
  account. `prepare_payment` charges nothing: it freezes the total you confirmed and answers a
  link to Adyen's hosted payment page (valid 20 minutes), which works in any browser. An order
  exists only when Adyen confirms the payment; coming back from the page proves nothing.
- No tool takes a password, a code or card data, and what you type (contact, address) is read
  back masked and kept out of the logs.
- The checkout page names the address you gave your assistant (its town, unless you are signed
  in to the account that owns the checkout) instead of the demo's home address, and paying in
  the page's own form ships there too.
- Adyen's hosted payment page no longer asks for a billing address: the store sends the address
  the order goes to. When you are signed in, the page offers "Save for my next payment".
- The store's own payment form asks Adyen for 3-D Secure redirects by `GET` in both directions,
  which in-app browsers handle where a POST fails.
- **Retired: `network_token`.** An agent can no longer bring its own card. Migration: a client
  that still sends a `network_token` instrument to `complete_checkout` gets `400
  network_token_retired`; nothing is charged, the checkout is unchanged, and no saved card is
  used in its place. The schema at `/ucp/v1/handlers/network_token.json` answers `410`. Use the
  checkout steps above, or complete with no instrument and let the shopper pay at
  `continue_url`. Paying with the account's saved card (`saved_card`) is unchanged.
- A host that caches the tool list (ChatGPT) must refresh the connector's tools to see the new
  ones.

## [0.27.6] - 2026-12-03

- Your bag now follows your account. Sign in and the bag you made as a guest stays; if your
  account already kept pieces from an earlier visit, the store asks once whether to keep both or
  only the new bag ("You already have a bag": **Keep both** or **Keep only this bag**; closing
  keeps both). Afterwards every change is saved to the account, so another browser signed in to
  it opens on the same bag, and a paid order empties it. Signing out leaves the bag in the
  browser. The question never interrupts a payment or a sign-in: it waits for the next page.
- A paid order empties the account's bag also when its confirmation page is opened or
  reloaded after the payment: the paid pieces no longer come back from the account.

## [0.27.5] - 2026-12-03

- An assistant that browses the site itself (WebMCP, no plugin) can now open the sign-in for you:
  a sixth tool, `start_sign_in`, opens the store's own sign-in page in the same tab and returns to
  the page you were on. You sign in on the page or in the secure sheet your assistant shows; no
  tool takes a password or a code. `view_cart` and a started checkout say whether you are signed
  in; `start_checkout` with `account: true` while signed out answers `sign_in_required` and makes
  nothing. Browsing, the cart and a guest checkout never ask for a sign-in.
- A sign-in sent back to a checkout that is unknown, cancelled or expired returns to the bag.

## [0.27.4] - 2026-12-03

- A checkout your signed-in assistant made, opened on the site in a browser that is not signed
  in (ChatGPT's webview), no longer answers "We could not find this checkout" when you change
  the delivery: the page says the checkout is on an account and offers Sign in, which brings you
  back to it. The link itself carries no sign-in.
- The Personal Shopper is not drawn on the sign-in and sign-up pages.

## [0.27.3] - 2026-12-03

- The sign-in an assistant opens (ChatGPT's "Connect") is one quiet card: no store header, bar
  or footer around it, the password note under its field, and a consent card with the store's
  and the agent's marks, one list of permissions and Allow over Deny. Terms and Privacy stay
  under the card.

## [0.27.2] - 2026-12-03

- `get_order` and `get_profile` list `noauth` beside `oauth2` in `tools/list`, so that ChatGPT
  sends the call and reads the store's request to sign in. While they listed `oauth2` alone,
  ChatGPT stopped the call itself ("Connect this app with OAuth to use this action.") and the
  store's challenge, which opens the sign-in step, was never read. Both still refuse a caller
  with no token. Not yet seen in ChatGPT itself.
- `get_profile` publishes OpenAI's profile schema as its `outputSchema`, word for word.

## [0.27.1] - 2026-12-03

- The agentic store's header is in three parts: the wordmark, the departments and the Developers
  menu in the window's centre, and on the right Ask Lune as the only framed button, then the
  theme, Sign in and the bag as quiet controls (the bag is an icon with its count as a badge, the
  menu an icon below 1280 px).
- Nothing snaps on the agentic store: folds open and close over their height, header menus drop
  in, the docked Personal Shopper slides in while the page makes room, the payment form and the
  express wallets hold their place with a pulsing block while they load, and a page slow to come
  runs a thin bar under the header. Still under reduced motion.
- An agent's payment resent after its budget was approved again gives its reservation back when
  refused: the count follows the time the reservation was taken, not the first attempt's.
- The skip link shows above the docked seasonal bar.
- The agentic store's header row sits on the page's own column, so the wordmark and the bag line
  up with the content; Sign in is a person icon.
- Product cards share one rhythm (name, a line about it, price, swatches), so a grid's cards are
  all the same height.
- The footer is laid out again: the brand, then Shop, Help and Developers on the page's column,
  then the copyright. Its sandbox line is gone; the notice stays on `/legal`.
- In the Personal Shopper, Express payment shows its wallets inside the bag's card, one a row
  and alike, and the card's two buttons leave while they show. The chat no longer shows a
  delivery line: the wallet's sheet asks it, and the checkout page has every choice. Everywhere
  the wallets show, one stands on each row and a keyboard's focus rings its row.
- Lune follows an expert shopper's method (reads the need, searches again, checks stock before a
  size, recommends at most three with a favourite, completes the look, does a whole errand in
  one turn), and its voice passes the whole need on.

## [0.27.0] - 2026-12-03

- The agentic store's MCP server serves a guest (ADR-031): ChatGPT, or any MCP client, connects
  to `/mcp`, lists the tools, searches, fills a bag and gets a checkout with no sign-in. A cart
  made without a token is gone a day after its last change, and a guest's idempotency key is
  honoured only as a UUID. `/mcp/code` keeps its sign-in.
- Each MCP tool says who may call it (`securitySchemes`, at the top level and in `_meta`), and a
  call that needs an account or a scope is refused in the shape its caller can act on: a tool
  error carrying `_meta["mcp/www_authenticate"]` for a host that speaks ChatGPT's contract, HTTP
  401 or 403 for any other. An invalid token stays HTTP 401 for everyone.
- Paying with a saved card asks for the account at that step: `complete_checkout` naming the
  `saved_card` handler with no token answers `identity_required` (401), and with a token without
  `ucp:pay` `insufficient_scope` (403), where both answered `unknown_instrument` (400).
- New MCP tool `get_profile`: the signed-in account's opaque id, name and email, for a host that
  links several accounts.
- One agent per account: a consent for a client that already acts for the account adds its
  scopes to the same grant instead of making a second one, and the budget approved then is what
  the agent may spend from then on: its count starts again, and a payment started before it no
  longer moves it.
- Once an account took a checkout made without a token on the site, a caller with no token only
  reads it; once the account's agent paid or tried to, it no longer finds it.
- The plugin declares `mixed` access, and its texts, the stylist skill and `/docs/mcp` and
  `/docs/chatgpt` say the same: shop first, sign in when a tool asks, pay on the store or with
  a saved card.
- The Personal Shopper is called Lune. Docked on a wide screen it is a card under the seasonal
  bar and the header, which keep the whole window; its header shows its name and the budget
  only, and its + asks before it starts a new conversation.

## [0.26.3] - 2026-12-03

- PayPal's express lightbox now shows the shopper's PayPal address and, for an order that ships,
  standard or express delivery at the store's own prices (Adyen's PayPal express guide): each
  change goes through the store, which sends Adyen the PayPal order's amount and delivery methods
  (`POST /api/checkouts/:id/express-paypal`, Adyen's `/paypal/updateOrder`). An address outside
  Europe is refused in the lightbox, and the approved order's address ships the order.
- A guest's PayPal express payment no longer stops with "this wallet did not share a phone":
  PayPal shares a phone only when the merchant's PayPal account asks for one, so its claim alone
  is taken with the email and the name. Every other wallet and the checkout page still ask it.

## [0.26.2] - 2026-12-03

- Google Pay's sheet now asks where the order goes and lets the shopper choose standard or
  express delivery, each at the store's own fee and total (Adyen's Google Pay express guide):
  the express session starts not payable and the store makes it payable once, at its own final
  amount, just before the wallet submits (`POST /api/checkouts/:id/express-payable`).
- A wallet's delivery address may be anywhere in Europe (the EU, Iceland, Liechtenstein, Monaco,
  Norway, Switzerland, the United Kingdom), no longer France alone: Google Pay's TEST profiles
  hold no French address, so nothing could be chosen. Apple Pay follows the same list.
- The bag page no longer shows "Your bag is empty" for a moment after an express payment: it
  says "Payment confirmed" until the order's page opens.
- `.env.example` of the agentic store: the Ask agent's example models and efforts (owner's
  values).

## [0.26.1] - 2026-12-03

- The express wallets show their mark alone, without "Buy with": in the bag page's new box,
  Google Pay's worded button was wider than its half of the row and ran under Apple Pay's
  wherever both are offered.

## [0.26.0] - 2026-12-03

- The agentic store's Back Office sits behind the console's password: its page shows the
  console's sign-in form and its API answers nothing without that sign-in, and one sign-in
  opens both the console and the Back Office. Without a console password it does not exist.

- A guest checkout no longer gives its contact back in full: whoever holds its link reads the
  email, name and phone masked (`a•••@example.com`, `A•••`, `•••78`); the store keeps them whole
  for the order and the receipt. An account that takes a guest's cart or checkout, on the site
  or through its agent, brings its own contact (the guest's stays only when its email is that
  account's, and a signed-in viewer who sets their email on a checkout no account holds sets it
  alone, without the name or phone left there); over UCP and MCP a cart or checkout made without
  a token answers its buyer only to the request that set it, and one an account took is out of
  another account's agent's reach.

- Apple Pay on the agentic store's express payment asks the delivery address in its sheet
  (France only, said in the sheet and checked again by the store), unless the order goes to a
  pickup point. The order page shows "Delivered to"; the whole address shows to the order's
  own signed-in account only, and the Back Office never shows its street.

- The agentic store's bag, on its page and in the chat, leads with Checkout, then "OR" and
  "Express payment": Google Pay at the left and Apple Pay at the right, PayPal under them. On
  the bag page the wallets sit in a rounded box of their own under a centred title, a step
  smaller than Checkout, and the notes under the two actions are gone.

- Express checkout on the agentic store: a wallet refused because the welcome offer no longer
  applies is drawn again at the new total at once, as it already was after a changed bag, and
  in both cases the total shown beside the wallets (the bag page's summary, the chat's bag) is
  read again from the store.

## [0.25.0] - 2026-12-02

- The agentic store's Personal Shopper shows the bag filled on the site: its Bag tab counts the
  site's pieces and opens them, where it said "Your bag is empty" until the chat had a cart of
  its own.
- Express checkout on the agentic store no longer fails with "Your bag changed while you were
  paying" on an untouched bag: wallets drawn at once share one payment session, and a wallet
  refused for an outdated one is drawn again.

- Express checkout on the agentic store, after its reviews: a wallet claims the checkout only
  once it has authorised, in one step with the contact it shares, so a wallet that stops (no
  phone from PayPal, a closed sheet) never blocks "Use the checkout instead", its own reason
  stays on screen, and a payment the store refuses leaves no contact behind; the bag page shows
  the total its wallets charge, with the delivery already chosen on the checkout page; the
  chat's wallets are drawn again when the bag changes and close with a new conversation.

- An agent that opens the agentic store's site is told to try the page's WebMCP tools first: one
  sentence ends the `/mcp` and `/mcp/code` instructions and sits in the plugin's skill and on
  `/docs/webmcp`, and a tool result that sends the shopper to the site carries a short hint
  beside its unchanged body. The pages tell a browser that waits for late tools when theirs are
  registered, and `start_checkout` no longer sends a made-up email (owner, 2026-12-02).

- The agentic store's bag page pays at once: its summary shows Apple Pay, Google Pay and PayPal
  as "Express checkout", then "OR" and Checkout. The checkout page opens its contact modal by
  itself for a guest who still owes an email, or a name and a phone (owner, 2026-12-02).

- The Personal Shopper's chat no longer opens a payment sheet in the middle: its bag offers
  "Express checkout", "OR" and "Continue to checkout". Express draws Apple Pay, Google Pay and
  PayPal in the chat (Adyen Web components on a Sessions payment that lists those three alone)
  with a Back button, and takes the buyer's email, name and phone from the wallet; a wallet that
  shares less pays nothing. Continue opens the checkout page with every method (owner, 2026-12-02).

- A guest on the agentic store gives a first name, a last name and a phone number before paying:
  "Pay as guest" asks for them, the store keeps them on the checkout, its order and a guest
  record, refuses a guest's payment form without them, and the Back Office shows a name as its
  initial and a phone as its last two digits (owner, 2026-12-02).
- The agentic store's bag survives the checkout: Checkout no longer empties it, so Back shows it
  again; it empties once its order is paid, and a second Checkout reuses the same open checkout.
  The page's WebMCP `start_checkout` keeps the cart the same way (owner, 2026-12-02).

## [0.24.3] - 2026-12-01

- TypeScript 7.0.2, Biome 2.6.8, `jose` 6.2.18 and Pi 1.7.0; the apps' shared dependencies now have
  their versions once, in the root `package.json`'s Bun catalog (owner, 2026-12-01).

## [0.24.2] - 2026-12-01

- Move `cross-spawn` to 7.1.2 for GHSA-ghv9-86vm-4v8m, which turned `main`'s dependency scan red, and
  the toolchain to Bun 1.4.5, Elysia 1.4.32, Tailwind 4.3.5 and `@types/bun` 1.4.5 (2026-12-01).

## [0.24.1] - 2026-12-01

- In Firefox, the agentic chat's carousel cards no longer stretch every row with empty space (a
  loaded picture's own height was spread over the card); the colours, the sizes and Add to bag
  each stand a little apart from the row above (owner, 2026-12-01).

## [0.24.0] - 2026-11-30

- The agentic store's chat carousel is tidier (owner, 2026-11-30): a piece's colours and its sizes
  each sit on one line the shopper swipes sideways, which keeps its place after a tap; "More" sits
  in the middle under the cards with the count at the right; the store's own chat no longer shows
  a TEST badge beside "Atelier Velune" (another host still does). Enlarged on a large screen, the
  chat grows to 1024 px from 1280 px and 1152 px from 1536 px, so the carousel shows more cards,
  while its text keeps a readable line. A card's price sits at the right of its row.
- Paying in the agentic store's chat is one sheet from the bag to the confirmation (owner,
  2026-11-30): the bag's "Checkout · €X" opens it at once, a guest's email, sign-in or new account
  is its first step, Contact, instead of two modals, and Delivery, Payment and Confirmed follow
  without closing it. The title "Checkout · €X", the close button and the steps stay in view while
  it scrolls; the bag sits folded at the top of Delivery and Payment with its pictures, pieces and
  total; Drop-in is drawn flat inside the sheet; the confirmation says "Arrives by" a working day,
  shows the lines, the delivery and the total, and offers Continue shopping and View the order.
  Every action in the chat, the bag included in any host, now wears the store's black (its light
  ink in dark mode); amounts sit at the right, and the bag reads "Delivery" and "Free".

## [0.23.0] - 2026-11-30

- The agentic store's Personal Shopper, typed or by voice, now takes the delivery in hand: it
  says the store's options with their fees, sets standard, express or a pickup point at one of the
  store's own places when the shopper asks, and the bag in the chat shows the new total. Asked to
  pay, it opens the chat's checkout sheet at Delivery or at Payment, after the receipt email form
  when the checkout has no email, and the shopper pays there themselves; an open sheet follows a
  delivery the shopper changed by voice, and asking again never reloads it under a card being
  typed. A signed-in shopper's sheet opens on the account's email. It never asks for or writes a
  street address, and only acts on a checkout the conversation showed, through the same five
  checks as any message. The voice guides the shopper one step at a time (piece, size, bag,
  delivery, payment), repeats the delivery it set with the new total, and says the card is typed
  in the sheet, never spoken.

## [0.22.0] - 2026-11-30

- The agentic store's Personal Shopper pays in one checkout sheet above the chat: Delivery (method,
  address or pickup point, the total with its fee), then Payment (the Test cards fold, as on the
  checkout page, then Drop-in), then Confirmed ("Payment confirmed", amount, order, delivery,
  receipt email). On a phone, the sheet and the email form rise from the bottom of the screen, so
  they never sit under the address bar. The chat's bag then leads with "Payment confirmed" and
  the amount paid instead of "Paid on Adyen TEST. Order …", and keeps it after a reload, with the
  site's bag left empty. Changing the delivery in the sheet no longer reloads the checkout page
  underneath and closes it. The Personal Shopper no longer tells a guest that paying in the chat
  is impossible.
- On an iPhone, the Personal Shopper rises above the keyboard: its header and message field stay
  in view, the page no longer shows under it, and the conversation stays at its latest message.
  On a phone the chat reads like a messaging app: its latest message sits just above the message
  field, opening the chat shows it, and a carousel that comes with an answer shows in full.
  Scrolling the open chat no longer scrolls the page behind it, and the page stays where it was
  after the keyboard closes, with Safari's address bar at the top or at the bottom.
  Back on Delivery after a bag change, the sheet shows the new total. Sale prices on product cards
  no longer push a phone's page sideways.
- The cards in the chat's carousel line up row by row: title, composition, price, colours, sizes
  and buttons start at the same height in every card, whatever the others hold. Adding a piece to
  the bag keeps the carousel where it was, so the card just tapped stays in view.

## [0.21.0] - 2026-11-30

- The agentic store's Personal Shopper lets a guest pay: once the checkout has an email, Pay opens
  Drop-in above the chat, where it used to reopen the email form and then refuse the email it
  already had; an account with no saved card pays there too. The email form goes straight on to
  Drop-in, the "Ask" buttons send their question at once, a tap that changes the card's height
  scrolls the chat to its end and a shorter view eases down, "Added to bag" shows on the button
  tapped, the chat is 520 px wide from 1280 px, the modals sit on frosted dark glass and no longer
  carry the TEST line.
- The agentic store follows the season: in winter its home page asks "Help me pick an outfit for a
  winter evening", shows "The winter edit" and turns its hero and pieces each day, the shop's Ask
  chips and the Personal Shopper know today's date and season. Twelve winter pieces join (42 in
  all: an overcoat, cashmere, flannel, suede, silk velvet, satin), and each product shows its
  composition with percentages and its care under the description, on its page, in the chat's
  cards and to agents over UCP.

## [0.20.0] - 2026-11-29

- On a phone the digital footer is one sober block on the text's edge: a hairline, the links with
  "Hide ambience" closing their row (on a row of its own under 380 px), then the Sandbox pill and
  the versions. Its focus order follows the screen at every width.
- The digital front page's boarding pass reads "Check-in here" and "Onboarding", prints its number
  small under its barcode and keeps its name in the top left corner; a small airliner keeps flying
  an arc from TEST to LIVE, drawing the line it has flown, and LIVE lights up as it lands, until
  "Hide ambience" (reduced motion never shows it, and it waits for the page's script, which can
  stop it). On a phone the
  Implementation page loses its
  holes: each tip is as tall as its words, links stand one per line, the drawings sit above their
  titles, and the bar under the header stays clear until it pins, then turns to glass. It pins
  only once the page's script runs, so a page whose script failed keeps it off the tips.

## [0.19.0] - 2026-11-29

- The digital and styling playgrounds show the season behind their pages, a month ahead of the
  calendar like the agentic store (ADR-029): snow, petals, warm motes or leaves, a few slow
  particles under the content. "Hide ambience" in the footer of every page stops it, the styling
  playground's disclaimer included; reduced motion never shows it, and `?season=` previews one.
  The apps' calendars are held together by a test.
- The digital playground has one header on every page, the front page included: a centred glass
  capsule with Home, Wiki, Implementation and Styling & CSS (the styling playground, in a new
  tab), then a theme button and settings. The theme button turns through auto (your system's
  theme), light and dark. On a phone the sections fold into a menu named after the page you are
  on. The wiki pages lose their "Wiki" title and their two tabs, and the Back Office is reached
  from the front page.
- The environment pill of the digital and styling playgrounds reads "Sandbox".
- The digital front page opens on the wiki's boarding pass (ADR-028), named after the season
  ("Winter boarding pass"), with "The Guide" and "Implementation tips". The paper feeds out of a
  slot, a plane takes off and the two boards turn to TEST and LIVE; reduced motion shows it still.
- The digital wiki's second page is "Implementation tips" (ADR-027): ten short tips, from Adyen's
  GitHub to its MCP server, that scroll past a rail counting from 01 to 10 beside an upright
  progress line. A tip is a title and, when the title does not say it all, a short paragraph; tip
  02's four ideas flip in one line, with a pause button, tips 04 and 08 have a small drawing in
  their corner, and longer detail opens on request. The owner's note follows, signed after its
  quote, then a bonus with the `POST /sessions` and `POST /payments` bodies this
  playground builds, opened on request, and a line on `deliverAt` for travel and reservations. A
  glass arrow at the end leads back to the top. Tip 10's title is typed out behind a prompt, a
  soft green light follows a mouse over the page, and now and then a faint shooting star crosses
  behind the text ("Hide ambience" stops it too). The payment story and the technical notes are
  gone; `/wiki/payments` and `/wiki/technical` redirect to `/wiki/tips`. The page opens with the
  first tip near the middle of the window, the best-practices tip also links to the styling
  playground, and pausing tip 02 always leaves one of its lines on screen.
- The digital playground opens in the dark theme for a new visitor, whatever the system prefers.
  A choice already stored in the browser is kept, and the header's theme button still changes it.
  The styling playground still follows the system.
- The guide's "Where to go next" is four links: Adyen's two pages on
  building an integration, the Test Cards Chrome extension and the tips.
- The inline theme script is one of three fixed texts chosen by the app, so nothing a caller
  passes can become script text and CI's static scan accepts it.

## [0.18.0] - 2026-11-28

- Saved cards are each visitor's own (ADR-026). Digital and styling used one shopper reference for
  every visitor, renewed each week, so a card one visitor saved was offered to the next. The
  server now derives the reference from the visitor's session cookie, which lasts 30 days: you see
  and charge only the cards you saved, for 30 days at most, on New payment, in the Sessions and
  Advanced checkouts, in the wiki's guide (which now shows the reference in its request and lists
  your saved card above the card form) and in MIT, whose shopper reference field is gone. A
  payment link names no shopper. Cards saved before this change are no longer listed.

- Digital wiki, rebuilt as three pages (ADR-025). The Guide is a live demo: you read the main
  fields of the `/sessions` request, with the merchant account of the profile in use, start a real
  TEST session (France, €42.00, cards only), pay with Adyen's test card for the result you choose
  (Authorised, 3D Secure, Refused), and a coach ticks five steps as the real API call, Adyen Web
  callbacks and webhook arrive in the inspector, which runs across the page under the two panes.
  The panes open at the card form's height, so the page keeps its length when the session starts;
  the five steps fill their pane, and "Start a session" is a pill with a play mark under the
  request, above a "Did you know?" receipt of Adyen's own figures (adyen.com, 2026-11-28). The
  page arrives with a short entrance, off under reduced motion. The guide has
  no page title, pane headers or Back Office button on its result; "Wiki" over the tabs is larger.
  "Where to go next" adds Adyen's Test Cards extension on the Chrome Web Store. In the light
  theme the steps and the request are white with green accents, navy in the dark one; each step's
  side sits right after its name.
  Each step is a name, the side that runs it (Front-end or Back-end) and a sentence or two.
  Payment story follows one €42.00 order from the browser to your server, Adyen and your account,
  with an Immediate/Manual capture switch and the methods that capture at once by design, read
  from the capability table. Technical notes keep a few plain lines per topic and link to Adyen's
  docs. UI work now follows the Apple HIG, Chrome's Modern Web Guidance, GSAP and humanizer by
  default.
- Technical notes: the callbacks note said encrypted fields and `sessionData` were removed
  before storage. They are kept, as TEST debug data; API keys, passwords and authorisation
  headers are what is redacted.
- Inspector on a phone: the filters and the tools stay inside the panel.
- Digital card forms ask for the name on the card first, above the card number.
- Digital Settings: "Add your own TEST credentials" is a full-width button, the note on how they
  are stored says in bold that only this browser can open them, and the hints read more plainly.
- Settings (digital, styling): your own TEST credentials are sealed under a key with two halves,
  the server's and one only your browser holds in an HttpOnly cookie, so the database and the
  server's settings together cannot open them (ADR-024). Only that browser lists, uses or deletes
  the profile; every other browser keeps the default, now called Standard. A profile needs an
  alias (a pseudonym), a merchant account, an API key, a TEST client key and the webhook HMAC key;
  its webhooks are verified and applied when its browser next opens the order. Settings recommends
  OAuth 2.0 for webhooks in production. Profiles saved before are removed at the next start: add
  them again; orders made under them keep their last state.
- Digital `/result`: a Sessions redirect (iDEAL, Klarna, a 3DS redirect) is completed by Adyen Web,
  as Adyen's Sessions guide says: `AdyenCheckout` from the return's `sessionId`, then
  `submitDetails` with the `redirectResult`; the server no longer calls `/payments/details` for it
  (409 for a Sessions order) and the order follows its webhook. Advanced keeps `/payments/details`
  (ADR-023). A reload of `/result` shows Adyen Web's answer again, never an older refusal of the
  same order.
- Digital workbench: after a failed payment the result card has one button. "Try again" stays on
  the order (same session, or the server's renewal after five refusals); "Start a new checkout"
  appears only once the session expired or the server refused a renewal. Only an `onPaymentFailed`
  with `resultCode` `Refused` counts toward the five.
- Digital inspector: `onActionHandled` is recorded for Sessions and Advanced, like `beforeSubmit`.

## [0.17.0] - 2026-11-28

- Digital, 3DS challenge: in the dark theme the issuer's challenge page sits on a white panel, where
  its dark text was unreadable on the dark checkout card; on a phone it fits the card's width
  instead of cutting off the OK button.

## [0.16.0] - 2026-11-28

- Page width on large screens, all three apps: the content stays in one centred column, 1140 px at
  most (1240 px for Digital's checkout beside its inspector, 1440 px for the Styling workbench),
  with side margins that grow with the window; the header, the page and the footer share its edges
  (the store's header row keeps 1240 px for its departments). From the UI policy's new page width
  rule (Apple HIG layout, WCAG 1.4.8); phones are unchanged.

## [0.15.0] - 2026-11-27

- Digital Sessions: after five refusals or a `14_0422`, "Try again" no longer creates a new order
  from the browser's count. It asks `POST /api/digital/orders/:id/sessions`, and the server opens a
  new session on the same order only once five HMAC-valid refused AUTHORISATION webhooks name the
  current session's `checkoutSessionId`; until then the result card waits ("n/5"), and after 60 s
  it stops with the reason, never with a session (ADR-022).
- Digital `/result`: a redirect payment (iDEAL, Klarna, a 3DS redirect) on an order that already
  holds refused attempts is now submitted to `/payments/details`; only a reload of the same
  `redirectResult` answers with the stored outcome.

## [0.14.0] - 2026-11-27

- The Personal Shopper sells like an upbeat boutique salesperson and never talks about itself:
  a personal or off-topic question, the guard's off-topic verdict and an injection all get the
  store's one line ("I'm your Atelier Velune Personal Shopper: ..."); agent version `ask-6`.
- In the chat's collection, Add to bag keeps the collection in view: the card turns into a
  `−` count `+` stepper with a brief "Added to bag" drawn once and never replayed, and the Bag tab
  shows a round count that bumps and counts only a bag still open; the chat card's views slide
  in. Each page of the store fades in with a short rise, and a product's picture fades on a colour
  change (none under reduced motion).

## [0.13.0] - 2026-11-27

- The Personal Shopper's checkout stays in the chat (ADR-021): its card leads with one action (Pay,
  Pay in chat, Raise budget, Allow, Save a card, or a new account), each opening an overlay above
  the chat (the Pay email modal, a Drop-in card save, a budget to allow or raise, the chat-pay
  confirmation, which then sends the same payment again), and "Continue on website checkout" comes
  last. Every overlay is held to the top of the visual viewport on a phone, so the iOS keyboard no
  longer covers it. The sheet opens at 88 % (96 % enlarged) with only the composer in its footer,
  the closing time and "€X left" in its header, aligned product cards, and a restrained glass on
  the header, menus, panel and overlays.
- The Personal Shopper's account grant is durable (ADR-021): a new conversation, a sign-in or a
  deploy resumes the account's one active Atelier Velune Ask grant with a token minted for it, a
  normal end keeps it and only a lock (any path, also after a restart) or Disconnect ends it;
  connecting again reuses it. Paying in
  the chat with a saved card needs a password or passkey proof under 60 minutes old
  (`POST /api/ask/confirm-pay`, 401 `step_up_required` otherwise; the agent hears
  `autonomous pay: no`), and the session view adds `cardCount`, `grant`, `stepUpRequired` and
  `webauthn`.
- The agentic checkout waits for an email in step 1: a guest reads "Add your email to continue"
  with one primary button, and Delivery and Payment stay locked until the checkout has an email.
  Once Adyen answers with an order, the page opens `/orders/:id` at the top instead of keeping the
  payment form's scroll on a shorter page (the owner's iPhone Safari report).

## [0.12.0] - 2026-11-27

- Æion Template 4.1.1 (from 4.0.3): a 300k handover notice, reads open during closure, a
  `work/current.md`-only fast-forward of `develop` pushes without a review, handover pruning and
  staleness, and hook fixes; the playground's README, its Bun `knowledge-check` and its AGENTS.md
  wording stay, and the template docs it edited take only the facts 4.1.1 changed.
- The agentic footer's store links open without a full page load and its brand link is a 44 px
  target; Drop-in's colours and its card fields read the store's tokens instead of copies.
- The agentic Drop-in reads its card brands from the session, which names the card brands
  (Cartes Bancaires, Visa, Mastercard, Amex, Discover, Diners, UnionPay) instead of `scheme`, for
  the card save too, always shows saved cards, and sets
  `autoFocus`, `keypadFix` and `disableIOSArrowKeys` for iOS Safari.
- The agentic store's footer is redone: brand, departments and developer links, then one line
  ("A fictional store on Adyen TEST, a sandbox for demos and play.") and the terms; the protocol
  versions and the repeated "no real money moves" lines are gone, Cartes Bancaires leads the card
  brands, and Drop-in drops its "All fields are required" line.
- The agentic home's band for humans and agents drops its title and opens on the three ways to
  shop.
- The agentic checkout's Drop-in asks first for the name on the card (optional), and the folded "Test
  cards" list sits above it, with the 3-D Secure TEST password instead of the docs link; the
  "Pay on Adyen TEST" label above the form is gone.
- The agentic store's Drop-in lists the store's methods (Visa, Mastercard, Cartes Bancaires,
  American Express, Apple Pay, Google Pay, Klarna, PayPal, Wero, MB WAY, Bizum, Pix; Adyen shows
  those the account offers for France in euros), puts Apple Pay and Google Pay above the list as
  express buttons, carries one order line so Klarna can show, asks an account before keeping a card,
  and wears the store's colours in both themes, following the header's theme switch until Adyen
  answers a payment.
- An agent's network token is no longer sent to `/cardDetails` when its checkout carries another
  account's welcome offer, since that payment is refused anyway.

## [0.11.0] - 2026-11-27

- The agentic store's welcome offer is checked again at the payment form's last step, so a form
  opened before another checkout of the account was paid reloads at the full price instead of
  paying with the offer, and an agent pays with it only on the account's own grant (any other
  agent is refused and the offer stays). Once an account claims an agent's checkout, its email and
  name reach no agent without that account's grant. The email check stays outside the playground's
  basic auth, so a guest on a public checkout can still pay. The Pay email modal keeps Escape and
  Tab working after a refused sign-in.
- The Personal Shopper's widget says a missing email once, "Add your email to continue to
  payment" beside its Pay, without a red line above repeating it.
- The agentic store's backdrops (the Pay email modal, the shop's filters sheet, the Personal
  Shopper's sheet) darken the page in dark mode too, through a scrim colour that stays black there.
- The agentic store's header: Sign in (or the account's initial) shows on every width and leaves
  the Menu, the header stays on one line on a phone and beside the docked Personal Shopper, and
  its menus sit above the minimised Personal Shopper (opening the Personal Shopper closes them; a
  menu opened on a phone minimises it). An open product page fold no longer widens the page, and
  a shop card says "1 colour" and its swatches show and open each colour.
- The Personal Shopper's widget on the agentic store: cards are as tall as their content and each
  has "View product details" (below 1024 px the panel steps aside and the page opens in place); a
  bag without an email reads "Add your email to continue to payment" and its Pay opens the Pay
  email modal over the panel (a signed-in shopper's checkout joins the account at once), which
  replaces the receipt block; the welcome offer shows as a discount row and a tote line with no
  stepper; the widget's first cart joins the site's bag instead of replacing it; the widget follows
  the header's theme switch at once; delivery folds into one line with Edit.
- The agentic store's Pay asks for the email in one modal, "Add your email address": an email
  with an account signs in there (password or passkey) and the checkout becomes the account's; a
  new email can create an account with 5 % off and the seasonal tote, or pay as a guest. The
  checkout's summary, the order page and the account's orders show the offer, a signed-in first
  order applies it in one tap, `/sign-up` with a taken email offers "Sign in as", and an autofilled
  field stays readable in dark mode.
- The agentic store's server side of the Pay email step and the welcome offer.
  `POST /api/session/check-email` answers only `{ "exists": boolean }`, to the store's own pages
  with `X-Velune-Check: 1`, 15 times per address per 15 minutes, never faster than 45 ms, with the
  email masked in the trace. `POST /api/checkouts/:id/claim` (and `/api/ask/checkout-claim` for
  the Personal Shopper) binds an open checkout to the signed-in shopper and, when asked, gives an
  account with no order 5 % off the items and the season's tote at €0.00. The payment session
  checks again (409 `welcome_offer_ineligible`), Adyen TEST is sent the discounted total, and the
  payment, the order, UCP answers (a negative `discount` total, the tote line), the account and
  the Back Office keep the offer. Checkouts without it keep their prices and three totals.
- The agentic store follows the season, a month early: winter from 21 November, spring from 21
  February, summer from 21 May, autumn from 21 August (UTC). The top bar now reads, for example,
  "Winter Edition · Agentic Commerce Sandbox · 5% off & free Winter Tote on your first order" (the
  Adyen TEST notice moves to the footer), a faint ambience of at most 16 particles drifts behind
  nothing clickable and disappears under reduced motion, and each season has its own tote drawing
  at `/api/art/velune-welcome-tote-<season>.svg`.
- ADR-020 and the specs for the agentic store's next release: one Pay email modal that tells an
  account from a new shopper through a hardened email check, an opt-in first-order welcome offer
  (5 % off and a free seasonal tote, priced on the server), seasons that start on the 21st of the
  month before, Sign in in the header on every width, and the Personal Shopper's bag that starts
  from the site's.

## [0.10.1] - 2026-11-27

- The agentic store's image builds again. v0.10.0 never reached Render: a test in the app imported
  the shared test cards from `packages/ui`, which that image does not carry, so the build stage's
  type check failed while every check on the whole repository passed. The comparison now lives in
  `packages/ui/testData.test.ts`, and a test in the app refuses any import that leaves it.

## [0.10.0] - 2026-11-27

- The agentic store's Ask panel is now the Personal Shopper everywhere. From 1024 px it is a 440 px
  rail beside the page (Cmd/Ctrl+K opens it on the composer); on a phone it is a sheet of 55 % of
  the screen, 92 % on demand, that steps aside when a product or checkout page opens. Its header
  and three suggested questions follow the page, a bar shows the bag's count, and the store's
  widget, delivery and receipt blocks read as one card. The widget never shows the store's
  agent-facing messages: every code gets plain words, and an unknown one a general sentence.
- The agentic store's bag and checkout are redone. The bag no longer prefills a demo email, shows
  how far it is from free standard delivery and gets a quantity stepper. The checkout puts Contact,
  Delivery and Payment beside a sticky order summary, labels a signed-in shopper's account email,
  and lists Adyen TEST cards that copy in one tap. A guest who presses Pay without a valid email
  is taken to the field, marked and focused; once it is valid, Drop-in opens in place.
- The agentic store gets a new storefront: a header with New, the five departments, a Developers
  menu and a light, dark or system theme; a home page with a hero, department tiles, New and
  trending and a Personal Shopper section; a shop whose filters (department, price, colour, size,
  sale, sort, search) apply as the shopper taps and keep the address in step; and a product page
  with a sticky picture, swatches, a size grid, folds, the variant's feed row and Complete the
  look. GSAP motion stays off under reduced motion.
- The agentic store's assistant becomes the Personal Shopper and follows the site's session: it
  reads the session again on a sign-in or sign-out (this page or another tab), never asks a
  signed-in shopper to sign in or for an email, and puts the account's email on the receipt of
  every checkout it starts. A signed-in shopper lets it pay with one click and a budget (€50,
  €150, €300, €500 or another amount) in the chat: a real grant, traced as a consent and
  revocable on the account page. The agent hears the piece viewed, whether it may pay on its own,
  the budget left and the number of saved cards.
- The agentic store publishes its catalogue as an OpenAI product feed at `/api/feeds/openai.json`
  and `/api/feeds/openai.jsonl`: one row per variant with the spec's current field names, stable
  EAN-13s in GS1's in-store range, shipping and returns. The terms page gains a Returns section.
- The agentic store's catalogue grows from 13 to 30 products in five categories (clothing,
  footwear, bags, accessories, essentials), each with material, care, fit, origin, highlights,
  weight, parcel size and demo ratings; the 13 earlier ids and variants are unchanged and new
  drawings cover the new shapes. MCP, UCP REST and WebMCP filters take the five categories.
  `gsap` 3.15.1 and `@gsap/react` 2.1.2 join the store's dependencies (ADR-019).
- The Ask agent's voice call names why the microphone did not start. Every failure used to read
  "The microphone is blocked. Allow it for this site", even when the site was allowed and the
  system's privacy settings, a missing microphone or another app held it; now "blocked for this
  site" shows only when the browser reports that site permission as denied.

## [0.9.3] - 2026-11-26

- The agentic store answers its pages under one name only: a page asked under Render's own
  `.onrender.com` name moves (308) to the same path on `PUBLIC_ORIGIN`. There the passkey failed
  ("RP ID invalid for this domain") and the session cookie belonged to the other host, so an
  agent's links (approval page, Show details, the checkout) looked signed out.
- Signed in, the receipt takes the account's email at once, in the Ask panel and on the checkout
  page, instead of asking for an email.
- Delivery choice: Standard (4.95 EUR, free from 100 EUR), Express (9.95 EUR) or a pickup point
  (free), with preset addresses and pickup points on ordinary French streets, preselected, on the
  checkout page and under the bag in the Ask panel. The server prices it (`fulfillment` total in
  UCP too), the payment and the order keep it, and a change at the same price before Pay is the
  one the order ships to.
- Fix the release review's findings: a payment sent before any delivery choice records the
  standard delivery it was priced with, never a choice made after it was sent; the receipt block
  asks for the account's email once after an in-block sign-in; the Ask panel's delivery block
  reads the fees again when the bag's subtotal changes.

## [0.9.1] - 2026-11-26

- The Ask panel opens a page only when the shopper asks for it or taps a widget button: the
  agent's `open_page` refuses a widget's tap and its prompt forbids pages nobody asked for, and
  each carousel card gains "Show details", which opens the product's page.
- Voice can open the page the shopper asks for: a voice delegation may call `open_page`, the
  answer keeps its page on the stored message and in the session view, and the panel opens it once
  during the call. The voice agent stays silent when the shopper talks to someone nearby, and a
  voice delegation tells the agent its text is a transcript.
- A microphone button left of the voice icon mutes and unmutes the shopper during a call (the call
  and its minutes go on).
- On iPhone: every store field is 16 px on touch screens, so Safari no longer zooms into the
  message bar or the receipt field, and the message bar no longer overflows at 375 px. The widget
  is more compact (about two cards across), with 44 px hit areas kept.
- The receipt block signs in without leaving the chat: "I have an account" opens a sign-in with
  the typed email prefilled, a password or a passkey (also offered by the browser's autofill), then
  the account's email goes on the receipt. A browser that signed in here before opens on it. It
  never says whether an email has an account. `/sign-in` and the block share `src/lib/signIn.ts`.
- Fix the findings of the panel's independent review. A sign-in counts only on an answer that
  names the customer; the browser's passkey offer never opens a prompt once the shopper left the
  sign-in or tapped "Use a passkey", and a passkey picked just before leaving signs in without
  setting the email. The session view carries only a voiced answer's page, and a call measures
  "after the call began" on the server's clock, so a typed answer's page never opens twice.
- Every voice call starts unmuted: a mute toggled while a call that then failed was connecting
  no longer carries over to the next call.

## [0.9.0] - 2026-11-26

- The voice password is now the owner's `VOICE_MODE_PASSWORD` (any length, so `adyentic` works;
  unset, voice is not offered) instead of a word fixed in the code, and the voice icon shows from
  the panel's first opening: unlocking starts the conversation, no message needed first.
- Fix the findings of the panel's independent review. A link in an answer opens only to a page
  `open_page` may open, so a store path whose dot segments collapse into `//` (`/..//other.site`)
  and the owner's pages stay plain text; stage 5 and the widget's page opening refuse that path
  too. A voice call ends when its conversation leaves normal mode, on the server and in the
  panel, which no longer hides a running call's controls. Opening a page keeps the panel's state
  when the browser refuses session storage.
- Fix the findings of the release's full review. A link or page whose query is named like an
  object's own property (`/cart?toString=1`) is refused instead of crashing the panel or the
  agent's turn, and a locked conversation shows no voice icon, so unlocking cannot start a new
  conversation the panel does not offer. The server enforces it: while the browser's
  conversation is locked, `POST /api/ask/session` and `POST /api/ask/session/end` answer
  `session_locked` 423 as a message does, and a score already under the lock threshold locks it
  at that moment, so neither a new conversation nor clearing the cookie reopens it.
- The console page asks `GET /api/console/status` whether it is signed in, so a visit before
  signing in no longer logs a refused call in the browser's console. Its session list shows a
  session whose time ran out as ended, as the overview already counted it, instead of active.
- The Ask agent can open the store's own pages for the shopper: a new `open_page` tool takes only
  paths from a fixed list (account, bag, products, checkouts, orders, shop, docs, sign-in), never
  the console, Back Office, consent, device or OAuth pages, nor another site; the panel opens it
  after the answer and checks it again. Links in answers now lead only to the store itself.
- The Ask panel can be minimised to a bar that keeps the answer, the voice call and the widget
  running, shows what the assistant is doing and lets the shopper keep writing; it is restored on
  reload. When the agent opens a page, the panel stays docked from 1024 px and steps aside to the
  bar below, where it would cover the page.
- Start Ask voice from a round icon of five bars beside Send, as chat apps do; its bars move
  while the call is live and a second press hangs up.
- Give an Ask voice conversation 10 minutes per session by default instead of 5
  (`ASK_VOICE_MAX_MINUTES`; the day keeps 30, and the session's budget still caps a call).
- Move the Ask agent to Pi 1.6.1 (`pi-ai`, and `pi-agent-core`, `pi-schema` and `pi-telemetry`
  through Flue). A test shows Pi's catalogue still lists the default answer and guard models; the
  release-age exception for Pi stays until 2 December; `@google/genai` 3.6.1 has no install script.
- Check that each tool call a Pi 1.6 `codemode` script makes, shaped as Pi 1.6.1 sends it, meets
  the template's guards like a direct call (a test of the extension; it does not run `pi`).

## [0.8.0] - 2026-11-26

- Post to the Ask panel's widget frame through one helper: its `"*"` target, the only name an
  opaque-origin frame has, carries Semgrep's annotation as the widget's own bridge does, since the
  frame only ever holds the store's widget (no link, form, HTML sink or navigation).
- Fix the findings of the release's security review of the payment lock. An agent's refused or
  failed payment no longer reopens a checkout whose order, or amount mismatch, a webhook recorded
  while the call was in flight, nor one the shopper's Drop-in has claimed since, and a pending
  answer reports the checkout as it stands. A pending Drop-in payment that Adyen later answers as
  refused, canceled or expired reopens its checkout, as the refusal webhook would, unless it is held
  as a mismatch. A failed payment reopens a checkout only when no other payment on it may still pay,
  whichever fails last, and never over a held mismatch; a session answer (Adyen never updates its
  status) no longer undoes what a payment's webhook, authorised or refused, or its session's end
  settled, even read again or posted under a new claim, but shows a retry in the same form that it
  names and no webhook settled as pending; an agent's retry after a network error keeps its one
  payment record, only for the same bag and card (told apart by a keyed fingerprint, never the
  number) and until a webhook refuses it; a refused agent payment gives its budget back, and one
  authorised after an unknown outcome charges it again, even when the shopper's payment placed the
  order, always on the grant it was reserved on; a late refusal of an earlier card in the form never
  undoes a later payment that paid or may still pay; an agent payment Adyen answered with Error is a
  new attempt, only an unknown outcome is resent; a pending answer after a refusal keeps the form's
  hold for a retry; a pending answer of one form leaves another tab's hold. No Drop-in result or
  webhook turns a held mismatch into an order, and a session still under way keeps its hold. The
  same payment form claiming again keeps the payer its first claim named, or names the shopper who
  signed in since. `docs/KNOWN_LIMITS.md` now says what a checkout's link lets its holder do.

- Run the Ask agent's MCP client on `@modelcontextprotocol/client` 2.3.1 instead of the 2.0.0
  that Flue 2.3.1 pins, through a root `overrides` entry: 2.0.0 carries GHSA-6prh-2h8m-c8cw
  (redirects to another origin re-sent headers and bodies) and GHSA-6qxp-vccf-f47h (OAuth
  credentials sent to an authorization server the MCP server names), which CI's OSV scan refuses.

- Fix four findings of the independent review of the agentic store. The Ask agent's payment check
  now reads the instruments where the store does (`checkout.payment`), so strict mode, an
  unconnected account and card data are refused again. Code Mode counts store calls as they
  start, so `Promise.all` cannot pass the 20-call cap, and a host-side error ends a run at once.
  A widget call no longer reactivates a session locked while it ran. Capital Cyrillic and Greek
  look-alikes now meet the injection signatures. A second tab can no longer open a payment form while
  another tab's payment holds the checkout, which kept that payment's refusal from reopening it.
  A signed-in shopper paying a guest bag now also holds their account's other payments, until
  Adyen settles that payment; once it is released or refused, or an agent pays that bag instead,
  the shopper's account is free again.
- Add a ten-minute demo to the agentic `/docs` overview: eight stops, each saying what to do and
  what to point out. The local PAP agent script ends an over-budget run by printing the shopper's
  link instead of a stack trace.
- Explain every agentic `/docs` page in plain words: before each diagram, what it is about and
  how to read it; after it, what to remember; and a short glossary on the overview, written for a
  visitor who is not technical.
- Add Code Mode at `/mcp/code` (Cloudflare's pattern): two tools, `search` and `execute`, where
  an agent sends one short JavaScript function that calls the store's own MCP tools and gets only
  its result back. The code runs in a fresh QuickJS WebAssembly sandbox (no network, files or
  timers; 32 MB, half a second of interpreter time, 20 store calls, 10 runs a minute per address);
  every call carries the agent's own token, and paying stays a direct call on `/mcp`. `/mcp/code`
  is a third OAuth resource; `/docs/code-mode` explains it and `scripts/pap-agent.ts --code-mode`
  shows it end to end.
- Speak to shoppers in plain words: every refusal on the store's browser routes and every
  checkout message reads as one sentence from a single table (never an agent text such as a field
  name), and a browser that was once signed in greets the shopper back: "Welcome back" on
  sign-in, "Sign in instead" on sign-up, a sign-in link beside the receipt fields, and the
  account's own email filled in when signed in.
- Keep one bag per browser: the Ask panel's bag becomes the site's bag (header count, `/cart`), a
  paid one empties it, and the open checkout page follows it at once (a site checkout takes the
  bag's lines through `POST /api/checkouts/:id/lines`, an agent's checkout refreshes, every 4 s
  as well) and reloads Drop-in for the new total. The agent hears the site's bag, or the open
  checkout's, as catalogue titles and ids. One account now pays one checkout at a time, across
  the website and every agent.
- Pay one way at a time: the checkout page's Drop-in holds the checkout for its payment before it
  sends it (`POST /api/checkouts/:id/pay-intent`, 15 minutes), so an agent's or the Ask panel's
  `complete_checkout` sends nothing meanwhile, edits and cancels wait, a second tab is refused, and
  a bag changed since the form opened reloads the form instead of paying the old total; a result
  or a refusal webhook frees it. The store spec's MCP Apps parts move to their own spec.
- Ask the receipt email in the Ask panel itself: when the bag's checkout lacks one, a block under
  the widget offers the account's address (shown masked) or takes a typed one, and posts it to
  `POST /api/ask/checkout-email`, never through the assistant; the route takes only a checkout
  this conversation showed, sets the email once and keeps it out of the transcript.
- Keep one widget in the Ask panel: the carousel and the bag share one frame under the newest
  message that showed one, fed every view the agent or a tap brought, while earlier messages keep
  a line. The widget loses its "By hand" / "With the assistant" switch and its TEST note: its
  buttons call the store's tools and never write to the assistant, in the panel and in ChatGPT.
- Tighten the Ask agent against prompt injection, after the prompt-injection-defense skill, OWASP
  LLM01:2025 and Microsoft's indirect-injection guidance: stage 1 also refuses claimed authority,
  faked boundaries, a role without rules, look-alike letters, digit spellings and base64 payloads,
  and names its weak signals to the guard; the guard knows the twelve attack families and the
  session's earlier refusals; a second injection locks the session; the agent's prompt carries the
  standing rules; store answers carrying an injection are withheld from the agent and buyer data
  is masked in them; answers mask emails and phone numbers; the red team grows to 16 attacks.
- Show the product pictures in the Ask panel's carousel and bag: the panel hands the store's own
  images to the widget inline, because Chromium refuses its sandboxed frame's requests to a
  loopback store; the widget draws a base64 `data:image/` picture besides the store's own.
- Let the agentic store's checkout page ask for a missing receipt email: a checkout an agent
  handed over as a guest no longer stops at "missing details"; the email fills that gap once and
  never replaces one already set.
- Declare the Ask agent's secrets on the agentic store's Render service: the four model keys and
  the console password, each set by hand in the dashboard; the deploy runbook says what each one
  turns on.
- Add the Ask agent's GPT-Live voice mode on OpenAI conversations: unlocked with its password,
  checked on the server; the server creates each call with OpenAI's key and keeps its sideband,
  so the browser holds no key and can send no command; every spoken request runs the same five
  stages and the voice says only what they let through; calls stop at the session's and the day's
  voice minutes and budgets, and their seconds count in the day's cost. The panel gets a voice
  button, live captions and a countdown; the store's pages may now ask for the microphone.
- Add the Ask agent's panel on the agentic store: an Ask button in the header opens a right
  sidebar (the page makes room on wide screens), a sheet on phones, or full screen; answers stream
  their progress, then light Markdown drawn without HTML; the store's carousel and bag run inside
  it as MCP Apps widgets in sandboxed frames, their taps sent through `/api/ask/widget` and their
  messages through the five stages; a signed-in shopper connects the account from it.
- Add the Atelier Velune console page at `/console` (not found without a console password, never
  indexed): an overview of today's sessions, cost against the daily budget, cache reads and
  refusals; the sessions with each transcript and its verdicts; model, effort and limit settings
  offering only providers with a key, sending only what changed; the playground and red team.
- Add the Atelier Velune console's server side under `/api/console`: a password sign-in that
  exists only with a `CONSOLE_PASSWORD` of 16 characters or more, five tries per 15 minutes, a
  strict cookie; today's sessions, cost, cache reads and refusals; every session's transcript with
  its verdicts, and ending or locking one; audited model and limit settings; a playground and a
  red-team list that run the gate on demand.
- Add the Ask agent's shopper routes under `/api/ask`: the session (read, start, end), a message
  answered as a stream of stage progress, tool steps and one final answer, connecting the account
  through the store's own device sign-in, and widget taps limited to shopping tools. They refuse
  calls from other sites and never show a score, a verdict, a model or a cost.
- Add the Ask agent's house agent and message pipeline: a Flue 2.3.1 agent shops through the
  store's own MCP handler in-process, as a signed-out guest or with the shopper's own device-grant
  token, never with card data; the five stages run in order with one message at a time per
  session, refused text is kept redacted, and every model call, Flue's retries included, is
  counted and stopped at the cap before it reaches a provider.
- Add the Ask agent's LLM guard and output filter: stage 3 asks a small model for exactly one
  `verdict` call (allow, off topic, injection, abuse) and refuses on anything else, an error or
  8 s of silence; stage 5 blocks an answer that leaks the prompt's canary, drops links off the
  store, removes card numbers, replaces EUR amounts no tool returned and caps answers at 2,000
  characters. ADR-012 names the store's new pins.
- Add the Ask agent's deterministic stages: stage 1 normalizes a message, refuses tag characters,
  over-long text and strong injection phrasings in English and French, removes hidden and bidi
  characters and the prompt's delimiters, and replaces card numbers, IBANs and passwords before
  any model; stage 2 checks the session's message, cost and daily limits and the per-address
  rate, and sets the mode from the session score (normal, strict, locked; 10 points of relief for
  regular shoppers). Refusals answer one fixed sentence in French or English.
- Add the Ask agent's browser sessions: one per browser behind an `av_ask` cookie of 128 random
  bits stored only as a hash; a guest who signs in keeps the conversation, sign-out or another
  customer ends it; time and idle limits; per-address limits for new sessions, messages and
  password tries; the regular-shopper test (paid order, 7-day account, no lock in 30 days).
- Add the Ask agent's configuration: `src/server/ask/config.ts` reads which provider keys are set
  (never their values), the answer and guard models and efforts, the limits within fixed ranges
  and the console password (16 characters or the console is off); `settings.ts` lets the console
  override them, refuses a model whose provider has no key, ignores a stored one whose key went
  away and audits each change. `.env.example` lists every new variable. Adds `@flue/runtime`
  2.3.1's companions `@earendil-works/pi-ai` 1.6.0 and `valibot` 1.5.0; on the owner's choice
  `bunfig.toml` exempts Pi 1.6.0's four packages from the 7-day release age until 27 Nov.
- Specify the agentic store's Ask agent before its code: the component doc with its five-stage
  gate, session score, limits, console and voice invariants, ADR-018 (Flue in-process on Bun,
  Pi's OpenAI, Anthropic, Mistral and DeepSeek providers, the store's own MCP as the only tools,
  GPT-Live voice), and its threat table in SECURITY.md.
- Record the v0.7.2 deploy check: PR #19 merged on `main` (`2daf80e`, CI `45572176026` green),
  tag `v0.7.2` published, and Render's deployments of landing, digital, styling and agentic
  succeeded by 07:59:33 UTC. Health, public pages and read-only routes answer on the three apps,
  and the static chunks of digital `/sessions`, styling `/`, the Sessions resume and the agent
  budget form match the release build. No payment, part-paid reload or signed-in budget change
  was run on the public host.

## [0.7.2] - 2026-11-25

- Fix the agentic account page's agent budget: the limit is labelled as a total including what
  was spent, a live line says what a typed limit leaves the agent, + 50/100/300 EUR buttons add
  to it, the phone keyboard's OK saves any total to the cent (the form skips the browser's step
  check, which refused 598.90), Save stays off on an unchanged limit, and a save says what the
  agent can now spend. Before, typing the current limit saved silently and raised nothing.
- Split the agentic store's two largest server modules by responsibility, without changing
  behaviour: `oauth.ts` (1,171 lines) into scopes, shared records, discovery metadata, clients,
  authorize, device and tokens; `commerce.ts` (1,169) into model, pricing, saved cards, carts,
  checkouts, payment, the shopper's browser sessions and webhooks. Each original file now only
  re-exports the same names, so no importer changed. 413 tests pass.
- Group `adyen-agentic-commerce`'s 40 flat server files into domain folders without changing
  behaviour: `core` (config, db, util, trace, outbound, zip), `payments`, `catalog`, `commerce`,
  `accounts`, `oauth`, `ucp`, `mcp` (tools, widgets, plugin), `pap` and `back-office`, each test
  beside its module; `api.ts` and `protocol.ts` stay at the top. The widget bundle is rebuilt
  only for its source hash. 413 tests pass; pages and public endpoints checked on :8003.
- Split `adyen-v6-styling` by area without changing behaviour: the 1,490-line option catalogue
  becomes `src/options` (controls, secured fields, CSS tokens, Drop-in, card, wallets, themes,
  Drop-in props) with the token audit beside it as `css-tokens.test.ts`; the three panel tabs move
  to `src/components/panels`, the Components tab's option groups to their own files; `app.css`
  becomes seven stylesheets in `src/styles`, imported in cascade order. Browser-checked on TEST:
  each tab and its export, the Brazil-only group, light and dark, 375 and 1440 px.
- Split `adyen-digital`'s `FlowWorkbench` (1,485 to 998 lines) without changing behaviour: what
  each flow sends moves to one module per flow in `src/checkout` (`sessions.ts`, `advanced.ts`
  with the partial-payment callbacks, `api-only.ts`, `pay-by-link.ts`, `mit.ts`), the method
  configuration to `methods.ts`, the Eden client and callback shapes to `client.ts`; the Pay by
  Link and MIT forms become `PayByLinkPanel` and `MitPanel`; inspector polling becomes a hook.
  Browser-checked on TEST: Sessions gift card, reload, card Authorised; Advanced gift card and card;
  API only; Pay by Link create and refresh; MIT on a stored card.
- Reorganize `adyen-digital` into readable modules, with no change to routes, URLs, behaviour or
  UI: client components in `components/workbench`, `inspector`, `back-office` and `settings`;
  flow list and checkout helpers in `src/checkout`; shared readers in `src/lib`; `app.css` split
  into 14 stylesheets in `src/styles`, imported in the old cascade order; the 1,139-line
  `server/api.ts` split into one Elysia plugin per flow in `server/routes` and helpers for request
  bodies, order recording, payments and webhook items. Browser-checked on TEST: every page renders,
  a Sessions and an Advanced card payment were Authorised, the Back Office renders in both themes.
- Resume a part-paid Sessions checkout after a reload in `adyen-digital`: `onOrderUpdated`'s
  `sessionData` (Adyen Web 6.48+) is kept in the tab's `sessionStorage` with the session and the
  settings it was made with, and the next start mounts Adyen Web on that session instead of
  creating one. The order from the setup answer is applied again so Pay shows what is left (6.48.1
  showed the full amount), a refusal's `sessionData` replaces the kept one, and leaving the page
  re-reads `checkout.session.data` so Drop-in's "Supprimer" is not undone by a reload. The entry is
  dropped on completion, a closed or expired session, changed settings or "New payment".
  Browser-verified on TEST with Components and Drop-in.
- Record the v0.7.1 deploy check: after PR #18 merged cleanly on `main` (`10b59cb`, CI
  `44434136862` green) and tag `v0.7.1` published, Render's `agentic-commerce` deploy succeeded at
  01:06:53 UTC (`dep-dbv4mejm8hqs73almun0`). `/healthz` (agentic, digital, styling),
  `/docs/chatgpt`, `atelier-velune-plugin.zip` (5 clean files with `$schema` and OpenAI CIMD
  metadata), `POST /api/return` (cross-site 303 to `/account`, 400 on external origin) and
  signed-out `POST /mcp` (401) passed live checks; ChatGPT Refresh and live card-save/checkout
  await the owner's test.

## [0.7.1] - 2026-11-19

- Fix the ChatGPT widget checkout and composer state: once `ui/initialize` finishes, `bridge.ts`
  ignores stale `openai:set_globals` `toolOutput` snapshots that were reverting `create_checkout`
  back to the cart, deduplicates repeated host payloads, writes context silently through
  `window.openai.setWidgetState` instead of filling ChatGPT's composer via `ui/update-model-context`,
  and falls back cleanly on `openExternal` and JSON text tool responses.
- Bump the MCP Apps widget URIs to `product-carousel-v2.html` and `cart-checkout-v2.html` so
  ChatGPT reloads the updated bundle on Refresh while keeping `-v1` URI aliases in `resources/read`,
  add a "Show all items" empty-carousel action and clear no-saved-card actions (`Pay on Atelier
  Velune`, `Save a test card`, `Refresh cards`), and advertise boutique stylist `instructions` plus
  the `personal-stylist` prompt (`prompts/list`, `prompts/get`) directly over `/mcp`.
- Fix `/account` card saving and 3DS return handling: add a same-origin `/api/return` (`GET` and
  `POST`) bridge outside cross-site form blocks, look up `sessionId` by stored reference without
  creating a stray second Adyen session on redirect return, defer Drop-in unmount outside Adyen's
  `onPaymentCompleted` tick, retry once in production for newly saved cards, and add `app/error.tsx`.
- Update `atelier-velune-plugin.zip` (`mcp.json` and `plugin.json`) with the Agent Plugins
  `$schema`, OpenAI OAuth CIMD auth block, valid `category` (`Other`), 30-char `shortDescription`,
  `supportURL` and array `defaultPrompt`, and clarify `/docs/chatgpt`.
- Record the v0.7.0 deploy check: after PR #17 merged cleanly on `main` (`1413879`, CI green) and
  tag `v0.7.0` published, Render's `agentic-commerce` deploy succeeded at 22:52:56 UTC.
  `/healthz`, `/docs/chatgpt`, `atelier-velune-plugin.zip` (5 files, clean archive targeting prod
  `/mcp`), and signed-out `POST /mcp` (401) passed live read-only checks; the live test in ChatGPT
  is the owner's next check.

## [0.7.0] - 2026-11-18

- The agentic store's MCP server serves two MCP Apps widgets (ADR-017): a product carousel for
  `search_catalog` and `get_product`, and a bag for the cart and checkout tools, drawn inside
  ChatGPT or another MCP Apps host. The shopper picks "By hand", where the widget asks the host to
  run the UCP tools up to a payment with a card saved in the account, or "With the assistant",
  where the same buttons only send the assistant a sentence. The widget holds no token or card
  data, loads nothing but the store's images, and over the budget offers the store's own pages.
  `complete_checkout` is marked destructive and open-world, the cancel tools destructive. The Docs
  gain a "ChatGPT app" page with the setup and a download of `atelier-velune-plugin.zip`
  (`plugin.json`, `mcp.json`, a skill, two icons).
- From the widgets' review: an add from the carousel extends the open checkout the bag shows
  instead of starting a second cart; a payment keeps its key only for the same checkout and card;
  the search runs from its button and Enter, since a host frame without `allow-forms` drops a
  form's submit; every control is at least 44 px; the plugin ZIP never takes a hidden file such
  as `.DS_Store`.
- From CI's Semgrep scan: the widget sends to the host's origin once the host has answered, and to
  `"*"` only for the handshake or a host frame with an opaque origin (covered by `bridge.test.ts`,
  with the intentional residual `"*"` documented under an inline `nosemgrep` comment).
- Record the v0.6.0 deploy check: on Render the agentic store serves the Docs and their diagrams,
  the short `/agents` page and the tabbed Back Office, whose JSON pages its log and masks every
  email; `/mcp` still refuses a call without a token. An agent's consent and saved-card payment
  there are the owner's next test.

## [0.6.0] - 2026-11-18

- From the release review: the Back Office masks every email shape the store accepts (a non-ASCII
  name or a numeric top-level domain too), in values and in a detail's keys, and an agent's own
  name; the Log filters by a masked actor and by the `ucp-rest` channel the UCP Docs link to; on
  the consent page Enter in the budget field allows rather than denies; the diagrams run their
  220 ms motion only when reduced motion is off.
- Record the v0.5.3 deploy check: the agentic store on Render serves the account step-up route
  (401 signed out), documents `manage_url` on `/agents` and in its OpenAPI example, and still
  refuses `/mcp` without a token. Raising a limit was not exercised there: on localhost the
  password raise was checked in a browser, the passkey confirmation only in the tests.
- The agentic store's copy is plainer: the home page explains the four steps (find, ask, shop, pay)
  without protocol names and links to the Docs; the order page no longer says an agent paid with
  your saved card when it paid with its own; checkout says why it cannot be paid and what a refusal
  was; the privacy notes say each account has its own data and that the Back Office masks emails.
- The agentic store's v0.5.3 review findings: a spend limit posted as anything but a number is
  stored as no budget, `complete_checkout` answers its status and `agent_budget` from the grant as it
  stands at the end of the request, and raising a limit from a stale account page opens the password
  or passkey form instead of an error.
- The agentic store's consent screen reads like a store's: the agent's name and initial, the
  account with its email masked, one warning line, each permission in words with a "Read only",
  "Can be undone" or "Can't be undone" pill and a "Personal data" mark, a budget with presets
  (EUR 50, 150, 300, 1000) or any amount, and Deny or Allow; the agent's host and where the browser
  returns sit under Details. The device code page uses the same style.
- The header shows "Sign in", or the customer's initial opening Orders, Agents, Payment methods,
  Security and Sign out (also in the phone menu), and links to the new Docs. The account page has
  a section bar, an overview (agents, budget left, saved cards, last order), each agent's budget as
  a meter and orders in pages of 10.
- The agentic Back Office has tabs (Overview, Orders, Payments, Agents, Log, Webhooks) instead of
  one long page: lists come in pages of 25 with a numbered pager, the log also in 50 or 100 and
  filtered by channel, actor, status class, path or reference, each entry opens its redacted JSON
  with a copy button, and an order opens its timeline. Every email in it, and in
  `GET /api/back-office`, is masked; that answer's `trace` is now one page, with `page`, `per`,
  `trace_total` and `trace_pages`.
- New Docs on the agentic store (`/docs`): one whole purchase, then Poppy (PAP 1.0), MCP, WebMCP,
  UCP and the Adyen calls, each as a sequence diagram you step through or play, with the same
  steps as text, a "Try it" panel for the public documents and the `/mcp` challenge, and links to
  the Back Office log of that channel. `/agents` became a short "Connect your AI agent" page; the
  UCP handlers' `spec` links now point to `/docs/ucp`.

## [0.5.3] - 2026-11-18

- An agent over its spend limit on the agentic store now learns where the shopper changes it: the
  `spend_limit_exceeded` message and every signed-in checkout's `agent_budget` give `manage_url`,
  the account page opened at that agent, and `agent_budget` also shows what remains, read after
  the payment it answers. The account page shows each agent's remaining budget, caps a limit at
  EUR 1000 as consent does, refuses a change to a disconnected agent, and asks for the password or
  a passkey again before a limit goes up (lowering it or disconnecting does not ask); adding a
  passkey asks too, since a passkey can confirm a raise. Sign-in now returns to the `#agent-…` the
  shopper was sent to. ChatGPT reported the gap on 2026-11-18.
- Record the v0.5.2 deploy check: ChatGPT's MCP connector signed in to the agentic store on
  Render, sending the token endpoint as its assertion's `aud`, and bought an item with a network
  token, Authorised on Adyen TEST with its webhook. ADR-016 records this outcome and now says that
  a client whose metadata document declares `none` is a public client, which sends no assertion.

## [0.5.2] - 2026-11-18

- The agentic store accepts a client assertion whose `aud` is the issuer, the issuer with a final
  slash or its token endpoint URL, so ChatGPT's MCP connector can get its token; PAP 1.0 allows
  only the issuer, and the owner chose this departure (ADR-016). An array is still refused, and a
  refusal now names the `aud` it received.
- Record the v0.5.1 deploy check: the agentic store advertises the six client assertion
  algorithms on Render; ChatGPT's connector has yet to sign in again.

## [0.5.1] - 2026-11-18

- The agentic store accepts a client assertion signed with ES256, ES384, PS256, PS384, RS256 or
  EdDSA and says so in its OAuth metadata, so an MCP client known by its client metadata document,
  ChatGPT's among them, gets its token; a Session's delegation still takes only ES256 or PS384.
- The known limits and the agentic README describe the store as v0.4.0 made it: shopper accounts
  instead of one demo shopper, agents paying with a saved card, a network token or the shopper at
  `continue_url`, and the Render disk in use only since `DATABASE_PATH` was set.
- Record the v0.5.0 deploy check: the agentic store serves the tasks endpoint and the new MCP
  refusals on Render, and a checkout written before the deploy still answers after it, which
  closes the disk check.

## [0.5.0] - 2026-11-18

- An agentic refresh token keeps every scope and resource of its grant: a token request that
  narrowed one access token (a code exchanged for the MCP URL, a refresh asking for one scope) no
  longer narrowed every later token, as PAP 1.0 §4.5 and RFC 6749 §6 require.
- The agentic store connects to an agent-given URL (client document, `jwks_uri`, platform
  profile) only when its host resolves to public addresses (PAP 1.0 §3); a client document that
  cannot be fetched or read is `invalid_client` instead of a server error, the client's keys are
  cached 5 minutes (an unknown key id refetches them at most once a minute), and `/oauth/token`
  and `/oauth/revoke` share the agents' limit per address.
- Agentic MCP refuses like UCP REST: a missing scope is HTTP 403 and a missing sign-in 401, each
  with the REST `WWW-Authenticate` challenge and a JSON-RPC error `-32000` naming the code, where
  they were a successful tool result; a 429 carries `data.retry_after`. `invalid_session` is a UCP
  error body on REST and a JSON-RPC error on MCP (PAP's UCP extension §9); `version_unsupported`
  keeps PAP's JSON body.
- A PAP agent signed out reaches agentic `/mcp` with a verified Session and shops as a guest, as
  it already could over UCP REST; a client with neither a token nor a Session keeps the 401.
- The agentic store lists `tasks.endpoint` in `poppy.json` (PAP 1.0 §9): `GET /poppy/tasks`
  names the tasks agents cannot do here (account creation, card saving and spend limits are the
  shopper's, on the website; a plain card number has the network token or the shopper as its
  alternative; returns and refunds exist nowhere), and `POST /poppy/feedback` takes a report,
  answers 202 and records it in the trace, attributed only after a verified Session.
- Smaller PAP fixes on the agentic store: scope descriptions for agents say what works without
  the scope, the MCP description and instructions name the three ways to pay, CORS allows
  `Poppy-Extensions`, the consent page tells the shopper to continue only if they just asked this
  agent, the trace names the verified Session's client, and `scripts/pap-agent.ts` checks
  `organization.domain` and `protected_resources` and names `resource` only at the token request.
- Revoking a live agentic refresh token signs the agent out: its grant ends, every token of that
  sign-in stops and the account shows the agent disconnected (PAP 1.0 §4.6, RFC 7009 §2.1).
- An agent's loopback redirect URI matches with any port, for any client (RFC 8252 §7.3).
- A Session JWT's `jti` is remembered until its `iat` can no longer pass, so one sent with an
  `iat` ahead of the clock cannot be replayed.
- Record that agentic data now lives on the Render disk: `DATABASE_PATH` was unset, so the store
  wrote to the image's own folder; with it set, a checkout survives a restart of the service.
- Record the v0.4.0 deploy check: the agentic store serves the account pages and the reworked
  `network_token` handler on Render; the open tasks are now the owner's real passkey check and the
  agentic disk, which accounts and grants now depend on too.

## [0.4.0] - 2026-11-18

- The agentic store keeps idempotent answers per agent client and account: one agent client
  acting for two accounts could otherwise get one account's checkout replayed to the other under
  the same Idempotency-Key.
- An agent pays the agentic store with a network token's number and expiry only: the store reads
  the brand from Adyen `/cardDetails` and pays `networkToken` with ContAuth and
  UnscheduledCardOnFile (no cryptogram, CVC or brand from the agent); completing with no
  instrument hands the checkout to the shopper at `continue_url`. Sign-in returns only to a path
  of the site (tabs, newlines, backslashes and dot segments that resolve to `//` refused), a
  burst of sign-ins meets the failure limit, agents never reach a shopper's checkout made before
  channels existed, the account page lists every grant of the account (not only among the newest
  200), an instrument naming nothing is a 400, and the idempotency record binds a payment
  credential only through a keyed hash.
- The agentic store has customer accounts: sign-up and sign-in with an argon2id password or a
  passkey (`@simplewebauthn` 14), a 7-day HttpOnly session cookie stored as its SHA-256, and
  failed sign-ins limited per address and per account. Consent and device approval need a
  signed-in customer and bind the grant to that account; agents see only that account's cards,
  checkouts and orders, and grants made before accounts stop working. Every checkout, payment and
  order records its `web` or `agent` channel (Back Office filter); UCP and MCP never reach a web
  checkout. An agent, guest or signed in, may pay with its own one-time network token
  (`network_token` handler, paid on Adyen as `networkToken`), never stored, traced or echoed;
  a signed-in agent's payment counts against its limit. Drop-in and card-save sessions are limited
  to 20 a minute per address.
- Record the v0.3.4 deploy check: the weak ETag now revalidates to 304 on Render, but the marker
  checkout created after the disk was added did not survive the deploy, so the agentic disk is
  still not in effect.
- ADR-015 and the agentic store's spec set the next version: customer accounts (email and
  password, passkeys), `web` and `agent` channels on every checkout and order, agent grants bound
  to the account that approved them, and a one-time network token an agent brings, paid on Adyen
  as `networkToken` and never stored.

## [0.3.4] - 2026-11-17

- Record the v0.3.3 deploy check in the digital status: caching headers, negotiation refusals and
  a PAP order through ngrok pass on Render (a weak ETag still gets 200 there, not 304), but an
  order placed on v0.3.2 did not survive the deploy: the agentic disk was not in effect then.
- The agentic store's published artifacts revalidate to 304 when `If-None-Match` carries the
  weak form `W/"…"` of their ETag, as RFC 9110's weak comparison requires. On Render the edge
  weakens the ETag, so a client echoing it always got the full 200 answer.

## [0.3.3] - 2026-11-17

- Review fixes on the agentic store: a cached UCP platform profile keeps only its version and the
  capabilities it shares with the store, so 1,000 padded 256 KiB profiles no longer hold hundreds
  of MB; a client assertion whose `iat` is more than 60 s ahead is refused, so one signed today
  cannot be used much later; `get_product`'s description and the spec now say `preferences` is a
  priority order whose last option is dropped first, as UCP and the code do. The spec lists
  `invalid_pagination`.
- A tech-watch package compares the UCP draft of 2026-11-16 with 2026-08-25 for the agentic store:
  one gap already fixed (cart contents win), three items left open for the next version cut.
- A UCP checkout created from a `cart_id` now takes the cart's lines and buyer, ignoring the
  request's overlapping `line_items` and `buyer`, as the 2026-08-25 cart extension requires; before,
  `line_items` sent next to `cart_id` replaced the cart. Found while reading the UCP draft.
- The store's five WebMCP tools declare an `outputSchema` listing every answer they give, refusals
  included, as the draft lets an agent reject an answer that does not validate. The tests check
  every answer they produce against its tool's schema.
- The agentic store applies RFC 8707 resource indicators: `resource` on authorize, device
  authorization and token requests must be the store's origin (UCP REST) or its `/mcp` URL,
  otherwise `invalid_target` and no code or token; the token endpoint may only narrow to granted
  resources. A token issued for one resource is refused (401) at the other, a token issued without
  one still works at both, and a refresh keeps its resource. `scripts/pap-agent.ts` asks for the
  MCP URL.
- The agentic store resolves and negotiates the `UCP-Agent` platform profile (UCP 2026-08-25): a
  REST call must name an https profile (`invalid_profile_url` 400 otherwise), fetched without
  redirects within 5 s and 256 KiB (`profile_unreachable` 424), shape-checked with public keys
  only (`profile_malformed` 422), on version 2026-08-25 (`version_unsupported` 422) and cached for
  its `max-age` (1 h at most). Capabilities intersect by name and common version, with the schema
  host bound to the name's namespace; an operation outside the intersection gets a 200
  `capabilities_incompatible` body. On MCP, `meta["ucp-agent"]` is optional, a failure is
  JSON-RPC `-32001` with the UCP code, and a header naming another profile is refused. The fetch
  runs after the rate limit and token check, and a refusal is never stored under an
  Idempotency-Key. The OpenAPI description lists 400, 422 and 424; KNOWN_LIMITS says what this
  means for a `curl`.
- The agentic store serves its UCP published artifacts (`/.well-known/ucp`, the OpenAPI
  description and the saved-card handler schema) with `Cache-Control: public, max-age=300` and an
  `ETag` that revalidates to 304, as UCP requires; they were `no-store`. Per-request answers stay
  `no-store`.
- UCP 2026-08-25 catalogue and order answers follow the prose as well as the schemas: products
  and variants carry `description: {plain}`; search pages 10 at a time (50 at most) with an opaque
  cursor and `pagination`; lookup dedupes ids, refuses more than 50 (`request_too_large`, MCP
  `-32602`), returns only the variants an id resolved to with their `inputs` (`exact` or
  `featured`) and lists unknown ids as `info` messages; product puts a requested variant first,
  returns `selected` (relaxed by `preferences`) and option values with `available` and `exists`,
  and answers an unknown id with a 200 error body. Filters apply to all three. Orders carry
  `fulfillment` and per-line `quantity` and `status`. Captured answers validate with ucp-schema.
- PAP 1.0 checks on the agentic store follow the text exactly: the Session's delegation is read
  from the JWT header's `poppy_dlg` (§5.2), its `aud` must be the issuer as one string, an expired
  delegation is `invalid_session`, and a Session needs `Poppy-Version` 1.x (1.1 accepted, a
  missing or malformed one refused). A client assertion's `aud` must be the issuer as one string,
  `iat` is required and it may live 300 s at most. The test agent and `scripts/pap-agent.ts` send
  Sessions the same way.
- Specify the agentic store's v0.3.3 conformance fixes before the code: UCP-Agent profile
  resolution and negotiation, RFC 8707 resource binding, the PAP Session and client assertion
  checks, UCP catalogue paging, lookup, product and order shapes, published-artifact caching and
  WebMCP output schemas.

## [0.3.2] - 2026-11-17

- The agentic store keeps its data across deploys: its Render service moves to `starter` with a
  1 GB disk at `/var/data` and `DATABASE_PATH=/var/data/agentic.sqlite`, like Digital and styling.
  Before, every deploy or restart emptied its orders, agents and grants. ADR-003, the Render
  runbook, the owner's preferences, the store's doc and `docs/KNOWN_LIMITS.md` say so; only
  Digital and styling still have their own `render.yaml`.
- Record the v0.3.1 deploy check in the digital status: on Render one client is limited whatever
  first `X-Forwarded-For` entry it forges (the 121st `/api/health` on digital and styling, the
  241st `/mcp` on agentic), and Cloudflare refuses a caller-written `CF-Connecting-IP`.
  `work/current.md` keeps a two-client check for the owner.

## [0.3.1] - 2026-11-17

- Every per-address limit trusts the address the platform writes, not the caller: the agentic
  store's `clientIp` and `packages/platform`'s new `clientAddress` (the rate limit, `shopperIp`)
  take `CF-Connecting-IP`, which Cloudflare in front of Render writes over any caller copy, then
  the last `X-Forwarded-For` entry, never the first one the caller writes, and ignore a value that
  is not an address. A forged first entry no longer escapes the 240-a-minute limit, spreads wrong
  user codes, or gets a victim's address a 429; Digital and styling's limiter and `shopperIP`
  follow the same rule. Local runs keep one client per socket address (Next.js) or `local`.
- Record the v0.3.0 deploy check (Next.js 16.4.6 served, Sessions Drop-in on the public origin,
  the agentic store's new endpoints) in the digital status, close the agentic interoperability
  task in `work/current.md` and move its optional WebMCP token step to the Render clean-up entry.

## [0.3.0] - 2026-11-17

- Agentic store, from the release reviews: starting a device sign-in shares the agents' limit of
  240 requests a minute per address. Since a caller can vary `X-Forwarded-For`, the store also
  holds at most 1,000 device requests (then `temporarily_unavailable`), each deleted one lifetime
  after it expires, and the limiter tracks at most 10,000 addresses. Looping
  `/oauth/device_authorization` can now hold up new device sign-ins for up to 20 minutes, but no
  longer grows the store or the limiter's memory.
- Agentic store, PAP 1.0 §4.7: a sign-in request from a PAP agent (a URL `client_id` that signs
  with `private_key_jwt`) must carry `scope`, on the authorization code and the device grant, or
  it gets `invalid_scope`; any other MCP client that sends none, registered or a public URL client,
  is still offered the cart, checkout and pay scopes. `/agents` and the spec say so; the
  conformance matrix has the rule.
- `work/current.md`: the agentic interoperability task waits for the owner's visual check and the
  PAP §4.7 decision once it is on develop.
- From the second review pass: each agentic test starts with no wrong-code record, so the device
  tests pass in any order; the Digital test of a payment outside an Adyen order sends another
  amount than the order's; `/agents` says a URL client signs its device requests.
- Agentic store, from the pre-push review: the phone menu closes when a link in it opens another
  page (the root layout kept it open over the new page).
- Agentic store, from the pre-push security review: the device sign-in refuses a client whose
  `client_id` is a URL unless it signs its requests, since without a callback on that host anyone
  could start a public one's sign-in and be shown as it; the wrong-code record forgets addresses
  with no recent miss and keeps at most 1,000. `src/proxy.test.ts` checks Basic Auth and the
  cross-site refusal through the proxy itself.
- Digital Checkout: a payment into an Adyen order (gift card, then card) again asks Adyen for its
  own share, not the whole order; the metadata change had made the request builder send the order's
  total. `api.test.ts` pins both cases.
- Move the three apps to Next.js 16.4.6. 16.4.5 fixes GHSA-mfr8-8qww-v76h and six other moderate
  advisories (`use cache` leaks, forwarded-response injection, image SVG check, Edge cookie
  header), so `next build` no longer stops on Next's security guard; 16.4.6 also compresses route
  handler responses, checked on `/mcp`, the UCP documents and a scripted agent purchase on TEST.
  Only `next`, `@next/env` and the `@next/swc-*` binaries change in `bun.lock`.
- Record the 2026-11-16 checks of the agentic store in its spec (184 tests, builds, the browser
  WebMCP check, a scripted agent purchase on TEST) and the open push in `work/current.md`.
- Agentic `/agents` page: what an MCP host needs (remote MCP, OAuth discovery from the 401, a
  reachable callback or the device sign-in), generic MCP clients next to PAP agents, the device
  sign-in steps, the scopes with their PAP hints from the server's own table, and the WebMCP
  tools; the home page and the app README follow.
- Agentic store is WebMCP ready: in a browser that exposes `document.modelContext`, the shopping
  pages register `search_catalog`, `view_cart`, `add_to_cart`, `update_cart_item` and
  `start_checkout`, which use the same cart and checkout calls as the buttons and a new read-only
  `GET /api/catalog`; no tool pays, and the account, consent, device and Back Office pages
  register none. An optional `WEBMCP_ORIGIN_TRIAL_TOKEN` is sent as `Origin-Trial` on pages. The
  `/mcp` server is unchanged. The cart keeps working in memory where localStorage is blocked, and
  `scripts/pap-agent.ts` exits when its run ends instead of five minutes later.
- Agentic account page: each agent reads consent given, access issued, connected (first and last
  request, UTC) or disconnected, so a consent alone no longer looks connected; its permissions
  are listed in the consent page's words instead of scope names.
- Agentic store, from the Atelier Velune interoperability report: `poppy.json` gives
  `auth.scopes` as a scope-to-description map and `auth.scope_hints` keyed by scope with both PAP
  hints; scopes are offered under their UCP names (`dev.ucp.shopping.cart:manage`,
  `…checkout:manage`, `…order:read`), the old `ucp:checkout` and `ucp:orders` still honoured;
  `/.well-known/ucp` lists `dev.ucp.common.identity_linking` with the order read as its one hard
  gate; REST answers UCP's `identity_required` 401 and `insufficient_scope` 403 with a Bearer
  challenge carrying the issuer as realm, and neither is kept under an Idempotency-Key; an agent
  reads only the orders it placed; search reads UCP's `categories` and `price.min`; the OpenAPI
  names UCP's operationIds and schemas, and declares each operation's token rule, scope, statuses
  and examples; the OAuth device grant (RFC 8628) with a `/device` page for agents that cannot
  receive a browser callback. New `device`, `identity` and `openapi` test files check the
  document against the server's answers.
- Digital Checkout (from Gemini): `/sessions`, Advanced `/payments` and `/api-only` send a fixed
  two-key `metadata` (`playground`, `flow`), and `/sessions` no longer puts recipient names in
  `deliveryAddress`; the request builders are exported and pinned by `api.test.ts`.
- Interface pass across the three apps (from Gemini): touch targets of at least 44 px, a skip
  link and a phone menu on the agentic store, dark text on the green buttons for AA contrast
  (`--color-on-green`), no text under 11 px, balanced headings and readable line lengths, the
  eyebrow labels dropped, and shorter hint copy.
- Protect `main` on GitHub (pull request, the five CI checks up to date, resolved conversations,
  administrators included, no force-push or deletion) and delete the three merged `task/*`
  branches; the protection runbook records the read-back.
- Record the v0.2.0 deploy check (Next.js build served, Sessions Drop-in on the public origin)
  in the digital status, and the Render clean-up left to the owner in `work/current.md`.

## [0.2.0] - 2026-11-15

- Pass CI's scans: `bunfig.toml` sets `minimumReleaseAge` to one week, Biome is pinned to 2.6.6
  (2.6.7 was four days old), and `.gitleaksignore` names the agentic test preload's fake HMAC key.
- Agentic store, from the release review: the grant's budget is reserved when a checkout is
  claimed, so completes on several checkouts at once cannot pass the spend limit, and each
  payment's reservation is settled once whichever of the answer or the webhook arrives first, and
  a webhook that settles a payment during the call is never undone or doubled by its answer; an
  order is placed from the lines its payment was priced from and only when Adyen's amount matches;
  payments are found by reference, not in the newest 200 rows; a late refusal of an older
  attempt no longer reopens a pending checkout; the proxy refuses cross-site writes on the
  shopper paths (the consent decision could be forged); every response carries the security
  headers. Digital and styling turn React Strict Mode off, which called Adyen twice per mount
  in dev. `verify` stops the servers that started when another fails.
- Gate `bun run check` on Biome (`biome:ci`; `fmt` and `lint` scripts). Its 44 lint errors are
  fixed (typed `let`s, lazy initialisers as statements, a renamed `escape`, a test that asserts
  the webhook exists, decorative SVGs hidden, the checkout skeleton a `status`) or justified with
  `biome-ignore` where the code is deliberate (effect triggers, a constant theme script).
- Format the code with Biome 2.6.6 (`biome.json`: spaces, indent 2, line width 100, double
  quotes, semicolons; Markdown left out because Biome's Markdown formatter rewrites YAML
  frontmatter). Formatting only: no behaviour changes.
- Record that `main` has no branch protection and no ruleset (read back 2026-11-15), so the
  checks in the GitHub protection runbook are a procedure until an administrator applies them;
  the OKF reference names the Bun checker and the 120-line `AGENTS.md` cap.
- Finish the move off Deno: `deno.json`, `deno.lock`, the Vite plugins and the Fresh start script
  are gone. The knowledge checker, `dev:all`/`start:all` (`tools/dev/run-all.ts`), `verify`, the
  SSR assertion (now on each standalone server) and the legacy env migration run on Bun;
  `bun run check` is the gate and CI's "Deno check" job is now "Bun check". All three images build
  in the Bun workspace with the SSR assertion and run as uid 1993 (user `app`). Turbopack no longer
  watches the SQLite files, which made the dev Sessions page re-create sessions in a loop. The
  agentic proxy strips `--env-file` quotes from the Basic Auth pair. ADR-014 supersedes ADR-004 and
  ADR-006.
- Move `apps/adyen-digital` to Next.js 16 on Bun: pages under `src/app`, one Elysia API in
  `src/server/api.ts` behind `/api/*`, `/healthz` and `/webhook` route handlers, every browser call
  on Eden, the checkout workbench rendered client-only. The proxy sets Basic Auth and the CSRF
  cookie without reading config, so no `.env` or database is traced into the standalone build.
  `ensureCsrfToken` is split out of `ensureSession`; the ephemeral signing secret is shared per
  process; Eden keeps dates as strings. Tooling, Docker and CI are still on Deno.
- Start the move off Deno and Fresh: one Bun workspace (`package.json`, `bunfig.toml`, one root
  `bun.lock`); `packages/platform` on `bun:sqlite`, `process.env` and an Elysia base API with the
  same basic auth, rate limit, CSRF, session and security headers; `packages/ui` on React 19 with
  an Eden client; `apps/adyen-v6-styling` rebuilt as a Next.js 16 app on Bun with a standalone
  image. The platform and styling tests run under `bun test`. Digital is still on Fresh until its
  port, so the Deno checks are red in between.
- Bring the bounded-intake and specs-first policies to their v4.0.3 text, so they describe the
  updated path and bash guards and the doc-links checker.
- Remove the IPP Endless Aisle app, its `ipp-endless-aisle` Render service, its landing card, dev
  tasks and docs, at the owner's request; the other apps keep ports 8001, 8003 and 8004.
- Update to Æion Template v4.0.3 with `template-update` (from Æion Factory v1.7.0): doc gate in
  `enforce`, 340k/390k context rule, `tools/template-tests`, framework mode off. Graphify, Archify,
  their CI workflow and receipt, the `graph` skill and `efficiency/` are removed (ADR-013).
- `deno task types` names the three Deno apps instead of `apps/**`, whose glob now reached the Bun
  store's `node_modules` and overflowed the argument list; the store keeps its own `tsc` check.
- Rebuild `apps/adyen-agentic-commerce` as one Next.js 16 app on the Bun runtime (Elysia in the
  route handlers, Eden client, `bun:sqlite`): the Atelier Velune demo store over UCP 2026-08-25
  (REST and MCP) behind PAP 1.0 sign-in, a human Drop-in checkout, a zero-value card save and agent
  payments on the saved card (ContAuth), all on Adyen TEST; 107 `bun test` cases cover the PAP
  merchant MUSTs, OAuth, UCP idempotency and the payment state machine; a checkout or a Drop-in
  session completed twice at once now pays and orders once; an expired delegation ends the session.
  Its Docker image builds on `oven/bun` with Next's standalone server, and `dev:all`, `start:all`,
  `verify` and the env migration run it through `tools/dev/bun-app.ts`.
- Move every app to Adyen Web 6.48.1 and `@adyen/api-library` 32.3.0 with a minimal lockfile change
  (Preact stays 10.29.8, `adyen.css` tokens unchanged); assert the JSON body type in the transport
  test now that the library's transport also accepts a Buffer.
- Run the four containers as the image's `deno` user (uid 1993) after a shared entrypoint chowns the
  Render disk and `/app/data`; document the measured `root:1000` disk ownership.
- Adopt the Æion Factory v1.7.0 repository and agent architecture in a nine-folder layout; keep the
  root `render.yaml`, the four apps, TEST-only rules and Adyen versions unchanged.
- Move the development and build scripts from `scripts/` to `tools/dev/`, `tools/build/` and
  `tools/knowledge/`; update the root tasks, every app's Vite configuration, the Dockerfiles and the
  knowledge sources.
- Add eight-section component specs for every app and shared package, with `Spec:` pointers in both
  directions and the factory policy set (engineering, security, specs, layout, UI, intake, owner).
- Import the 16 maintained skills and the Claude/Pi/dsh/Codex/OpenCode/Devin/Droid adapters, the
  250k/300k context checkpoint and the git hooks.
- Pin Graphify 0.9.97 and Archify v3.2.0 under the ignored `.aeion/`, replace the factory views with
  the project's architecture, delivery and payment-lifecycle diagrams, and add the exact-commit CI
  refresh.
- Add CI, the reviewed `develop → main` release flow and the optional (off) PR-review and outer-loop
  workflows.
- Split `FlowWorkbench` and `StylingPlayground` below the 1,500-line cap, trim three comment blocks,
  regenerate the efficiency bundle and restore a green `deno task check`.
