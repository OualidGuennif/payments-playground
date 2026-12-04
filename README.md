# Payments Playground

Three Adyen TEST playgrounds you can open in a browser right now.

### [payments-playground.com](https://payments-playground.com)

[![CI](https://github.com/OualidGuennif/payments-playground/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/OualidGuennif/payments-playground/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/OualidGuennif/payments-playground)](https://github.com/OualidGuennif/payments-playground/releases)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-blue.svg)](./LICENSE)
![Adyen: TEST only](https://img.shields.io/badge/Adyen-TEST%20only-0abf53.svg)

> [!WARNING]
> TEST environment only. Never enter production credentials: every endpoint, variable and payment
> flow here targets Adyen TEST and will not work in production. These are playgrounds and proofs of
> concept. None is a reference or certified integration, and none is meant to be deployed to
> production as it stands. Read the [disclaimer](#disclaimer) before you reuse any of it.

## The playgrounds

| Playground       | Open it                                                                    | What you can try                                                                                       | Status                     |
| ---------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | -------------------------- |
| Drop-in Styling  | [styling.payments-playground.com](https://styling.payments-playground.com) | Theme the Adyen Web Drop-in live (secured fields, component options, tokens, wallet buttons) and export the result as JSON or CSS | Ready                      |
| Digital Checkout | [digital.payments-playground.com](https://digital.payments-playground.com) | Sessions, Advanced, API only, MIT and Pay by Link, with a back office that ties together what each one produced | Ready                      |
| Agentic Commerce | [agentic.payments-playground.com](https://agentic.payments-playground.com) | A fashion store that people and AI agents both buy from                                                | In progress, est. Q1 2027 |

The date is an estimate for the end of the quarter. "Ready" means usable as a playground.

The code for each lives in `apps/adyen-v6-styling`, `apps/adyen-digital` and
`apps/adyen-agentic-commerce`. A fourth folder, `apps/landing`, is the static front page at
[payments-playground.com](https://payments-playground.com): plain HTML with no build step.

## The agentic store

Atelier Velune is a demo store with five ways to buy. All five end in one checkout, priced by the
store and paid on Adyen TEST.

```mermaid
flowchart LR
  you([You]) --> pages[Store pages]
  you --> lune[Ask Lune, the store's chat]
  browser([An agent in your browser]) --> webmcp[WebMCP tools in the page]
  host([ChatGPT or another MCP host]) --> mcp["/mcp and Code Mode"]
  own([An agent you build]) --> poppy[Poppy sign-in] --> mcp
  pages --> checkout[One checkout]
  lune --> checkout
  webmcp --> checkout
  mcp --> checkout
  checkout --> adyen[(Adyen TEST)]
```

| Flow       | Who drives                           | Where the payment happens                                    |
| ---------- | ------------------------------------ | ------------------------------------------------------------ |
| The store  | You, with the page's buttons         | The checkout page (Drop-in) or an express wallet             |
| Ask Lune   | The store's own chat                 | The checkout page, a wallet in the chat, or your saved card  |
| WebMCP     | The agent built into your browser    | Adyen's hosted page, from a link                             |
| MCP app    | A chat assistant such as ChatGPT     | Adyen's hosted page, or your saved card inside a budget      |
| Poppy      | An agent with its own identity       | As for the MCP app                                           |

No agent sees a card number, a password or a code. The store's own
[Docs](https://agentic.payments-playground.com/docs) follow each flow message by message, and
[Agents](https://agentic.payments-playground.com/agents) gives the MCP address to paste into an
assistant.

## Run it locally

You need Bun 1.4.5. The repository checks also need Python 3.12 or later (3.14.1 excluded).

```bash
bun install
bun run dev:all
```

That starts Digital on [localhost:8001](http://localhost:8001), Agentic on
[localhost:8003](http://localhost:8003) and Styling on [localhost:8004](http://localhost:8004),
with hot reload. One `Ctrl+C` stops all three. To run a single app, use `dev:digital`,
`dev:agentic` or `dev:styling`.

Each app reads its credentials from its own `.env`. Copy `apps/<app>/.env.example` to
`apps/<app>/.env` and fill in your TEST values; no `.env` file is committed. The browser receives
the publishable TEST client key and nothing else. API keys, HMAC keys and bearer tokens stay on the
server, and extra profiles are encrypted at rest.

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
the last production build, so run `build` first. CI runs the same checks on pull requests and on
`main`.

## Built with

| Dependency           | Version | Used for                                          |
| -------------------- | ------- | ------------------------------------------------- |
| Bun                  | 1.4.5   | Runtime, package manager, test runner             |
| Next.js              | 16.4.6  | Pages, route handlers, standalone build           |
| React                | 19.3.1  | Server and client components                      |
| Elysia               | 1.4.32  | API router behind each app's `/api/*` handler     |
| Eden                 | 1.4.9   | Typed browser client for that API                 |
| Adyen Web            | 6.48.1  | Client-side components                            |
| `@adyen/api-library` | 32.3.0  | Server-side calls, over its own node:https client |
| Checkout API         | v72     | Explicit TEST endpoints                           |

## Repository layout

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

Docker images build from the repository root, and each has a `HEALTHCHECK` on `/healthz`:

```bash
docker build -f apps/adyen-digital/Dockerfile -t digital-checkout:test .
docker run --rm --env-file apps/adyen-digital/.env -p 8000:8000 digital-checkout:test
```

On Render, the root `render.yaml` describes the three app services and the landing. Create a
Blueprint from the repository and add your TEST credentials in the dashboard. Let Render generate
`PROFILE_ENCRYPTION_KEY` and `SESSION_SIGNING_SECRET`. Then add the deployed HTTPS origin to the
client key's allowed origins and point your TEST webhook at `/webhook`. Set `PUBLIC_ORIGIN` if a
service name differs from the default.

Storage is SQLite in WAL mode, so Render needs a persistent disk. It holds profiles, orders,
sessions, attempts, API calls, callbacks, webhooks, lifecycle actions and the audit log; the schema
is `packages/platform/migrations/001_initial.sql`. This suits a single instance. Several replicas
would want the same model on PostgreSQL plus a webhook queue.

## Documentation

- [Knowledge base](./knowledge/index.md): architecture, decisions, runbooks and what has been
  verified. [AGENTS.md](./AGENTS.md) is the short version for coding agents.
- [Command reference](./command.md): the agent skills, tools and loop commands.
- [Security and threat model](./docs/SECURITY.md).
- [Known limits and simulated features](./docs/KNOWN_LIMITS.md).
- [Changelog](./CHANGELOG.md).
- In the apps: a wiki at `/wiki` in Digital, and the agentic store's flows at `/docs`.

Reference material: [Next.js](https://nextjs.org/docs), [Elysia](https://elysiajs.com),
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
