---
type: Decision
title: "ADR-014: Every playground on Bun, Next.js, Elysia and Eden"
description: "Deno, Fresh, Hono, Preact and Vite leave the repository: one Bun workspace, Next.js 16 pages, one Elysia API per app behind a route handler, Eden in the browser, one hoisted Adyen Web and React."
tags: [decision, bun, nextjs, elysia, eden, workspace]
status: stable
generated:
  by: claude-code/opus-5.6
  at: 2027-01-01T06:56:00Z
sources:
  - id: workspace
    resource: ../../package.json
    title: Workspace members, exact pins, every root script
  - id: bunfig
    resource: ../../bunfig.toml
    title: The hoisted linker and exact installs
  - id: lock
    resource: ../../bun.lock
    title: The one lockfile
  - id: digital-api
    resource: ../../apps/adyen-digital/src/server/api.ts
    title: One Elysia app exporting its App type, composed since 2026-11-25 from one plugin per flow in src/server/routes
  - id: config
    resource: ../../packages/platform/config.ts
    title: "Paths built from the working directory, marked turbopackIgnore"
---

# ADR-014: Every playground on Bun, Next.js, Elysia and Eden

**Context.** On 2026-11-15 the owner asked to drop Deno and Fresh everywhere and to align every
playground on the stack the agentic store already used
([ADR-012](ADR-012-agentic-app-on-bun-and-next.md)): Bun inside Next.js, an Elysia API, Eden in
the browser. Two toolchains, two lockfiles and two UI libraries (Preact for Fresh, React for Next)
had to be kept in step by hand.

**Decision.**

- One Bun workspace (root `package.json`, `bunfig.toml` with `linker = "hoisted"` and
  `exact = true`, one `bun.lock`): `packages/platform`, `packages/ui` and the three apps.
- Every app is Next.js 16 run by Bun (`bun --bun next ...`), with `output: "standalone"`,
  `outputFileTracingRoot` and `turbopack.root` at the repository root, and `agentRules: false`.
- Each app's API is one Elysia chain served by `src/app/api/[[...slugs]]/route.ts` (plus `/healthz`
  and `/webhook` handlers where the app has them); it exports its `App` type and every browser call
  goes through Eden (`apiClient<App>`, `parseDate: false`).
- One Adyen Web and one React: each app pins the same exact versions and the hoisted linker
  resolves them to one copy. This replaces the import-map rule of
  [ADR-004](ADR-004-one-adyen-web-and-one-preact.md).
- Next's dev server bundles `@adyen/adyen-web` into Turbopack chunks, so the dev-only Vite plugin of
  [ADR-006](ADR-006-adyen-web-one-bundle-in-dev.md) is gone with Vite.
- Server paths built from `process.cwd()` carry `/* turbopackIgnore: true */`: Turbopack otherwise
  traces the data folder, watches it, and refreshes every open dev page on each database write.

**Consequences.** `deno fmt` and `deno lint` left with Deno; `bun run check` covers knowledge, links,
repository health, Biome, `tsc` per package and app, `bun test`, the three builds, an SSR assertion
on each standalone server and the template suites. Biome 2.6.6 (owner's yes, 2026-11-15) replaces
`deno fmt` and `deno lint` with the same style; Markdown stays unformatted because Biome's Markdown
formatter rewrites YAML frontmatter. `bunfig.toml` sets `minimumReleaseAge` to two weeks (one week until
2026-12-08), so an install never resolves a version published in the last fourteen days (CI's
semgrep asks for it). Docker images build inside the workspace on `oven/bun:1.4.5` (1.4.4 until 2026-12-01) and run
`bun apps/<app>/server.js` as uid 1993. The required CI check "Deno check" became "Bun check".

**Amended 2026-11-17.** The root `bun.lock` gains `@simplewebauthn/server` 14.1.0 and
`@simplewebauthn/browser` 14.0.0 for the agentic store's passkeys
([ADR-015](ADR-015-customer-accounts-and-agent-network-tokens.md)); both passed the one-week
release-age rule when installed.

**Amended 2026-11-25.** The agentic store's Ask agent
([ADR-018](ADR-018-ask-agent-flue-in-process.md)) adds `@flue/runtime` 2.3.1, `valibot` 1.5.0 and
Pi 1.6.0. On the owner's choice Pi 1.6.0 was installed five days after its release: `bunfig.toml`
lists its four packages (`pi-ai`, `pi-agent-core`, `pi-schema`, `pi-telemetry`) in
`minimumReleaseAgeExcludes`, to be removed on 2026-11-27. Two install scripts stay blocked
(`@google/genai`, `protobufjs`).

**Amended 2026-11-26.** On the owner's choice the four Pi packages move to 1.6.1, published
2026-11-25, so their `minimumReleaseAgeExcludes` entry stays until 2026-12-02. Pi 1.6.1 brings
`@google/genai` 3.6.1 (a week old), which has no install script: only `protobufjs`'s stays blocked.

**Amended 2026-11-27.** The root `bun.lock` gains `gsap` 3.15.1 and `@gsap/react` 2.1.2 for the
agentic storefront ([ADR-019](ADR-019-flagship-storefront.md)); both passed the one-week
release-age rule when installed.

**Amended 2026-11-28.** The digital app depends on the same `gsap` 3.15.1 and `@gsap/react` 2.1.2
for its wiki ([ADR-025](ADR-025-digital-wiki-guide-notes-and-story.md)); `bun.lock` only lists
them under its workspace, and no package was added.

**Amended 2026-12-01.** On the owner's yes the toolchain moves to Bun 1.4.5 (`oven/bun:1.4.5` in the
images, `bun-version: 1.4.5` in CI), Elysia 1.4.32, Tailwind 4.3.5 and `@types/bun` 1.4.5, each
over a week old. `cross-spawn` (pulled in by `@modelcontextprotocol/client`) moves from 7.0.6 to
7.1.2, published 2026-11-29, for GHSA-ghv9-86vm-4v8m, which turned `main`'s dependency scan red:
it sits in `minimumReleaseAgeExcludes` until 2026-12-06. Next.js 16.4.6, React 19.3.1, Adyen Web
6.48.1 and the API library 32.3.0 were already the latest.

**Amended 2026-12-01, later.** On the owner's ask ("pousse quand même") TypeScript moves to 7.0.2,
the native compiler (published 2026-07-08; `tsc --noEmit` passes in every package and app), Biome
to 2.6.8, `jose` to 6.2.18 and the four Pi packages to 1.7.0 (published 2026-11-27: their
`minimumReleaseAgeExcludes` entry now ends on 2026-12-04; Pi's catalogue still lists the Ask
agent's default models). The owner also asked that the apps' dependencies be managed in one place:
every external package that more than one manifest names (Next.js, React, Elysia, Eden, Adyen Web,
the API library, GSAP, TypeScript and the shared `@types`) now has its version once, in the root
`package.json`'s `workspaces.catalog`, and each manifest names it as `"catalog:"`; a package only
one app uses keeps its exact version in that app's manifest.

**Amended 2026-12-05.** On the owner's ask Next.js moves to 16.5.0, published 2026-12-02: `next`,
`@next/env`, `@next/safe-image-optimization` (new with 16.5) and the eight `@next/swc-*` binaries
sit in `minimumReleaseAgeExcludes` until 2026-12-09, and the four Pi entries, due on 2026-12-04,
are gone. Eden moves to 1.4.10, which exists only under its new npm name: the catalog, the
manifests and the two imports say `@elysia/eden` where they said `@elysiajs/eden` (same
maintainer and repository; the old name stops at 1.4.9). Next 16.5 asks for `sharp` ^0.35.6, an
optional package published 2026-11-28 and still under the week rule at install time, so `sharp`
left `bun.lock`; no app imports `next/image`. Since 16.5 a self-hosted server compresses route
handler responses: on the built standalone servers the agentic `/api/catalog` went from 28,879 to
3,395 bytes under `Accept-Encoding: gzip`, with `vary: Accept-Encoding`. The Ask panel's answer
(`text/event-stream`) is compressed too and still arrives as it is written: on the built server
its five chunks came at 0, 2.9, 3.9, 5.4 and 5.4 seconds. `next dev` 16.5 also writes upgrade
reminders into an `AGENTS.md` in each app; `experimental.agentUpgrade: false` joins
`agentRules: false` in the three `next.config.ts`, since tech-watch owns the upgrades.

**Amended 2026-12-08.** On the owner's ask `minimumReleaseAge` goes from one week to two (1,209,600
seconds): a new pin, Adyen Web 6.49.0 and Pi 1.8.0 included, waits fourteen days after its release.
The Next.js entries in `minimumReleaseAgeExcludes` now end on 2026-12-16, `cross-spawn`'s on
2026-12-13. Locked versions are not checked again: a clean `bun install --frozen-lockfile` passed.

**Amended 2026-12-17.** On the owner's yes (AEI-54) the root `devDependencies` gain
`@playwright/test` 1.65.2, pinned exactly, for the e2e suites (`bun run e2e`, `bun run e2e:paypal`;
[build and test](../operations/build-and-test.md)). 1.65.2 was published on 2026-12-01 and passed the
two-week rule; 1.66.0 (2026-12-10) did not. Its runner runs under Node; its browser is Chromium
headless alone, installed by `bunx playwright install chromium` without `--with-deps`.

**Amended 2026-12-26.** Five pins move to versions past the two-week rule (AEI-85): Adyen Web 6.50.0,
Next.js 16.5.1, Biome 2.6.10, the four Pi packages 1.10.0 and the `@modelcontextprotocol/client`
override 2.5.0, which adds `@opentelemetry/api` 1.9.1 (its telemetry is off by default and stays
off). `minimumReleaseAgeExcludes` is gone: every entry was past its date, and `bun install` passes
without one. `sharp` 0.35.6, Next's optional dependency that left `bun.lock` on 2026-12-05 for being
too young, is back with its `@img/*` binaries, `@emnapi/runtime` and `semver`; none has an install
script, so `protobufjs`'s is still the only one, blocked. No app imports `next/image`.

**Amended 2026-12-30.** Four packages of the agentic store move to versions past the two-week rule:
`@simplewebauthn/server` 14.2.1, `@simplewebauthn/browser` 14.2.0, `jose` 6.3.1 and `valibot`
1.6.0. No other package moved in `bun.lock`, and none of the four has an install script.

**Amended 2027-01-01.** Next.js moves to 16.5.3, published 2026-12-17 and past the two-week rule
(AEI-190): `next`, `@next/env` and the eight `@next/swc-*` binaries, and no other package in
`bun.lock`. Built side by side, 16.5.1 and 16.5.3 gave the same status, title and headers at the 94
addresses the menus and pages link to, and the same API answers, redirects and refusals.
The image optimizer, which no app uses, is off in the three `next.config.ts`
(`images: { unoptimized: true }`), and `ssr:assert` checks it.
