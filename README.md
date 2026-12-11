# Payments Playground

### [payments-playground.com](https://payments-playground.com)

Three Adyen Sandbox playgrounds.

[![CI](https://github.com/OualidGuennif/payments-playground/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/OualidGuennif/payments-playground/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/OualidGuennif/payments-playground)](https://github.com/OualidGuennif/payments-playground/releases)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-blue.svg)](./LICENSE)
![Adyen: Sandbox only](https://img.shields.io/badge/Adyen-Sandbox%20only-0abf53.svg)

> [!WARNING]
> Adyen Sandbox (TEST environment) only. Never enter production credentials. These are proofs of concept: none is
> a reference or certified integration, and none is meant for production. Read the
> [disclaimer](#disclaimer) before you reuse any of it.

## The 3 playgrounds

| Playground       | Open it                                                                    | What it does                                                    | Status                    |
| ---------------- | -------------------------------------------------------------------------- | --------------------------------------------------------------- | ------------------------- |
| Drop-in Styling  | [styling.payments-playground.com](https://styling.payments-playground.com) | Themes the Adyen Web Drop-in live and exports JSON or CSS       | Ready                     |
| Digital Checkout | [digital.payments-playground.com](https://digital.payments-playground.com) | Sessions, Advanced, API only, MIT, Pay by Link, a back office   | Ready                     |
| Agentic Commerce | [agentic.payments-playground.com](https://agentic.payments-playground.com) | A fashion store that people and AI agents both buy from         | In progress, est. Q1 2027 |

"Ready" means usable as a playground. The front page at
[payments-playground.com](https://payments-playground.com) is `apps/landing`, plain HTML.

## The 5 journeys

The agentic store, Atelier Velune, has 5 journeys into one checkout paid on Adyen Sandbox. No agent
handles a card number, a password or a code.

| Journey  | Driver                           | Payment                                                |
| -------- | -------------------------------- | ------------------------------------------------------ |
| Store    | You                              | Checkout page (Adyen Drop-in), or an express wallet    |
| Ask Lune | Lune, the store's chat           | Checkout page, a wallet in the chat, or a saved card   |
| WebMCP   | The agent in your browser        | Adyen's hosted page, from a link                       |
| MCP app  | A chat assistant such as ChatGPT | Adyen's hosted page, or a saved card within a budget   |
| Poppy    | An agent with its own identity   | Same as MCP app                                        |

[Docs](https://agentic.payments-playground.com/docs) draws each journey message by message.
[Agents](https://agentic.payments-playground.com/agents) gives the MCP address to paste into an
assistant.

## Run locally

Needs Bun 1.4.5. The repository checks also need Python 3.12 or later (3.14.1 excluded).

```bash
bun install
bun run dev:all
```

Digital runs on [localhost:8001](http://localhost:8001), Agentic on
[localhost:8003](http://localhost:8003), Styling on [localhost:8004](http://localhost:8004). For
one app: `dev:digital`, `dev:agentic` or `dev:styling`.

Copy `apps/<app>/.env.example` to `apps/<app>/.env` and fill in your TEST values. The browser
receives the publishable TEST client key and nothing else.

## Commands

```bash
bun run check           # everything CI runs: knowledge, links, health, types, tests, builds
bun run test            # unit and integration tests
bun run build           # three production builds
bun run verify          # build, start the standalone servers, check /healthz and the pages
bun run docs:links      # knowledge sources and Spec: pointers, both ways
bun run repo:health     # source-size, comment and folder caps
bun run template:test   # the template suites (hooks, context, links, loops)
```

For one app: `bun run --cwd apps/adyen-digital <dev|build|test|start|typecheck>`. `start` serves
the last build. CI runs `check` on pull requests and on `main`.

## Stack

| Dependency           | Version | Used for                                          |
| -------------------- | ------- | ------------------------------------------------- |
| Bun                  | 1.4.5   | Runtime, package manager, test runner             |
| Next.js              | 16.5.0  | Pages, route handlers, standalone build           |
| React                | 19.3.1  | Server and client components                      |
| Elysia               | 1.4.32  | API router behind each app's `/api/*` handler     |
| Eden                 | 1.4.10  | Typed browser client for that API                 |
| Adyen Web            | 6.48.1  | Client-side components                            |
| `@adyen/api-library` | 32.3.0  | Server-side calls, over its own node:https client |
| Flue                 | 2.3.1   | Runs the store's Ask agent in its own process     |
| Pi (`pi-ai`)         | 1.7.0   | The Ask agent's model providers, no LiteLLM       |
| Checkout API         | v72     | Explicit TEST endpoints                           |

## Layout

```
apps/adyen-digital/          online checkout and its back office
apps/adyen-v6-styling/       Drop-in theming workbench
apps/adyen-agentic-commerce/ the store people and AI agents buy from
apps/landing/                static front page
packages/platform/           server only: Adyen client, SQLite, security, state machine
packages/ui/                 browser-safe: components, tokens, Adyen Web configuration
knowledge/                   architecture, decisions, runbooks, verified state
tools/                       dev, build and start scripts, checks, hooks
docs/                        SECURITY.md and KNOWN_LIMITS.md
```

## Deploy

Docker images build from the repository root, each with a `HEALTHCHECK` on `/healthz`:

```bash
docker build -f apps/adyen-digital/Dockerfile -t digital-checkout:test .
docker run --rm --env-file apps/adyen-digital/.env -p 8000:8000 digital-checkout:test
```

On Render, create a Blueprint from the root `render.yaml` and add your TEST credentials in the
dashboard. Let Render generate `PROFILE_ENCRYPTION_KEY` and `SESSION_SIGNING_SECRET`. Add the
deployed HTTPS origin to the client key's allowed origins and point your TEST webhook at
`/webhook`. Set `PUBLIC_ORIGIN` if a service name differs from the default.

Storage is SQLite in WAL mode on a persistent disk, for a single instance. The schema is
`packages/platform/migrations/001_initial.sql`.

## Documentation

- [Knowledge base](./knowledge/index.md): architecture, decisions, runbooks.
  [AGENTS.md](./AGENTS.md) is the short version for coding agents.
- [Command reference](./command.md)
- [Security and threat model](./docs/SECURITY.md)
- [Known limits](./docs/KNOWN_LIMITS.md)
- [Changelog](./CHANGELOG.md)
- In the apps: `/wiki` in Digital, `/docs` in the agentic store.

References: [Next.js](https://nextjs.org/docs), [Elysia](https://elysiajs.com),
[Flue](https://www.npmjs.com/package/%40flue/runtime), [Pi](https://www.npmjs.com/package/%40earendil-works/pi-ai),
[Adyen Web](https://www.npmjs.com/package/%40adyen/adyen-web),
[Node API library](https://www.npmjs.com/package/%40adyen/api-library?activeTab=versions),
[Checkout API v72](https://docs.adyen.com/api-explorer/Checkout/72/post/sessions),
[HMAC](https://docs.adyen.com/development-resources/webhooks/secure-webhooks/verify-hmac-signatures)
and [idempotency](https://docs.adyen.com/development-resources/api-idempotency).

## Disclaimer

**Purpose.** Everything in this repository exists to demonstrate, explore and test Adyen
integrations against the Adyen **TEST** environment. It is written for learning, prototyping and
proofs of concept. It is not a product, not a template to ship, and not a certified or reference
integration, including the parts marked _Ready_, which means "usable as a playground", not
"production-grade".

**Not an Adyen product.** This is an independent personal project. It is not built, reviewed,
endorsed or supported by Adyen, and it is not covered by any Adyen support agreement or SLA. Adyen's
own documentation and Customer Area are the authoritative sources; where this repository and Adyen
disagree, Adyen is right.

**Merchant responsibility.** If you take anything from here into your own systems, you alone are
responsible for the result. That includes, without limitation:

- PCI DSS scope, obligations and validation for your integration
- regulatory compliance, including PSD2/SCA, consumer protection, tax and local payment rules
- security review, penetration testing, secret management, access control and monitoring
- data protection and privacy, including GDPR obligations for any personal data you process
- correctness, availability, reliability and error handling of your own payment flows
- your commercial agreement with Adyen and with every payment method you enable

Nothing here reduces those obligations, and no control in this code should be relied on as a
compliance measure.

**No warranty, no liability.** This project is provided **"as is"**, without warranty of any kind,
under the [MIT Licence](./LICENSE). The authors and contributors accept no liability for any claim,
damage, financial loss, chargeback, outage, regulatory penalty or other consequence arising from its
use, whether in test or in production.

**Never use LIVE credentials.** The code refuses LIVE endpoints and non-`test_` client keys, but
that is a convenience guard, not a guarantee. Pointing any of this at a production account is
entirely at your own risk. See [SECURITY.md](./docs/SECURITY.md) and
[KNOWN_LIMITS.md](./docs/KNOWN_LIMITS.md) for what is and is not covered.
