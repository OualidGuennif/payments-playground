# Security

These are TEST playgrounds. They are built so that a leaked screenshot, a forked repo or a public
URL costs you nothing, but they are not a PCI-certified platform and not a production secret store.

**If you fork this, read the checklist and nothing else is mandatory.**

## Forking checklist

1. **Never put LIVE credentials in it.** The app rejects LIVE endpoints and any client key that does
   not start with `test_`, but do not lean on that, treat it as a seatbelt, not a policy.
2. **Set `PROFILE_ENCRYPTION_KEY`** before deploying anywhere. It is the server's half of the key
   that seals merchant profiles at rest, and it is required on Render.
3. **Set `PUBLIC_ORIGIN`** to the exact host browsers will use. It anchors the CSRF origin check;
   get it wrong and every mutation returns 403.
4. **Set `SESSION_SIGNING_SECRET`** to something random. It signs the session and CSRF cookies.
5. **Turn on `PLAYGROUND_BASIC_AUTH_USER` / `PLAYGROUND_BASIC_AUTH_PASSWORD`** if you want the
   whole playground private. Basic Auth is optional and off by default; a public deployment works
   without it, because a merchant's own profile is usable only from the browser that saved it.
6. **Rotate your Adyen TEST API key** if you ever pasted it somewhere shared.
7. **Never bake a `.env` into an image.** The repo's `.dockerignore` keeps every `.env`,
   `.env.local` and SQLite file out of the build context; pass credentials with `--env-file` or your
   host's environment, and keep that file if you change the Dockerfiles.

Everything below explains why those exist and what they do not cover.

## What stays on the server

`ADYEN_API_KEY`, `ADYEN_HMAC_KEY`, `ADYEN_DEVICE_API_KEY`, the agentic bearer token and the webhook
Basic Auth credentials are read in `packages/platform/config.ts` and used only inside `api.ts` route
handlers. They are never imported from an island, so they cannot reach a browser bundle.

`ADYEN_CLIENT_KEY` is the one credential the browser needs. It is sent only when it starts with
`test_`.

The rule to keep: **anything under `islands/` is public**. If you add a secret, it belongs behind an
API route.

## Card data

Only Adyen Web Drop-in, Components, secured fields and stored-payment-method identifiers are used.
The card number, expiry and CVC live inside Adyen-hosted iframes and never touch this backend.

The API-only flow demonstrates the contract using Adyen's encrypted blobs. **Using it does not by
itself reduce your PCI obligations**, that depends on your integration and your assessor, not on
this repo.

`packages/platform/sanitize.ts` rejects anything that looks like a raw PAN or CVC before it can be
stored or logged. That is a backstop for a mistake, not a licence to send card data.

## Controls in place

**Credentials and configuration**

- LIVE endpoints and non-`test_` client keys rejected outright
- a permanent environment pill that reads "Sandbox" on every page (header, or footer on digital
  and styling), mobile included,
  so a screenshot is never ambiguous
- a merchant's own profile sealed with AES-256-GCM under a key from two halves, one on the server
  and one only in the saving browser's HttpOnly cookie
  ([ADR-024](../knowledge/decisions/ADR-024-profiles-sealed-with-a-browser-key.md))
- a merchant's own profile listed, used and deleted only by that browser; every other browser gets
  the default profile
- the default profile comes only from environment variables and cannot be deleted from the UI
- the profile menu reports `configured` or which fields are missing, never the values

**Requests**

- signed, HttpOnly session cookie (`SameSite=Strict`, `Secure` over HTTPS)
- double-submit CSRF token on every `/api/*` mutation, with a same-host origin check
- optional Basic Auth over the whole playground; ten wrong passwords from one address (an IPv6 /64)
  refuse it for fifteen minutes
- in-memory rate limiter
- security headers on every response, with a Content-Security-Policy built from Adyen's
  recommended configuration: scripts, styles and fonts from listed hosts only, frames, images,
  connections and form posts left open for 3D Secure and the wallets, no plugin content, no
  framing. It allows inline scripts, so it is not a defence against script injection (see
  [ADR-035](../knowledge/decisions/ADR-035-content-security-policy-from-adyens-list.md)); and
  `Strict-Transport-Security: max-age=31536000` on the three Next.js apps, without
  `includeSubDomains` or `preload`; `render.yaml` sets the same header on the static landing, which
  sends it only once the Blueprint is synced in Render's dashboard

**Webhooks and replay**

- standard and header HMAC validation; a merchant's own profile requires its HMAC key, and its
  webhooks are verified and applied once its browser comes back, never before
- Settings recommends OAuth 2.0 on the webhook endpoint in production, as Adyen does, on top of
  HMAC
- webhook deduplication and idempotent lifecycle actions, enforced by unique database constraints

**Logging**

- recursive redaction of sensitive keys, with payload truncation
- explicit rejection of raw card data

## The agentic store's Ask agent

A chat on the agentic store runs a language model for anyone who visits
([spec](../knowledge/components/ask-agent.md),
[ADR-018](../knowledge/decisions/ADR-018-ask-agent-flue-in-process.md)). The threats and their
controls:

| Threat                                                   | Control                                                                                    |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| A model key leaks                                        | Keys only in server variables; no key, model or effort in any browser answer               |
| Prompt injection takes over the agent                    | It holds no privilege: only the store's MCP tools, with no token or the shopper's own grant |
| Injection hidden in text (tag, bidi, zero-width characters) | Stage 1 removes or refuses them before any model sees the text                           |
| Off-topic use or abuse of a paid model                   | LLM guard, score per session, call cap per message, budgets per session and per day       |
| A shopper pastes a card number, IBAN or password         | Stage 1 replaces it before any model, log or transcript                                    |
| The agent is talked into a payment                       | Payment tools exist only for a connected, signed-in shopper in normal mode; the grant's budget and step-up apply |
| The answer leaks the prompt or sends shoppers elsewhere  | Canary check, off-site links removed, unknown amounts masked                               |
| Someone reads another shopper's conversation             | Random session id in an httpOnly cookie, stored hashed; sign-out ends the session          |
| Guessing the console or voice password                   | 5 tries per 15 minutes per address (console: per IPv6 /64); the console needs a 16-character password |
| A voice call runs up costs                               | Minutes cap per session and per day; the password `adyentic` is a demo gate, not protection |

Not covered: a provider's own retention of prompts, and a determined attacker spreading requests
over many addresses (the daily budget bounds the cost).

## Profiles and secrets

Profiles added through the UI are posted straight to the backend, sealed, and never returned in
clear. The server generates a random key for each, hands it to the browser in an HttpOnly,
`SameSite=Strict` cookie and keeps no copy; HKDF-SHA256 mixes it with `PROFILE_ENCRYPTION_KEY` into
the AES-256-GCM key. Someone holding the database and the server's environment together still
cannot open a profile. Deleting one is irreversible, and so is losing the cookie: add the profile
again.

What it does not cover: the browser's key travels inside its own requests, so code running on the
live server while a merchant uses the playground could read the keys in use. Restrict who can
reach your hosting dashboard. Rotating `PROFILE_ENCRYPTION_KEY` means recreating every stored
profile; there is no automatic re-encryption.

**Cryptography in use, measured 2026-11-27.** AES-256-GCM at rest (a 256-bit key keeps a 128-bit
margin against quantum search); HMAC-SHA256 for webhooks, CSRF and signed cookies. Cloudflare's
edge negotiates the hybrid post-quantum key agreement X25519MLKEM768 with browsers that support
it; calls to Adyen's TEST API use X25519, Adyen's choice. Post-quantum key agreement protects a
connection, not stored data, so the store does not use ML-KEM.

## Supply chain

A new version waits 14 days before anything adopts it, because a hijacked release is usually
caught and pulled within days.

- **Bun packages.** `bunfig.toml` sets `minimumReleaseAge` to two weeks, so `bun install` does not
  resolve a younger version. An exclusion there names the package, the owner's reason and the date
  it can go.
- **Lockfile.** CI and every Dockerfile run `bun install --frozen-lockfile`; a change to
  `bun.lock` comes through a reviewed commit.
- **Pins.** GitHub Actions are pinned to full commit SHAs and the Docker base images to
  `@sha256:` digests.
- **Renovate.** `.github/renovate.json` holds its pull requests for the same 14 days. For any security
  advisory the pull request opens at once, with the `cve-fast-lane` label and the CVE or GHSA it
  fixes. Before the 14 days are over it is merged only if the flaw is critical, or with the owner's
  approval for that case (as for `cross-spawn` 7.1.2). It always needs green CI and the owner's
  merge.

## What this does not protect against

Stated plainly, so you can decide whether it matters for your fork:

- **The rate limiter is per-process.** Multiple replicas do not share counters.
- **The agentic store's Pay step tells whether an email has an account** (ADR-020): only to its own
  pages, with a custom header, 15 checks per address per 15 minutes and a timing floor. Someone
  spreading checks over many addresses can still test more emails.
- **SQLite and encrypted profiles do not fit multiple replicas** without coordination you would have
  to add yourself.
- **Platform logs, backups, operator access and DDoS protection are your host's job**, not this
  repo's.
- **CSRF protection assumes a same-site deployment.** Serving the API on a different origin than the
  UI needs a different design.
- **There is no authentication model beyond optional Basic Auth.** Anyone who can reach the URL can
  use the playground with its default profile, and the Back Office lists every order.
- **Anyone can crowd the shared store.** New orders push older ones out of the 70 kept per
  playground. Forged webhooks naming an order made under a stored profile fill that profile's 200
  waiting slots; until its browser comes back and settles them (the forged ones are recorded as
  invalid), its genuine webhooks are refused and Adyen retries them.
- **Orders made under a profile that is gone keep their last state.** Once a profile is deleted, or
  was removed at the upgrade to ADR-024, its webhooks cannot be verified and are recorded as
  invalid; adding it again creates a new profile, not the old one.

None of this is a reason to point it at LIVE credentials, including if you find a way around a
control listed above.

## Reporting something

If you find a problem in this repository, open an issue with enough detail to reproduce it. Do not
include real credentials in the report, TEST ones included.

Vulnerabilities in Adyen's own products go to Adyen's responsible disclosure programme, not here.
