---
type: Runbook
title: "Build and test"
description: "The root scripts, what bun run check runs and in which order, the Playwright e2e suites (smoke and PayPal Express), which tests reach the network, and the Bun version involved."
tags: [runbook, build, test, e2e]
status: stable
scope: build-and-test
generated:
  by: claude-code/opus-5.6
  at: 2027-01-02T01:30:00Z
verified:
  - at: 2026-12-17
    what: "AEI-54 R3, dummy values: PW_TEST_REPORTER, PLAYWRIGHT_LAST_RUN_OUTPUT_FILE, PW_TEST_CONNECT_WS_ENDPOINT and PWDEBUG refused by name, nothing started; kill -9 after a matcher failure and a plain error left 0 typed values and no page snapshot"
  - at: 2026-12-18
    what: "AEI-56, Hetzner, aeion-env: the AEI-56 e2e test (motion, CPU 4x) failed 3/3 with autoAlpha (URL stayed /shop) and passed 5/5 with opacity; at normal CPU the first card stayed visibility visible while its opacity went 0 to 1"
  - at: 2026-12-19
    what: "AEI-60: stubbed store and sandbox, dummy values: RETRY before login named in 1.3 s, no form in 20.3 s, 0 values or query printed; claim test red without !claimed. Hetzner, aeion-env: e2e:paypal 3 green, 1 RETRY with no express-paypal sent"
sources:
  - id: tasks
    resource: ../../package.json
    title: Root scripts
  - resource: ../../biome.json
    title: The Biome formatter and linter settings
  - id: dockerfile
    resource: ../../apps/adyen-digital/Dockerfile
    title: The runtime image and its build-time SSR assertion
  - resource: ../../tools/build/assert-built-ssr.ts
    title: Boots one standalone server and checks its home page
  - resource: ../../tools/build/standalone.ts
    title: Starts a standalone server and checks a page, for the build checks
  - resource: ../../tools/dev/run-all.ts
    title: dev:all and start:all
  - resource: ../../tools/dev/verify.ts
    title: Starts every standalone build and checks health and pages
  - resource: ../../tools/e2e/run.ts
    title: "bun run e2e and e2e:paypal: keys, ports, build, servers, Playwright, teardown"
  - resource: ../../tools/e2e/launch.ts
    title: "The argument allowlist, the value check, and Playwright run with its output scrubbed"
  - resource: ../../tools/e2e/launch.test.ts
    title: "The scrubber and the error-context cleanup, tested"
  - resource: ../../tools/e2e/guards.test.ts
    title: "The refused values, the deployed addresses, the printed forms and the argument allowlist, tested"
  - resource: ../../tools/e2e/playwright.config.ts
    title: "The Playwright projects: headless Chromium, no trace, video or screenshot of its own"
  - resource: ../../tools/e2e/fixtures.ts
    title: "Browser errors fail a test; the masked failure screenshot; Drop-in or its named cause"
  - resource: ../../tools/e2e/fixtures.test.ts
    title: "fillSecret's bound and its withheld value, tested"
  - resource: ../../tools/e2e/digital.e2e.ts
    title: "Digital: Drop-in mounts, a TEST card is Authorised"
  - resource: ../../tools/e2e/agentic.e2e.ts
    title: "Agentic: PayPal Express order creation, guest Drop-in, the console, the total in view in the chat, Google Pay's last step"
  - resource: ../../tools/e2e/ask.ts
    title: "The chat's /api/ask answers as doubles: no model, no Adyen call"
  - resource: ../../tools/e2e/styling.e2e.ts
    title: "Styling: the styled Drop-in mounts"
  - resource: ../../tools/e2e/paypal.e2e.ts
    title: "PayPal Express end to end with the sandbox buyer"
  - resource: ../../package.json
    title: "The pinned @playwright/test version"
  - resource: ../../tools/dev/migrate-legacy-env.ts
    title: Writes each app's .env from the legacy playground's
  - resource: ../../tools/knowledge/knowledge-check.ts
    title: The knowledge checker, on Bun
  - resource: ../../.claude/hooks/project_files.py
    title: The file enumeration shared with doc-links and repo-health
  - resource: ../../tools/dev/bun-app.ts
    title: "The Bun app runner that loads its env file without $ expansion"
  - resource: ../../tools/dev/listen.ts
    title: "Where a local run listens: loopback unless PLAYGROUND_DEV_HOST says otherwise"
  - resource: ../../tools/testing/assert.ts
    title: "The @std/assert subset the bun:test suites import"
  - resource: ../../tools/template-tests
    title: The template test runner
  - resource: ../../tools/isolated_git.py
    title: "isolated_git.py, which names this doc as its spec"
  - resource: ../../.claude/hooks/test_command_effects.py
    title: "test_command_effects.py, the tests of the guard's table"
  - resource: ../../tools/git-hooks/machine-hook
    title: "machine-hook, which names this doc as its spec"
  - resource: ../../tools/semgrep/requirements.in
    title: "requirements.in, which names this doc as its spec"
  - resource: ../../tools/knowledge/orphans
    title: Docs nothing links to
  - resource: ../../tools/knowledge/stale
    title: Docs past their review date
  - resource: ../../tools/git-hooks/pre-commit
    title: The commit gate
  - resource: ../../.claude/hooks/after-edit.py
    title: Edit feedback after every write
  - resource: ../../.claude/hooks/session-start.py
    title: The session start context
  - resource: ../../.claude/hooks/sign-off.py
    title: The stop-time sign-off
  - resource: ../../tools/aeion-settings
    title: The owner's settings and factory sign-off receipt check
---

# Build and test

```bash
bun install                # once, and after a lockfile change
bun run check              # everything below, in order, stops at the first failure
bun run test               # packages, digital, styling and tools tests, then the agentic store's
bun run knowledge:check    # this bundle, AGENTS.md and CLAUDE.md
bun run docs:links         # knowledge sources and Spec: pointers, both ways
bun run repo:health        # size, comment and top-level-folder caps
bun run biome:ci           # Biome: formatting and lint errors, no writes
bun run fmt                # Biome formats in place
bun run lint               # Biome lint, warnings included
bun run template:test      # the template suites (hooks, context, links, loops)
bun run build              # the three Next.js standalone builds
bun run ssr:assert         # each standalone server renders its home page as a TEST page
bun run verify             # build, then start the standalone servers and check /healthz and pages
```

`check` runs: `knowledge:check`, `docs:links`, `repo:health`, `biome:ci`, `types` (`tsc -p .` over
packages and tools, then each app's `tsc --noEmit`), `test`, `build`, `ssr:assert`,
`template:test`. It is the local gate; run it before every push. CI repeats it on pull requests and
`main` after `bun install --frozen-lockfile`. `bunfig.toml` sets `minimumReleaseAge` to two weeks (one week until 2026-12-08): an
install never resolves a version published in the last fourteen days (CI's semgrep asks for it), so
a new pin must be at least that old. A version already in `bun.lock` installs as it is: a clean
`bun install --frozen-lockfile` passed on 2026-12-08 with the two-week rule. `template:test` runs the
crypto check's own tests; the check itself, `tools/security/crypto-check --diff BASE`, runs from
skill `security-scan` or by hand ([crypto policy](../policies/crypto.md)). `tools/template-tests` runs the template's own suites (hooks, settings, packs via
`tools/framework/tests/test_packs.py` and `tools/aeion-pack validate`, crypto check, knowledge,
adapters and loops, the repository check, the dependency scan's decisions and the framework specification checks). Under
`AEION_PROFILE=factory`, `.claude/hooks/sign-off.py` runs headlessly and records a session-bound
JSON receipt under `.aeion/sign-off/<session>.json` checked by `tools/aeion-settings sign-off`
([framework mode](../components/framework-mode.md)); outside the factory, the hook exits 0 on an
`on_demand` event, checking and marking nothing. The template suites do not depend on the caller's
environment. Those that run the guards (the two in `.claude/hooks/`, `tools/agents/tests/test_hooks.py`
and `tools/security/tests/test_repo_check.py`) set the profile each case needs; `template:test` runs them
with `AEION_PROFILE=factory` exported, as an agent runner starts them. What asks a person in the `human`
profile is judged again in `factory`, where it must be a refusal. The adapter suite keeps the hooks'
per-session files in a temporary folder of its own per run, so another user's files in a shared `/tmp`
cannot refuse them. Every suite that creates a repository imports `tools/isolated_git.py`, which drops the
settings a caller gives git for one command (`GIT_CONFIG_COUNT` with its keys and values,
`GIT_CONFIG_PARAMETERS`).

The pre-commit (`git config core.hooksPath tools/git-hooks`) runs `knowledge-check`, `doc-links` and `repo-health`,
then gitleaks on what is staged, where it is installed. It also names the docs that a change left behind since the
default branch of `origin`; a pull request refuses those, the commit does not. The project's hooks need git 2.26 or
newer: with an older one they refuse.

`work/` is local and ignored by git (template 5.0.0): session start creates an empty
`work/current.md` when a clone or worktree has none, `knowledge-check` fails when git tracks it, and
the sign-off and checkpoint compare its save time with the base commit.

The factory sign-off (since template v4.6.2, fixed in v4.6.3) examines every file changed since the
base, the merge-base with the first of `origin/develop`, `develop`, `origin/main`, `main` that exists
(committed, staged, unstaged and untracked, leaving out `.aeion/`), whether an edit hook logged it or
the shell, a generator or a script wrote it; the receipt's `edited_code` and `ui_files_changed` list
them. The base is always required in that profile: none is a finding, never a pass. It runs
`doc-links --worktree` for any change, docs alone included, and keeps every `RULE` line it prints
(L1 to L4, any path), as CI does. Since template v4.6.5, `--worktree` compares the tree a commit
would take with the merge base, never a union of the committed, staged and unstaged diffs: the index
when something is staged, otherwise the tree `git add -A` would stage, built in a copy of the index.
A doc reverted after its commit is therefore an L3 before the commit, as CI reports it after
([specs first](../policies/specs-first.md)). It also reads the `Spec:` headers of untracked,
non-ignored files. When something is staged, each path where the index tree differs from the working
tree's (built by `git add -A` into a temporary index, `.aeion/` left out without naming it, since git
refuses a pathspec for an ignored path) is a partly staged finding. The per-clone key a Devin, Droid
or Antigravity session falls back to without a native id or nonce gets a finding and no receipt
([agent compatibility](agent-compatibility.md)). The human team-flow reminder still looks only at
the files this session's edit hooks logged.

Biome (2.6.6, 2.6.8 since 2026-12-01, 2.6.10 since 2026-12-26) replaced `deno fmt` and `deno lint` on 2026-11-15 with the same style (`biome.json`:
spaces, indent 2, line width 100, double quotes, semicolons) and its recommended rules. `biome:ci`
fails on a formatting difference or a lint error and hides warnings; `bun run lint` lists them (about
110, mostly non-null assertions). Markdown is not formatted: Biome's Markdown formatter turns YAML
frontmatter into a heading. Template-owned folders, `opencode.json`, the agentic store's generated
`src/server/widgets.gen.ts` and `knowledge/spec`, in the layout of the specification tools, are excluded. A rule broken on purpose carries `biome-ignore <rule>:
<why>` on the line above, never a config switch.

The agentic store's MCP Apps widgets and plugin files are built into `widgets.gen.ts` by
`bun run --cwd apps/adyen-agentic-commerce widgets` (ADR-017); run it after changing `src/widgets`
or `plugin/atelier-velune`, since a test compares the recorded hash with the sources.

`dev:<app>` and `dev:all` start Next through `tools/dev/bun-app.ts`, which parses the app's env file
with the platform's dotenv reader and marks it loaded for Next: Next's own loader expands `$name`
inside values, which cut an Adyen key containing `$` and gave 401s. `start:all` does the same with
`next start` on the last build. Both listen on 127.0.0.1 only (`tools/dev/listen.ts`): the agentic
store trusts loopback callbacks while `PUBLIC_ORIGIN` is loopback, so a server open to the network
would let a neighbour aim its fetches at the developer's own services. `PLAYGROUND_DEV_HOST=0.0.0.0`
opens a run on purpose, for a phone on the same network. A client that looks `localhost` up as `::1` alone and
never tries 127.0.0.1 cannot reach such a run: `PLAYGROUND_DEV_HOST=::1` serves it. Bun 1.4.5's
and Node 26's `fetch` and curl reach a 127.0.0.1-only server at `localhost` (measured 2026-12-08). The containers set `HOSTNAME=0.0.0.0`. The agentic store's `bun test` preload sets fixed settings and a fake
Adyen client; the root one, `tools/testing/preload.ts`, points both playgrounds at an in-memory database.
Suites import `tools/testing/assert.ts`, a small `@std/assert`-shaped helper on `bun:test`.

Per app: `bun run --cwd apps/<app> <dev|build|start|test|typecheck>`.

Bun 1.4.5 (`oven/bun:1.4.5` in the images, `bun-version: 1.4.5` in CI, `.bun-version` for Render's
static site) and Python 3.14+ (excluding
3.14.1) are required; `bun.lock` is the source of truth for dependency versions; see
[the upgrade runbook](adyen-web-upgrade.md) before touching it.

## End-to-end tests (Playwright)

`bun run verify` and `ssr:assert` read server-rendered HTML only: a Drop-in that never mounts, or a
PayPal Express button that does nothing, passes them. Two Playwright suites drive headless Chromium
(`@playwright/test` 1.65.2, the owner's yes of 2026-12-17; no BrowserStack, no staging):

```bash
bunx playwright install chromium   # once per machine, no --with-deps (no root)
bun run e2e                        # smoke: before every push of develop and every pull request
bun run e2e:paypal                 # PayPal Express end to end: before every release
aeion-env --app adyen-agentic-commerce -- bun run e2e   # on the Hetzner host, from the root
```

`tools/e2e/run.ts` checks the keys first and stops, naming each missing variable and its app, before
anything starts (fail closed, never a skip): `ADYEN_API_KEY`, `ADYEN_MERCHANT_ACCOUNT`,
`ADYEN_CLIENT_KEY` per app, `CONSOLE_PASSWORD` for the smoke, `PAYPAL_SANDBOX_BUYER_EMAIL` and
`PAYPAL_SANDBOX_BUYER_PASSWORD` for `e2e:paypal`. It reads each `apps/<app>/.env` as `bun-app.ts`
does, the shell winning. It then builds the apps (`e2e:paypal`: the agentic store alone), starts
their standalone servers (`startAll` in `tools/build/standalone.ts`, shared with `verify.ts`) on
temporary databases under `.aeion/tmp/e2e/` without basic auth, runs Playwright under Node, and
stops the servers in a `finally`, after a failure, Ctrl-C, a SIGTERM sent to the runner alone or a
SIGHUP (a closed terminal or a dropped SSH session). The build runs in its own process group, which
the runner stops whole on any of these signals: `bun run` does not pass a signal on to its script's
children (a SIGTERM during a stub build left its `sleep` running before this, and a SIGHUP to the
runner's group did until 2026-12-18; both now leave no process, lock or data folder).

**One run per checkout.** A run takes `.aeion/tmp/e2e/run.lock`, which holds its pid, once its
arguments, environment and values are accepted and before it removes anything, with `E2E_BASE_URL`
too; it releases it on exit, Ctrl-C, SIGTERM or SIGHUP. A second run of the same checkout while one
is in progress stops with "another e2e run is in progress (pid N)", removing and starting nothing;
the message names the lock file. A lock whose process is gone (a SIGKILL) is taken over by the next
run, by one run only when several start at once: the one that links it to `run.lock.dead.<pid>`
first, which removes it only if it still holds that pid (4 or 8 runs started together, 100 rounds:
one holder each round; before, two or three in about half of them). The others stop with either
message: most often "in progress (pid N)" naming the winner's pid, or "another e2e run is taking
over a stale lock": run again in a moment. A pid that is alive but not an e2e run (after a reboot,
or reused by another process) keeps the lock: if pid N is not an e2e run, delete
`.aeion/tmp/e2e/run.lock`; never stop process N on the message's word. A run killed in the
microseconds of a takeover can leave its claim (`run.lock.dead.<pid>`) beside a dead lock: every
later run then stops with the takeover message, and the message says to delete `run.lock` when it
comes back. The next run to hold the lock removes such claims and the aside and moved files
(`run.lock.<pid>`, `run.lock.stale.<pid>`) of dead pids (4 runs killed 0 to 3 ms into a takeover,
160 rounds: the next run held the lock in 157, with nothing left beside it, and stopped with the
takeover message in 3). A run whose claim is gone when it reads it (the winner, once it holds the
lock, removed it) refuses without moving the live lock; a unit test holds it, red if that check is
dropped (AEI-60).
The runner copies `.next/static` into each standalone tree, as each Dockerfile does: without it a
browser got 404s for every script and style.

**Ports.** The servers listen on 127.0.0.1 at the dev ports 8001, 8003 and 8004, because Drop-in
only mounts on an origin the TEST client key allows: Adyen refused `http://127.0.0.1:8201` and
`:8101` and allowed 8001, 8003 and 8004 on both `127.0.0.1` and `localhost` (preflight checked on
2026-12-17). The smoke needs all three, a local `e2e:paypal` only 8003, a run with `E2E_BASE_URL`
none. A server already on a port the run needs, a dev server or another worktree's run, stops
the run at once with a message naming the port, before the build and again before the start: a
server the suite did not start may run other code than the commit, and testing it would be a false
green. Stop it and run again; two worktrees on one host run their e2e one after the other.

**Smoke** (11 tests, 3 workers; 66 s with a cold build, 17 s of tests, on the Hetzner host,
2026-12-17; budget under 3 minutes). Every test fails on a console error or an uncaught page error.
- digital: `/sessions?integration=dropin` mounts Drop-in with its methods (Cards among them); the
  TEST Visa `4111 1111 1111 1111` pays and Adyen answers `Authorised` (no 3DS on this account).
- agentic: shop, first product, bag; the PayPal Express button shows, a click creates the PayPal
  order through Adyen (`/sessions/{id}/payments` answers PayPal's SDK action with its token) and
  opens PayPal's sandbox window, closed without a login; a guest checkout (email, "Pay as guest",
  name and phone) mounts Drop-in; `/console` signs in with `CONSOLE_PASSWORD` (its Sign out button
  shows and the password field is gone: the sign-in form shows the same heading). Two more tests pay
  with a stand-in for Google's SDK, whose sheet cannot open here, and choose express delivery in it:
  Adyen TEST takes the session at the new amount (the payment's own answer is a double, the stand-in
  holding no Google token); and with the session data altered on its way to the store Adyen TEST
  refuses the update, then a new express session starts at once and the wallets are back.
- styling: `/` mounts Drop-in with its methods. That proves the mount, not the styling.

**PayPal** (1 test, about 40 s): a bag whose delivery is paid (a product under the free delivery
threshold, read from the store's catalogue), so that PayPal's window adds the delivery to its order,
then PayPal's window, the sandbox buyer's login, the
approval and `/sessions/{id}/paymentDetails` answering `Authorised`. The order itself is placed by
the AUTHORISATION webhook (ADR-034), which reaches a deployed store only. A local run then checks
the store's "Adyen accepted the payment", stops there and prints that the order was not checked.
With `E2E_BASE_URL` that line is not checked (the store may hold the order already and leave for it
before the line shows): the test waits for `/orders/`, then for the confirmed receipt, the heading
"Your order is on its way!", which the order page shows only once the order is `authorised`. The
page does not refresh itself, so the test reads it up to 4 times, 5 s each, reloading in between;
the payment is never made again. It fails as "the order page did not show the confirmed receipt
(Adyen's AUTHORISATION) at /orders/<id>", ending with "it is a 404", "it still read "Order
received, payment pending."" or "it showed no receipt". The order confirmation is therefore proven only after a
release deploys, by `e2e:paypal` against the deployed store (the ship skill; until it passes the
release is "order not verified"):

```bash
aeion-env --app adyen-agentic-commerce -- env E2E_BASE_URL=https://agentic.payments-playground.com bun run e2e:paypal
```

Only console errors whose source URL starts with the store's origin count there (a filter on the
message's URL, not on its frame): PayPal's sandbox logs a 404 of its own. A captcha, an anti-bot
check or a 2FA step is never worked around: the test fails, saying PayPal showed no approval button
after the login.

**A deployed app.** `E2E_BASE_URL=https://agentic.payments-playground.com E2E_APP=agentic bun run e2e`
starts nothing and runs that app's tests; `E2E_APP` (`digital`, `agentic` or `styling`) is required
with it. `e2e:paypal` needs only `E2E_BASE_URL` (the store's URL); the 3-hourly probe of the live
site reuses it. Each app has one accepted address, exactly as written here or with one final `/`:

- digital: `https://digital.payments-playground.com`
- agentic, and `e2e:paypal`: `https://agentic.payments-playground.com`
- styling: `https://styling.payments-playground.com`

Anything else (`http://`, another host, a port, a path, a space, another app's address) stops the run
before it starts anything, with exit code 1 and a message naming the address expected, never the
value received. The list is `APPS` in `tools/e2e/run.ts`; it follows each `PUBLIC_ORIGIN` of
`render.yaml`, and `guards.test.ts` fails when the two differ.

On the agentic store, the console test needs the deployed `CONSOLE_PASSWORD`. A deployment behind
basic auth takes `E2E_BASIC_AUTH_USER` and `E2E_BASIC_AUTH_PASSWORD`, sent to that origin only
(`httpCredentials` in `playwright.config.ts`), never to Adyen or PayPal.

**Secrets and artifacts.** No trace, no video, no Playwright screenshot: the config turns them off,
and the runner alone sets the config, the output folder and the reporter. It passes Playwright test
filters and `--grep`/`-g`, `--grep-invert`, `--repeat-each`, `--workers`/`-j`, `--max-failures`, `-x`
and `--list`, and refuses any other argument (`--config`, `--output`, `--reporter`, `--trace`, `--ui`,
`--headed`...) or an option-shaped value, naming it, before anything starts; a short option takes
its value as the next argument (`-j 1`), never `-j=1`, which Playwright would read as "=1".

The Playwright process gets an environment the runner builds, never the caller's: `PATH`, `HOME`,
`TMPDIR`, `LANG`, `LC_ALL`, `TZ`, `XDG_CACHE_HOME`, `XDG_RUNTIME_DIR`, `PLAYWRIGHT_BROWSERS_PATH`
and `E2E_BASIC_AUTH_*` when set, then what the runner sets itself: the apps' URLs, the test values
and, for a deployed app, `E2E_BASE_URL`, taken from its list and not from the caller. So the vault's
other keys stay out of it. A variable Playwright 1.65.2 reads to change its reporter,
artifacts, browser or debugging stops the run, named, before anything starts: any `PW_*`,
`PWTEST_*`, `PWDEBUG*`, `PLAYWRIGHT_*` but `PLAYWRIGHT_BROWSERS_PATH`, `SELENIUM_REMOTE_*`, `DEBUG`,
`DEBUG_FILE` and `NODE_OPTIONS` (an inherited `PW_TEST_REPORTER=json` wrote a report outside the
results, `PLAYWRIGHT_LAST_RUN_OUTPUT_FILE` moved the last-run file, `PW_TEST_CONNECT_WS_ENDPOINT`
reached for a remote browser, `PWDEBUG=1` launched a headed one).

A failed test leaves one screenshot of the store page, never PayPal's window, with any text showing
a client key masked, under `.aeion/tmp/e2e/results/` (ignored); so does a test that fails only on
browser errors. A screenshot that fails (a page too large to capture) is listed with the browser's
errors, so the test fails naming both. Messages pass through `redact` in `tools/e2e/launch.ts`. Playwright's call log
prints each `fill()` value, so `tools/e2e/launch.ts` relays Playwright's output line by line with
every value the run holds (the test passwords, the PayPal buyer, each app's API, client and HMAC key,
the basic auth password) replaced by `…` in each form Playwright 1.65.2 prints (as typed,
JSON-escaped, newlines as `\n`, URL-encoded, through `util.inspect` for a thrown value that is not
an `Error`, and in its single-quoted form, which it picks for a text holding all three quotes,
taken from `util.inspect` itself so that each `'` and control character is escaped as it prints). A value it could not recognise is refused before
anything starts, the message naming the variable (and the app, for a key): the test values,
`E2E_BASIC_AUTH_PASSWORD` and each started app's `ADYEN_API_KEY`, `ADYEN_CLIENT_KEY` and
`ADYEN_HMAC_KEY` need at least 8 characters on one line. `fillSecret` types the passwords and the
buyer's email, bounded at 20 s (a field that never shows fails then, not at the test's timeout); its
error names the field and passes on none of Playwright's text but a first line
that holds no form of the value (the call log indents a second line of a value, which a cut would
miss).

**error-context.md.** Playwright writes it from its worker after the auto fixtures' teardown, with no
supported switch (1.65.2). The auto fixture in `fixtures.ts` rewrites the errors of the test and of
its `beforeEach`/`afterEach` hooks first (`TestInfo.errors`, through `sanitizeErrors` in
`launch.ts`): each page snapshot a failing matcher kept becomes "page snapshot withheld by
tools/e2e", which also stops Playwright taking its own snapshot of the page, and every form of a
typed value, and a client key, leaves the message, stack, value and cause. A `beforeAll` or
`afterAll` hook is outside the fixture and never sanitized: the suite has none, and
`guards.test.ts` fails if one appears. The runner then deletes every `error-context.md` when
Playwright exits, passed or failed. After a signal during a test, Playwright's worker may still write
that test's `error-context.md` (sanitized as above) and `failure.png` once the runner has exited; the
next run removes them. Under the lock (no other run of the checkout in progress), once
the run is known to proceed and, locally, its ports are free, it also deletes
`.aeion/tmp/e2e/results/` and the `data-*` databases a killed run left. After a SIGKILL of the runner, what stays under `.aeion/tmp/` (ignored
by git) until the next run is the sanitized `error-context.md` of a failure, with no typed value and
no page snapshot, its failure screenshot, the run's databases and its lock (taken over by the next
run); the Playwright CLI, a build in progress (its own process group), and locally the servers,
outlive the runner and must be stopped (a server left on a port stops the next run).

**When it fails.** Read the first error: "Drop-in did not mount" quotes what the page and the browser
said (a CORS refusal names the origin the client key does not allow; a 401 names the API key). A
missing key, a value under 8 characters, a refused argument or variable, another run in progress in
the checkout, or a busy port fails before any build. Fix the cause; never retry until green or loosen an assertion (rule 5). Two external
limits can fail the PayPal Express tests when runs follow each other within a minute (measured
2026-12-17): the store allows 20 payment sessions a minute per address (`SESSIONS_PER_MINUTE`),
and the 7th repetition of the smoke's PayPal test got 429 and no PayPal button; and PayPal's sandbox,
after about 20 orders in a few minutes, closed its window with "Something went wrong during PayPal
payment" after Adyen had answered `/payments`. Unhurried, the steps took: bag 3 s, PayPal button
5.2 to 6.4 s, Adyen `/payments` 1.1 to 1.8 s after the click, PayPal's sandbox page 2.7 s later.

**The PayPal button's click handler.** PayPal's SDK shows the button's frame (class `visible` on its
iframe) before it binds the button's click handler: the frame's document (about 740 kB) loads PayPal's
`sdk/js`, then an inline bundle, then an inline `spb.setupButton(...)`, which binds the handler
synchronously while the document still parses, 7 to 16 ms before the frame's `DOMContentLoaded` (25
loads of 25, 2026-12-18). Normally the gap is 84 to 365 ms (measured 2026-12-18); a slow frame (a
slow stream of its document) widens it to seconds. A click inside it reaches the button, which takes
the focus, and is lost: no window, no `express-payable`, no Adyen `/payments`, no browser error. The
smoke's PayPal Express time-outs in 2 of 4 reviewer runs (03c92f8 and 9d53c28) are consistent with
it: the gap produces that signature, but those runs were not shown to be in it. With the frame's
parser held 3 s after `sdk/js`, a click once the button was visible was lost 5 times of 5 (and 3 of
3 at the reviewer's); `openPayPal` waits after that for the button's own frame to reach `DOMContentLoaded`
(`ownerFrame().waitForLoadState`), then clicks once: 5 of 5 taken under the same hold, 5 of 5
without it. A shopper who clicks in the gap has to click again: PayPal's gap, not a store bug (the
store adds no handler), so no ticket.

Each step fails under its own name, within 20 s. Before the click: "PayPal's button could not be
reached in its frame", "PayPal's button frame did not finish parsing its document". From the click
on: "the click on PayPal's button did not happen", "the click on PayPal's button sent the store no
express-payable request" (saying whether PayPal's window opened), "the store refused
express-payable", "Adyen's /payments did not answer" or "answered with an error", "PayPal's window
did not open", "PayPal's window did not reach its sandbox" (naming the window's path).
`e2e:paypal` adds, each naming the window's path: for the login (since AEI-60), "PayPal showed no
login form" (a captcha, an anti-bot check or 2FA in its place: never worked around), "PayPal's login
did not take the buyer's email", "PayPal showed neither its password field nor its Next button
after the email" (the same note; it waits for whichever comes first, since PayPal asks the email
and the password on one page or on two), "PayPal's Next button after the email did not take the
click", "PayPal's login did not take the buyer's password", "PayPal's login click did not happen";
then "PayPal showed no approval button after the login" (45 s, the same note), "PayPal's approval
click did not happen" and "Adyen's /paymentDetails did not answer after PayPal's approval" (60 s).
From the sandbox on, every step races the window's error page and fails at once with "PayPal's
sandbox showed its error page (RETRY) before Adyen answered the approval" when the window goes
there (a simulated RETRY before the login form failed so in 1.3 s, a page without the form failed
named in 20.3 s, 2026-12-19). These messages keep the first line of Playwright's error only: its
call log quotes URLs, PayPal's order token among them.

PayPal's sandbox went to its `genericError?code=UkVUUlk=` page ("RETRY") in 4 of the 9 `e2e:paypal`
runs of AEI-54 (2026-12-17 20:31Z to 2026-12-18 06:15Z; the other five: four green, one lost click
on the product link). In the three runs that recorded it (00:02Z, 02:36Z, 04:40Z) it came
after the login, about 1 s after the approval button appeared and before the approval click was made
(Playwright was still waiting for the button to stop moving); the fourth (06:15Z, at `5d83d63`)
failed named, 8.9 s after PayPal's window opened, before any trail line for the test's own steps
existed. Then `e2e:paypal` passed against the deployed store at `9f98592` (2026-12-18 09:58Z) and,
reported by the host's e2e gate, at `8962061` (10:35Z) and `d739a71` (13:18Z), each at the first try.
In the 06:15Z run the store page sent nothing between the window's opening and RETRY but PayPal's
own `POST /graphql` from its button frame: no `express-paypal`, no `express-session`. That weakens,
for that run, the hypothesis that the store's shipping callbacks (the checkout ships,
`needsAddress: true`), which reach Adyen's `/paypal/updateOrder` only through the page's
`express-paypal` request, set it off. The one callback path that sends nothing is the refusal of a
country outside the delivery area (`ExpressPay.tsx`, `onShippingAddressChange`): unlikely, since the
same buyer passes in green runs and PayPal would show an address error, not RETRY.

AEI-60 ran it 4 times on 2026-12-19, 3 to 4 minutes apart, with the step lines: RETRY once (00:16Z,
`4083bb9`), green three times (00:20Z, 00:24Z, 00:27Z, `1ca8e46`). In the three green runs the store
page sent `express-paypal` (PayPal's shipping callback) within 15 ms of the approval button showing,
7 ms before to 14 ms after it, and got its 200 1.1 to 2.0 s later. In the red one the button showed
at +8.2 s, then for 1.0 s nothing came from the store page, PayPal's window got no answer of 400 or
more and the browser reported no error, and the window went to `genericError` at +9.1 s. So PayPal's
review page fails at the moment it would ask the store for the shipping callback, before that
request leaves the store page: most likely inside PayPal's sandbox, not in the store. Not proven:
PayPal's own GraphQL calls answer errors with a 200, which the trail does not show. The failing
`POST /v1/r/d/b/p1`, `p2` and `w` (`net::ERR_FAILED`) right after the login happen in green runs too,
so they do not tell the two apart.

**A green trail** (the reference, 2026-12-19 00:20Z, ids shortened):

```text
+2411ms PayPal window /checkoutnow
+2832ms test: sandbox reached
+6469ms PayPal window /webapps/hermes
+6470ms test: login submitted
+7079ms PayPal window failed POST /v1/r/d/b/p1 net::ERR_FAILED   (p2 and w too)
+8368ms test: approval button shown
+8374ms store page sent POST /api/checkouts/<id>/express-paypal
+9916ms store page got POST /api/checkouts/<id>/express-paypal 200
+12247ms test: approval click done
+14112ms PayPal window failed POST /api/v2/rum net::ERR_ABORTED   (its loggers too, at unload)
+14120ms PayPal window closed
+15001ms store page got GET /v2/checkout/orders/… 404
+15521ms store page got GET /smart/api/order/… 200
+15558ms store page got POST /api/checkouts/<id>/express-contact 200
+17466ms store page got POST /checkoutshopper/v1/sessions/<id>/paymentDetails 200
```

**Reading the trail.** `e2e:paypal` prints its trail when it fails and when it passes (a green run
is the reference a red one is read against), from PayPal's window opening to Adyen's answer: the
store page's document, fetch and XHR requests as they are sent and answered (method, path, status),
PayPal's window navigations (paths), its own fetch and XHR answers of 400 or more and those that
failed (with Chromium's net error name), and the test's steps (`test: sandbox reached`, `test: login
submitted`, `test: approval button shown`, `test: approval click done`). Never a query, header or
body; PayPal's order token, which its paths may hold, is cut to "…", and the runner's scrubber runs
over all of it. Against the green trail above, read where `PayPal window /checkoutweb/genericError`
falls among the test's steps, whether `express-paypal` left the store page around the approval
button, and whether a PayPal answer of 400 or more comes just before the error page. A real
application bug is reported with file, symptom and evidence, the test left as it is.

**From the bag on, a test runs under reduced motion.** The store's GSAP entrances (`motion/`:
the shop's grid, the revealed sections, the home hero) animate opacity and transform only, never
`visibility` (AEI-56): a card at opacity 0 is still hit, so a click pressed while `/shop` hydrates
reaches its link. Until AEI-56 they hid the cards (`autoAlpha`) and such a click reached the grid
instead. The `agentic` test "a product card clicked while /shop hydrates opens its page, with motion
and a 4x slower CPU (AEI-56)" covers the animated path: motion on, the CPU slowed 4 times, one
click right after the page loads; it failed 3/3 before the fix and passed 5/5 after it. `fillBag`
still emulates `prefers-reduced-motion: reduce`, under which the store draws its content in place
(its spec, invariant 3), so the rest of a purchase (bag, PayPal button, checkout dialog, Drop-in,
confirmation) does not depend on the animations' timing; the emulation is never reset in the four
tests that call it, the two chat tests of AEI-168 set it themselves, and PayPal's own window and the
other tests keep their motion.

The `agentic` test "a Google Pay payment the store stops leaves the bag page working" replaces
Google's SDK and the store's `express-payable` answer with stand-ins, since Google's sheet cannot open
in a headless browser: it proves the page ends a stopped payment itself and that no Sessions payment
was submitted, not that Google Pay works.

## The two scans on your machine

`check` does not run them; CI does, with the same commands. OSV-Scanner is pinned by its checksum in
`tools/osv/osv-scan`, and Semgrep with all its packages by their hashes in
`tools/semgrep/requirements.txt`. Both need the network. The dependency scan runs on Linux x86-64 and
judges what git tracks, staged changes included ([what makes it red](../policies/security.md#scans-and-reviews));
`--self-test` shows that it refuses an empty scan. OSV-Scanner run by hand refuses `osv-scanner.toml`:
use this program, which applies the entries itself:

```bash
tools/osv/osv-scan
```

Semgrep looks for unsafe code patterns (OWASP Top Ten). It goes in a throwaway environment outside the
project, with Python 3.14:

```bash
venv=$(mktemp -d)
python3 -m venv "$venv"
"$venv/bin/python" -m pip install --require-hashes --no-deps --only-binary :all: -r tools/semgrep/requirements.txt
PATH="$venv/bin:$PATH" semgrep scan --config p/owasp-top-ten --error --exclude .aeion --exclude .git
```

`tools/semgrep/` and `tools/osv/` come from the template: a new Semgrep version arrives with a template
update. Run the dependency scan after it: an entry of `osv-scanner.toml` that the new version no longer
needs is listed as unused, and goes away.

## Tests that reach the network

`apps/adyen-v6-styling/src/options/css-tokens.test.ts` fetches the real `adyen.css` for the
pinned Adyen Web version from Adyen's CDN and fails if the styling panel offers a token Adyen no
longer reads, misses a new one, or shows a wrong default. Offline it fails on the fetch, not on a
regression. Every other test is offline; Adyen calls are tested with a replaced transport.

## The release check

A Docker build is the closest thing to production locally: it installs from the lock in a clean
tree, type-checks, builds, and runs the app's SSR assertion on the standalone server
([Docker and Render](docker-and-render.md)).
