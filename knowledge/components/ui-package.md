---
type: Component
title: "packages/ui: browser-safe components, tokens and Adyen Web setup"
description: "What packages/ui gives every app's pages and client components: design tokens and shell components, the theme bootstrap, the CSRF-aware fetch helper, per-method Adyen Web configuration and the registration of every Adyen Web component."
status: stable
scope: component-ui
tags: [component, ui, adyen-web]
generated:
  by: claude-code/opus-5.6
  at: 2026-12-26T11:50:00Z
sources:
  - resource: ../../packages/ui
    title: "The package: modules and stylesheet"
  - resource: ../../packages/ui/client.ts
    title: "apiClient (Eden), unwrap, apiFetch, readCookie, formatMinorAmount, prettyJson"
  - resource: ../../packages/ui/components.tsx
    title: "AppShell and the shared page components"
  - resource: ../../packages/ui/theme.ts
    title: "THEME_SCRIPT, currentTheme, the storage key and change event"
  - resource: ../../packages/ui/paymentMethods.ts
    title: "Per-method Adyen Web configuration and the wallet error filter"
  - resource: ../../packages/ui/registerPaymentMethods.ts
    title: "Registering every component Adyen Web ships"
  - resource: ../../packages/ui/styles.css
    title: "The light and dark token sets"
  - resource: ../../packages/ui/seasons.ts
    title: "The season calendar: a month ahead, read in UTC"
  - resource: ../../packages/ui/SeasonalAmbience.tsx
    title: "The season's ambience layer, its switch and useSeason"
  - resource: ../../packages/ui/ambience.css
    title: "The canvas layer, the drift and its one-minute settle"
  - resource: ../../packages/ui/ambience-field.ts
    title: "The season's particles on one canvas, and the drift's outline"
  - resource: ../../packages/ui/activity.ts
    title: "The cookieless counts' browser half: the visible-time clock and the keepalive send"
  - resource: ../../packages/ui/ActivityTracker.tsx
    title: "The client component that counts a page's view and visible time"
  - resource: ../../packages/ui/ConsoleShell.tsx
    title: "The /console sign-in, its tabs and consoleCall"
  - resource: ../../packages/ui/ConsoleAnalytics.tsx
    title: "The console's Analytics view: range, KPIs, charts, top pages, daily table and CSV"
  - resource: ../../packages/ui/ConsoleCharts.tsx
    title: "The console's SVG line, column and bar charts"
  - resource: ../../packages/ui/console-figures.ts
    title: "The console's pure figures: KPIs, ticks, durations, flags, CSV, pages"
  - resource: ../../packages/ui/console.css
    title: "The console's styles over its own --console-* names"
  - resource: ../decisions/ADR-036-privacy-first-analytics-and-console.md
    title: "Cookieless analytics and one hardened /console in each app"
  - resource: ../decisions/ADR-029-digital-seasonal-ambience.md
    title: "One season calendar for the apps, and the digital ambience's tokens"
  - resource: ../decisions/ADR-014-every-playground-on-bun-and-next.md
    title: "One Adyen Web and one React across the Bun workspace"
  - resource: ../decisions/ADR-010-one-theme-attribute-and-token-sets.md
    title: "Dark mode is one data-theme attribute over two token sets"
  - resource: ../../apps/adyen-digital/src/components/workbench/FlowWorkbench.tsx
    title: "The focus app's Drop-in and Components usage"
  - resource: ../../apps/adyen-v6-styling/src/options/css-tokens.test.ts
    title: "The only automated check of an Adyen Web surface"
---

# packages/ui

## Intent

The browser-safe half of the shared code: the design tokens and shell every page renders, the theme
bootstrap that runs before paint, the fetch helper that carries the CSRF token, and the Adyen Web
configuration that makes Drop-in and the individual Components look and behave the same in every
playground. Nothing secret is importable from here.

Two boundaries define the package.

- **Design tokens.** Colours and surfaces exist once, as token sets in `styles.css`: light under
  `:root`, dark under `[data-theme="dark"]`, selected by one attribute on `<html>`
  ([ADR-010](../decisions/ADR-010-one-theme-attribute-and-token-sets.md)). Apps layer their own CSS
  on top; they do not define a second palette. The page width tokens live here too (`--page-max`,
  `--page-max-wide`, `--page-max-workbench`, `--page-gutter`, `--measure`; UI policy), and so do
  the `--color-stage*` tokens of a stage that stays Adyen navy in both themes. They were made for
  the digital wiki's story ([ADR-025](../decisions/ADR-025-digital-wiki-guide-notes-and-story.md));
  since [ADR-027](../decisions/ADR-027-digital-wiki-ten-implementation-tips.md) removed it, the
  guide's coach and request are their only users, mapped to the page's own tokens by day. The shared
  `.wiki-*` rules left with the old wiki. The four `--color-season-*` tokens colour the digital
  ambience's particles ([ADR-029](../decisions/ADR-029-digital-seasonal-ambience.md)). Two
  backdrops dim a page under an overlay: `--backdrop` under a sheet, and the denser
  `--backdrop-strong` under a dialog that must be answered (the digital 3D Secure popup), each
  with a light and a dark value. `--color-issuer-page` is a card issuer's page in a whole-screen
  3D Secure challenge: white in both sets.
- **Adyen Web.** This package configures Adyen Web and never wraps it: card fields are rendered by
  Adyen inside its own iframes, so no PAN or CVC enters this code or the DOM around it. The SDK
  version is pinned exactly once, in the root `package.json`'s `workspaces.catalog`, which every
  manifest names as `"catalog:"`, and hoisted once into the root `node_modules`,
  so every app and this package use the same `@adyen/adyen-web` and the same React
  ([ADR-014](../decisions/ADR-014-every-playground-on-bun-and-next.md)).

## Data sources

| Source                                                     | What is read                                                 | Owner               | Freshness                                   |
| ---------------------------------------------------------- | ------------------------------------------------------------ | ------------------- | ------------------------------------------- |
| `adyen_csrf` cookie                                        | The double-submit token, attached to mutating requests       | this server         | per `apiClient` or `apiFetch` call          |
| Same-origin `/api/*`                                       | JSON bodies                                                  | this server         | per call                                    |
| `localStorage["playground-theme"]`, `prefers-color-scheme` | The stored mode (`light`, `dark` or `auto`), else the theme the app names for a new visitor, else `auto`, which follows the system preference | browser | at load, then on toggle and system change |
| `<html data-theme>`, `<meta name="theme-color">`           | What the page currently shows; `<html data-theme-mode>` holds the mode chosen                                | this browser        | read and updated by the theme script        |
| The root catalog, hoisted by `bunfig.toml`                 | `@adyen/adyen-web` 6.50.0 and `react` 19.3.1                 | this repo           | pinned per release                          |
| `packages/platform/markets.ts`                             | `ZERO_DECIMAL_CURRENCIES`                                    | this repo           | static; the only platform import, pure data |
| Adyen's published TEST credentials                         | Card numbers and alternative-method samples in `testData.ts` | Adyen documentation | copied by hand, so it can drift             |
| `styles.css`                                               | The token sets and shared shell, form and button styles      | this repo           | static                                      |

## Inputs

| Module                      | Surface and inputs                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `client.ts`                 | `apiFetch<T>(path, init = {}, profileId?)` takes a path, a `RequestInit` and an optional profile id. `readCookie(name)`; `formatMinorAmount(value, currency)` takes an integer in minor units and an ISO code; `prettyJson(value)`.                                                                                                                                                                                                                                                                                     |
| `components.tsx`            | `AppShell({ title, currentPath, children, compact?, minimal?, nav?, footerAction?, headerActions? })`, `nav` being a list of `ShellLink` (`{ label, href }`); `TestDataAndTools()`; `DisclaimerPage({ appName, repositoryUrl? })`; `ThemeScript({ first? })`; `ThemeToggle()`; `ThemeCycle()`; `TestPill()`; `PlaygroundWordmark({ label })`; `PageHeader({ eyebrow?, title, description, actions? })`; `StatusPill({ children, tone? })`; `EmptyState({ title, description, children? })`; `Field({ label, hint?, htmlFor, children })`; `ColorField({ label, htmlFor, value, onChange })`; `Callout({ title, children, tone?, compact? })`. |
| `paymentMethods.ts`         | `cardConfiguration(countryCode, { enableStoreDetails? })`; `installmentsConfiguration(countryCode)`; `paymentMethodsConfiguration(countryCode, merchantAccount?, options?)`; `isNonFatalWalletError(cause)`; `INSTALLMENT_COUNTRIES` (`BR`, `MX`, `JP`); `SOCIAL_SECURITY_NUMBER_COUNTRIES` (`BR`).                                                                                                                                                                                                                     |
| `registerPaymentMethods.ts` | No inputs and no exports: importing it registers every component class Adyen Web ships.                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `seasons.ts`                | `seasonIdFor(date = new Date())` names the season of a date's UTC day: winter from 21 November, spring from 21 February, summer from 21 May, autumn from 21 August. `isSeasonId(value)`; `SEASON_IDS`; `type SeasonId`. |
| `SeasonalAmbience.tsx`      | Client module. `SeasonalAmbience()` draws the season's particles behind a page, `AmbienceToggle()` is the button that hides or shows them and keeps the choice in `localStorage`, `useSeason()` gives the season of the browser's day or the one `?season=` previews, null until mounted, `useAmbienceHidden()` is true once the reader has hidden the ambience, for an app's own ambient decoration. Its styles are `ambience.css`, which an app imports after `styles.css` |
| `theme.ts`                  | `themeScript(first?)` builds the inline script, `first` being the theme a visitor with no stored choice gets (`"light"` or `"dark"`; anything else is ignored); `THEME_SCRIPT` is `themeScript()` (a string), `currentTheme()`, `THEME_STORAGE_KEY = "playground-theme"`, `THEME_CHANGE_EVENT = "playground-themechange"`, `type Theme = "light" \| "dark"`, `type ThemeMode = Theme \| "auto"` (what is stored).                                                                                                                                                                                                                                                                                                                                               |
| `testData.ts`               | `TEST_CARDS` (`{ scheme, note?, pan, expiry, cvc }`), `ALT_METHODS` (`{ name, value?, note?, detail?, disclaimer? }`), `KLARNA_DOCS`.                                                                                                                                                                                                                                                                                                                                                                                   |
| `activity.ts`, `ActivityTracker.tsx` | Client. `ActivityTracker({ path })` counts the page at `path` ([ADR-036](../decisions/ADR-036-privacy-first-analytics-and-console.md)): a `view` on mount and on each new `path`, then the visible seconds (`VisibleClock`, whole seconds, the remainder kept) as a `ping` every `PING_MS` (60 s), when the page is hidden and on `pagehide`, by `fetch` with `keepalive` and the `adyen_csrf` token to `POST /api/activity`. No `/console` page counts (`countedPath`); a page without the CSRF cookie sends nothing; the same view sent twice within 2 s (React's development double effect) counts once. |
| `ConsoleShell.tsx`          | Client. `consoleCall(path, { method?, body? })` calls `/api/console/*` with `X-Console: 1`, the CSRF token on changes and `cache: "no-store"`, and answers `{ data?, error?, status }` (429 says how many minutes to wait). `ConsoleShell({ appName, tabs })` asks `/status` first, then shows the sign-in (a password of 16 characters or more) or the tabs and Sign out; `AnalyticsConsole({ appName, app })` is that shell with the Analytics view alone. |
| `ConsoleAnalytics.tsx`, `ConsoleCharts.tsx`, `console-figures.ts`, `console.css` | `ConsoleAnalytics({ load, app })`: `load(rangeDays)` answers the report. A range row (7d, 30d, 90d, 1y, 2y) scopes everything under it and keeps the old figures dimmed until the answer comes; tiles (unique visitors summed by day, pageviews, average session with the median of the daily medians, tests per visitor and per visitor who ran one, total tests, and an app's `figures`: `likes`, `newFeedback`); two-line charts of visitors and pageviews and of average and median session (`--color-chart-1`, `--color-chart-2`), a column a day of tests, bars of visitors by tests run (0, 1, 2–5, 6+) and by country (flag, English name, count, share; nine countries and "Other countries" past ten; Unknown named), the top 20 pages, and the days newest first, ten a page, as cards under 760 px, with a CSV of every day of the range. A chart's plot is a slider over the days (arrow keys, Home, End, the pointer), its readout line naming the day and its values. |
| `useCopy.ts`                | `useCopy()` returns `{ copied, copy(value, { raw? }) }`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

`StatusPill` tones are `neutral`, `positive`, `warning`, `danger` and `info`; `Callout` tones are
`info`, `warning` and `danger`. `ColorField` accepts `#rgb` or `#rrggbb` and only pushes a typed
value upstream once it matches.

What the configuration sends, per method: card and scheme share the card configuration (brand icon,
holder name required, no billing address, CVC visible and unmasked, placeholder hints, the social
security number field in Brazil, installments in Brazil, Mexico and Japan); Apple Pay asks for an
email; Google Pay uses `buttonType: "checkout"`, Mastercard/Visa/Amex and the fixed Business Console
merchant id `0023022202`, with the active profile's merchant account as `gatewayMerchantId`; PayPal
is a vertical black button; the three Klarna variants render without the Klarna widget; iDEAL and
SEPA show their bank image. `apiFetch` sends `Accept: application/json`,
`Content-Type: application/json` when there is a body, `X-CSRF-Token` from the `adyen_csrf` cookie
on anything but `GET`/`HEAD`, and `X-Profile-Id` when a profile id is given, always with
`credentials: "same-origin"`.

## Outputs

- **Rendered shell.** `AppShell` emits a skip link, a glass header at the top of the page that
  scrolls with it (wordmark and environment pill, Home and Back Office, the testing-dataset menu,
  the theme toggle, settings, and a menu on mobile) and a one-line footer (Adyen Web and Checkout
  API versions, Wiki, Adyen docs, Disclaimer, the environment pill when the header has none, and
  the app's own `footerAction` after the links when one is given, in the source as on screen;
  under 700 px a hairline, then the links with the `footerAction` closing their row (on its own
  row under 380 px), then the pill and versions, all on the text's left edge, as the owner asked on
  2026-11-29). With `minimal`, as in digital,
  the header is one centred glass capsule, the same on every page (owner, 2026-11-29, after
  Apple's guidelines): the app's `nav` links (Home and Back Office when it gives none), a
  hairline, the app's own `headerActions` when it gives any (digital: Feedback, ADR-037; each a
  `.shell-dock__action`, an icon and a word, the word said only to screen readers under 760 px),
  `ThemeCycle` and a settings link, each control at least 44 px tall. The link whose
  path matches `currentPath` carries `aria-current="page"`; a link to another site opens a new
  tab with `noopener noreferrer`, an arrow and "(new tab)" in its accessible name. Under 760 px
  the links fold into a `<details>` menu whose button is named after the current link ("Menu"
  when none matches), so the capsule fits a phone. The page content
  sits in `<main id="main-content">`. The header, `<main>` and the footer share one centred column,
  `--page-max` wide (1140 px) inside `--page-gutter` margins; a page widens all three at once by
  setting `--page-max` on `body`.
- **Other page pieces.** `PageHeader` (eyebrow, title, description, actions), `StatusPill`,
  `EmptyState`, `Field`, `ColorField`, `Callout`, the `TestDataAndTools` menu (which hides the
  Chrome extension link on touch and narrow screens), the playground wordmark (deliberately not an
  Adyen logo) and `TestPill` (it reads "Sandbox" and is always visible). `DisclaimerPage` renders
  the sections No real money, no real cards; Not an Adyen product; If you reuse any of it; No
  warranty, no liability.
- **Theme.** `ThemeScript` renders an inline script element, never text, so the stored or system
  theme is applied before first paint; it also sets `aria-checked` on every `[data-theme-toggle]`
  and updates the `theme-color` meta. A choice is one of three modes, `light`, `dark` or `auto`
  (the system's theme, followed as it changes); the script writes the theme on `<html data-theme>`
  and the mode on `<html data-theme-mode>`. Two controls change it, both by event delegation, so
  no client component is involved: `ThemeToggle` (`[data-theme-toggle]`, a two-way switch that
  stores the other theme) and `ThemeCycle` (`[data-theme-cycle]`, one button that turns through
  auto, light and dark; the script names it "Dark theme. Switch to auto theme" and CSS shows the
  icon of `data-theme-mode`). `currentTheme()` returns `"light"` during SSR. With `first`, a
  visitor with no stored choice gets that theme whatever the system prefers, and the page follows
  the system only once they choose auto (adyen-digital passes `"dark"`); only the two theme names
  ever reach the script's text.
- **`apiClient<App>(profileId?)`.** Eden's treaty for the app's Elysia `App` type on the page's
  origin, sending the `adyen_csrf` cookie's value as `X-CSRF-Token` and the selected profile as
  `X-Profile-Id`, read per call; `parseDate: false` keeps timestamps the strings the server sent
  (Eden's Date objects broke the timeline sort). `unwrap(result)` returns `data` or throws like
  `apiFetch`, and rethrows fetch's own `TypeError` when no answer arrived (Eden reports it as 503).
- **First call alone.** `firstCallAlone(send)` wraps the fetch that `apiClient` (as Eden's
  `fetcher`) and `apiFetch` use: a page's first API call goes alone, the calls made before its
  OK answer wait for it, and after that every call leaves at once. The first `/api/*` answer a
  route gives sets the visitor's session cookie, and calls sent together without it would each be
  given a session, so a card saved through one of them would be listed for none
  ([ADR-026](../decisions/ADR-026-shopper-reference-per-visitor-session.md)). A first call that
  failed, or that was refused (the rate limit, Basic Auth and the CSRF check answer before a
  session is made, so without the cookie), lets the next one lead, and the others wait for that
  one. The client sets no timeout: a first call that never settles keeps the others waiting until
  the page is reloaded.
- **`apiFetch`.** The parsed body as `T`. A non-OK answer throws `Error` with the server's `error`
  string, else `Request failed (<status>).`; an unparseable body becomes
  `{ error: "Invalid server response." }`, thrown when the answer was also non-OK.
- **Formatting.** `formatMinorAmount` divides by 100 unless the currency is in
  `ZERO_DECIMAL_CURRENCIES`, then formats with `Intl.NumberFormat`; `prettyJson` is two-space JSON.
  `readCookie` returns `undefined` when there is no `document`.
- **Adyen Web.** `paymentMethodsConfiguration` returns a plain object keyed `card`, `scheme`,
  `applepay`, `googlepay`, `paypal`, `klarna`, `klarna_account`, `klarna_paynow`, `ideal`,
  `sepadirectdebit`. `isNonFatalWalletError` answers `true` for `SCRIPT_ERROR`, `SDK_ERROR` and
  `CANCEL`, so a wallet SDK that cannot load or a shopper closing the sheet does not stop the flow.
- **Registration.** Importing `registerPaymentMethods.ts` calls
  `AdyenCheckout.register(...Object.values(components))` once, for every method Adyen Web ships, so
  a method newly enabled in the Customer Area renders without a code change.
- **Copying.** `useCopy` writes the value to the clipboard, flags it as copied for 1.6 s and strips
  spaces unless `raw` is set.

### Refusals

| Refusal                                                     | Result                                                                          |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------- |
| A mutating `/api/*` call from `apiFetch` without its cookie | 403 from the server, surfaced as a thrown `Error`                               |
| A non-OK API answer                                         | thrown `Error` with the server's message                                        |
| A response body that is not JSON                            | `{ error: "Invalid server response." }`, thrown when the answer was also non-OK |
| Clipboard permission denied                                 | nothing is thrown and the value stays readable                                  |
| A half-typed hex colour                                     | no `onChange`, so the upstream value does not blank out                         |

## Invariants

This package's test files are `testData.test.ts` (invariant 6), `client.test.ts` (invariant 7),
`theme.test.ts` (invariant 8), `components.test.tsx` (invariants 1 and 9), `seasons.test.ts`
(the calendar, ADR-029), `ambience-field.test.ts` (the particle counts, the fades, the drift's
outline, and the store's copy of the field kept equal), `activity.test.ts` (the visible-time clock,
the console never counted, the store's tracker on the same clock) and `console-figures.test.ts`
(the KPIs, ticks, durations, flags, CSV and pages, and the store's copies of the console view kept
equal below their headers).
Each invariant names the check that actually holds it, and says when only one half is covered.

1. Every app's rendered page contains a `<main>` element and the TEST marker —
   `bun run ssr:assert` (`tools/build/assert-built-ssr.ts`, run per app). That check looks for the
   word TEST anywhere in the HTML, which the document title satisfies on digital and styling now
   that their pill reads "Sandbox". The pill itself is held by `packages/ui/components.test.tsx`:
   `AppShell` renders it exactly once, in the footer when the header is the capsule. The styling
   page renders `TestPill` itself, and no test holds that one.
2. These modules type-check under React's JSX settings, and each app bundles them for the browser
   without a server-only import — `bun run types` and `bun run build`.
3. The mutation contract `apiClient` and `apiFetch` implement is enforced server-side: a request without a matching
   `adyen_csrf` cookie and `X-CSRF-Token` header gets 403 and no cookies, so the helper's header is
   load-bearing — `packages/platform/security.test.ts` "CSRF still rejects a cross-origin POST that
   carries a valid token" and "a rejected POST issues no cookies, so it cannot replace bootstrap's
   CSRF token". The client half is not unit-tested.
4. The Adyen Web token surface the styling workbench offers on top of these tokens matches the real
   `adyen.css` of the pinned SDK, so a version bump cannot silently drop or rename a token —
   `apps/adyen-v6-styling/src/options/css-tokens.test.ts`, the only automated check of an Adyen Web
   surface.
5. The zero-decimal set that `formatMinorAmount` branches on is exactly the currencies without a
   minor unit — `packages/platform/markets.test.ts` "zero-decimal currencies are never given
   fractional minor units". The formatter's own branch has no test.
6. The agentic store's copy of the TEST cards (`apps/adyen-agentic-commerce/src/lib/testCards.ts`,
   kept apart because that image carries no package source) holds only cards of `TEST_CARDS`,
   value for value — `packages/ui/testData.test.ts`. Whether `TEST_CARDS` itself is current is
   not checked.
7. A page's first API call goes alone and the calls made meanwhile follow its OK answer; a first
   call that failed or was refused lets the next one lead — `packages/ui/client.test.ts`, its three
   tests. Seen in a
   browser on 2026-11-28: on `/sessions` the checkout's `/api/digital/sessions` call left when
   `/api/bootstrap` had answered.
8. The theme a page opens in is the stored mode, else the theme the app names, else auto, which is
   the system's; a page follows a system change only in auto; the cycle button turns auto, light,
   dark and stores each, the two-way switch stores the other theme, and a browser that refuses
   storage still switches for the page; nothing but `"light"` or `"dark"` reaches the script's
   text, and the `ThemeScript` element holds one of three texts built when the module loads, so a
   caller's value only chooses between them — `packages/ui/theme.test.ts`, which runs the inline
   script against a stand-in page and renders the element for each value and a hostile one. That
   no prop flows into the element is held by CI's `sast-scan` job, not by a unit test: what the
   element renders could not tell. The same test file only gives an early warning, by looking in
   the component's source for the two shapes that scan refused (a call to the text builder, a
   call's result handed to the element). Which icon the button shows is CSS and is not
   unit-tested.
9. The capsule header marks the section being read with `aria-current="page"`, in its row and in
   its phone menu, and names the menu after it ("Menu" when the page is no section); a section on
   another site opens a new tab with `noopener noreferrer` and says so in its name; the capsule
   carries the three-mode theme button and no two-way switch — `packages/ui/components.test.tsx`,
   on the server's markup. The fold under 760 px is CSS and is not unit-tested.

## Determinism

**Deterministic** for everything rendered from props: `AppShell` and the other components are pure
functions of their props and `currentPath`, the configuration builders are pure functions of the
country, merchant account and options, and `formatMinorAmount` and `prettyJson` depend only on their
arguments. The theme is deterministic for a given stored choice, app default and system preference, applied by
one script before paint rather than by hydration.

**Bounded** at the network edge: `apiFetch` parses JSON and returns it as `T` under the server's
contract; an unreadable body is reported as `Invalid server response.`, never treated as an empty
object. `isNonFatalWalletError` narrows an unknown cause to three known names, and anything else
stays fatal.

**Adaptive** is not used: no model, no generated markup and no free-text authority in this package.

## Acceptance checks

```bash
bun run types           # every component and helper type-checks
bun run build           # the apps bundle this package for the browser
bun run ssr:assert      # <main> and the TEST marker in every built page
bun run test            # the server-side half of the CSRF contract, and the market fixtures
bun run check           # the full gate
```

## Out of scope

- Any secret: no API key, HMAC key, bearer token or server session is importable here.
- Collecting card data or touching Adyen's iframes; Adyen Web owns those fields.
- Calling Adyen directly; every call goes through this server's `/api/*`.
- Defining a second theme mechanism, palette or CSS-in-JS layer.
- Bundling a second copy of Adyen Web or React, or choosing its version locally.
- App-specific layout, copy or routes; those live in `apps/<app>/`.
- Guaranteeing that the published test credentials in `testData.ts` stay current.
