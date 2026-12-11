---
type: Decision
title: "ADR-036: Cookieless, privacy-first analytics and one hardened /console in each app"
description: "Owner, 2026-12-11: the three playgrounds count visitors, time on page, tests per user and countries on the server, in SQLite, without a cookie, a raw IP or an outside service, and show them in a password-protected /console in each app."
tags: [decision, analytics, privacy, console, security]
status: stable
generated:
  by: claude-code/opus-5.5
  at: 2026-12-11T15:00:00Z
sources:
  - id: agentic-console
    resource: ../../apps/adyen-agentic-commerce/src/server/ask/console-api.ts
    title: "The agentic store's console routes, the model the two other consoles follow"
  - id: client-address
    resource: ../../packages/platform/security.ts
    title: "clientAddress and clientKey: the address and the IPv6 /64 a client counts under"
  - id: render
    resource: ../../render.yaml
    title: "CONSOLE_PASSWORD declared on the three services, never synced from the file"
---

# ADR-036: Cookieless, privacy-first analytics and one hardened /console in each app

**Context.** The owner wants to know who uses the playgrounds (2026-12-11): unique visitors, time
spent, how many tests a visitor runs, and from which country, over up to two years. The apps are
TEST playgrounds open to anyone; a third-party analytics script, a tracking cookie or a stored IP
address would cost more trust than the numbers are worth.

**Decision.**

- **Counted on the server, in each app's SQLite.** A visitor of the day is
  `hmac-sha256:daily:<hex>` of the client key (`clientKey(clientAddress(request))`, an IPv6 /64
  as one client) and the user agent's family, keyed by a random 256-bit salt made for that UTC day.
  No raw IP is ever written. When the day turns, the first write or console read folds every
  finished day into daily totals, then deletes that day's visitor rows and its salt: from then on
  nobody, the server included, can link two days or recompute a hash. Totals older than 730 days
  are deleted.
- **Country from Cloudflare only.** `CF-IPCountry`, accepted when it is two capital letters and
  not `XX` or `T1`; anything else is recorded as `Unknown`. No language guess, no lookup service.
- **Bots and the app's own probes are not visitors.** A user agent naming a bot, crawler, spider,
  headless browser, curl, wget, python-requests, Go's HTTP client or Render is skipped, and so are
  `/healthz`, `/api/health` and `/console`.
- **Activity.** Each app's root layout mounts an `ActivityTracker` that posts to
  `POST /api/activity` (a neutral name, so privacy lists do not block the playground's own call),
  through the app's CSRF and same-origin checks: a view on load and on each route change, then the
  visible time, sent every 60 s and when the page is hidden, 0 to 1,800 s a post and at most six
  hours a visitor a day. `fetch` with `keepalive`, since `sendBeacon` cannot carry the CSRF header.
- **Tests counted where they happen.** The server's payment handlers count a test for the visitor:
  digital's sessions, payments, payment links, MIT and API-only payments; styling's session; the
  store's checkout payments.
- **One /console a app, the agentic store's model.** Without a `CONSOLE_PASSWORD` of 16 characters
  or more, `/console` and `/api/console/*` answer 404. The password is compared in constant time,
  five wrong tries in 15 minutes per client (/64) answer 429 with `Retry-After`, and a sign-in is a
  32-byte random token stored as `sha256:<hex>` for 8 hours in an HttpOnly, SameSite=Strict cookie,
  Secure over HTTPS. Every change needs `X-Console: 1` and the app's own `Origin` (digital and
  styling add their CSRF token). Every console page and answer carries
  `X-Robots-Tag: noindex, nofollow` and `Cache-Control: private, no-store`.
- **Charts without a library.** The console draws its charts as SVG in the design tokens: visitors
  and pageviews, session time (average and median), tests per user, and countries.

**Not chosen.**

- A hosted analytics service or its script: it would see every visitor, and a strict content
  security policy would have to let it in.
- A first-party cookie to tell visitors apart across days: the daily salt gives a fair count of a
  day without letting anyone follow a person from one day to the next.
- IP geolocation from a database or an API: Cloudflare already answers, and a dependency would
  have to be installed and kept current.

**Consequences.** A visitor who changes network in a day counts twice, and one using several
browsers of the same family behind one address counts once. Unique visitors over a range are the
sum of daily uniques. Local runs without Cloudflare record every visit as `Unknown`.
