---
type: Architecture
title: "Dev and build pipeline: Next.js 16 with Turbopack on Bun"
description: "How each app runs in dev and builds: Bun runs Next with the env already loaded, Turbopack bundles the workspace, standalone output traced from the root, and the facts that shaped next.config.ts."
tags: [architecture, dev, build, nextjs, turbopack]
status: stable
scope: dev-build-pipeline
generated:
  by: claude-code/opus-5.6
  at: 2027-01-01T06:56:00Z
sources:
  - id: next-config
    resource: ../../apps/adyen-digital/next.config.ts
    title: "The digital app's Next.js configuration (styling's and agentic's follow it)"
  - id: bun-app
    resource: ../../tools/dev/bun-app.ts
    title: Runs a package script with the app's .env loaded without $ expansion
  - id: config
    resource: ../../packages/platform/config.ts
    title: "Working-directory paths marked turbopackIgnore"
  - id: standalone
    resource: ../../tools/build/standalone.ts
    title: "Starts a standalone server, or several with startAll, for the build checks and e2e"
  - id: e2e
    resource: ../../tools/e2e/run.ts
    title: "bun run e2e: builds, starts the standalone servers or targets E2E_BASE_URL"
  - id: vite-era
    resource: git-history:apps/adyen-digital/vite.config.ts
    title: "The Vite and Fresh configuration this replaced on 2026-11-15"
---

# Dev and build pipeline

Each app is Next.js 16.5.3 run by Bun (`bun --bun next dev|build|start`), so server code has
`bun:sqlite` and Bun's APIs. `bun run dev:<app>` goes through `tools/dev/bun-app.ts`, which reads
the app's `.env` with `packages/platform/dotenv.ts` and sets `__NEXT_PROCESSED_ENV=true`: Next's
own loader expands `$name` inside values and once cut an Adyen key that contained `$`. Next still
re-reads a `.env` it sees change with that loader ("Reload env: .env"): adding a `CONSOLE_PASSWORD`
line on 2026-12-11 cut the key again and every session got 401. So the launcher also passes
`AEION_DEV_ENV_FILE` and `AEION_DEV_ENV_SHELL_KEYS`, and `restoreDevEnvFile` in
`packages/platform/config.ts`, only while `NODE_ENV` is `development`, takes again as written every value of that file
that holds a `$`, except the keys the shell set; a value without one is left as Next read it (Next
sets `PORT` itself to the port it listens on). It also
passes `--hostname 127.0.0.1` to `next dev` and `next start` (`tools/dev/listen.ts`) unless
`PLAYGROUND_DEV_HOST` names another host: a local run is loopback only, while the containers set
`HOSTNAME=0.0.0.0` for their standalone server.
([ADR-014](../decisions/ADR-014-every-playground-on-bun-and-next.md))

## Facts that shaped the configuration

- **One root for tracing and bundling.** `outputFileTracingRoot` and `turbopack.root` point at the
  repository root, where the hoisted `node_modules` and `packages/` live; `transpilePackages`
  compiles `@suite/platform` and `@suite/ui` from source.
- **`@adyen/api-library` stays external** (`serverExternalPackages`): bundled, its CommonJS chain
  breaks. `packages/platform/adyen.ts` loads it lazily and accepts both interop shapes.
- **Working-directory paths carry `/* turbopackIgnore: true */`** in `packages/platform/config.ts`.
  Without it Turbopack traced `data/<app>.sqlite` from `join(process.cwd(), "data", ...)`, watched
  it, and every request that wrote the database triggered a recompile and a page refresh: on
  2026-11-15 the Sessions page re-created a session in a loop and Drop-in never mounted.
- **`outputFileTracingExcludes`** keeps `data/`, SQLite files and `.env*` out of the standalone
  trace (ADR-009). Next itself still copies a loaded `.env` into `.next/standalone`; images never
  see one because the build context excludes it.
- **The proxy reads no config.** Next copies every file the proxy's imports touch into the build,
  and tracing excludes do not apply to it; `src/proxy.ts` only checks Basic Auth and issues the
  CSRF cookie.
- **Client-only workbench.** Digital's checkout workbench takes its first market from the browser,
  so it renders through `next/dynamic` with `ssr: false` to avoid a hydration mismatch.
- **Adyen Web in dev** arrives inside Turbopack chunks (`node_modules_@adyen_adyen-web_dist_es_*`);
  no chunk URL contains "analytics", so the Vite-era dev bundle
  ([ADR-006](../decisions/ADR-006-adyen-web-one-bundle-in-dev.md)) is not needed.
- **`agentRules: false` and `experimental.agentUpgrade: false`**: Next otherwise writes an
  `AGENTS.md` into each app (its rules since 16.4, its upgrade reminders since 16.5).
- **`images: { unoptimized: true }`**: no page uses `next/image`, so `/_next/image` answers 404.

## Dev server caveats

Digital and styling set `reactStrictMode: false`: Next's app router turns Strict Mode on by default,
which runs each mount effect twice in dev, and those effects call Adyen (a `/sessions` order per
load, a single-use `redirectResult`). The agentic Drop-in guards its own effect with a ref. Restart `bun run dev:<app>` after changing `next.config.ts`, `.env` or a
dependency; pages, components and `src/server/` reload on their own.

## Production build

`bun run build:<app>` runs `next build` into `.next/standalone/<app path>/server.js` plus
`.next/static`. `bun run ssr:assert` boots each standalone server on a `:memory:` database and checks
the home page answers 200 with a `<main>`, the TEST marker and the app's name, and that
`/_next/image` answers 404, where the optimizer would answer 400 (`tools/build/assert-built-ssr.ts`);
each Dockerfile runs the same assertion in its build stage.
`bun run verify` starts all three standalone servers and checks `/healthz` and every listed page.
Both it and `tools/e2e/run.ts` start them through `startAll` (`tools/build/standalone.ts`): the
servers start at once, and when one fails the others that did start are stopped before the error
goes on. `startStandalone` takes a healthy `/healthz` only while its own process has neither exited
nor been killed by a signal: that rules out a dead child passing on another server's answer, not a
foreign server answering while the child still starts, which `tools/e2e/run.ts` prevents by refusing
a busy port before it starts anything. `bun run e2e`
builds the three apps and starts their standalone servers on temporary databases at ports 8001, 8003
and 8004, the origins the TEST client key allows, after copying each app's `.next/static` into its
standalone tree as the Dockerfiles do (`e2e:paypal`: the agentic store alone); with `E2E_BASE_URL`
it builds and starts nothing and tests that deployed app
([build and test](../operations/build-and-test.md)).
