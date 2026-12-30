---
type: Policy
title: "The owner's preferences"
description: "Durable project preferences: Render at the root, TEST only, the factory scope, the toolchain, the pi worker model and the agentic store's Pay and offer choices."
status: stable
generated:
  by: claude-code/opus-5.6
  at: 2026-12-26T11:50:00Z
sources:
  - resource: ../../AGENTS.md
    title: "Project rules and owner"
  - resource: ../../render.yaml
    title: "Root deployment blueprint"
  - resource: ../../.aeion-template
    title: "The template release followed"
---

# The owner's preferences

What the owner asked for that a reviewer should not have to ask again. On a conflict with another policy, these win.

## Delivery

- `render.yaml` stays at the repository root; its services, Docker contexts, health checks and
  Render auto-deploy from `main` are not moved. The IPP app and its `ipp-endless-aisle` service were
  removed at the owner's request (2026-11-15); every remaining app moves to Bun + Next.js + Elysia +
  Eden, and Deno and Fresh leave the repository.
- Work reaches `main` through `develop` and a reviewed release pull request. `main` is the deploy
  branch.
- Git is enabled: `tools/git-hooks` pre-commit and pre-push, with review receipts in
  `.aeion/reviews`.
- The factory starts at `VERSION` 0.1.0; the first release is tagged `v0.1.0`.

## Scope

- The 525-folder passive skill pool and the `demo/` playground are deliberately omitted. The
  maintained procedures live in `.claude/skills`.
- At most nine top-level folders, named by role; `tools/` is the one home for scripts and checks.
- TEST only; never add a LIVE path. Adyen Web 6.50.0 and Checkout API v72 stay pinned.
- The agentic store is Bun inside Next.js, not beside it: one Next.js app on the Bun runtime with
  Elysia in its route handlers and Eden in the browser (2026-11-15,
  [ADR-012](../decisions/ADR-012-agentic-app-on-bun-and-next.md)). Its Render service keeps its name
  and place in the root Blueprint; on 2026-11-17 the owner moved it to `starter` with a 1 GB disk,
  like Digital and styling, so its orders and agents survive a deploy.
- The agentic store must let real MCP clients such as ChatGPT sign in; where a protocol rule blocks
  one, the owner decides, and each departure from PAP 1.0 is an ADR (2026-11-18,
  [ADR-016](../decisions/ADR-016-client-assertion-audience-for-mcp-clients.md)).
- On the agentic store, Pay asks for an email in one modal that may tell whether the address has
  an account, through a hardened boolean check (same origin, a custom header, 15 per 15 minutes
  per address, a timing floor, a masked trace); sign-in stays one generic refusal. A first order
  may take 5 % off and a free seasonal tote, opt-in and priced on the server. Seasons start on
  the 21st of the month before the solstice or equinox. Sign in sits in the header on every width,
  and the top bar is a seasonal sandbox line (2026-11-27,
  [ADR-020](../decisions/ADR-020-pay-identity-welcome-offer-and-seasons.md)).
- On the agentic store, the Personal Shopper remembers an account's grant across conversations,
  sign-ins and deploys (one active grant per account; Disconnect on `/account#agents` ends it), asks
  for the password or a passkey only to pay in the chat and only when the last proof is over 60
  minutes old, never sends the shopper out of the chat on Pay (overlays above it; "Continue on
  website checkout" is the last, quieter choice), leads with "Pay in chat" or "Save a card & pay in
  chat", opens at 88 % of the screen on a phone with little chrome, keeps product cards compact and
  aligned, puts every overlay where the iOS keyboard cannot cover it, and wears a restrained glass
  finish (2026-11-27, [ADR-021](../decisions/ADR-021-durable-ask-grant-step-up-and-in-chat-checkout.md)).
- The agentic checkout asks for the email in step 1 before Delivery and Payment open, and a paid
  order opens its own page at the top (2026-11-27, iPhone Safari).
- Existing public docs (`README.md`, `docs/SECURITY.md`, `docs/KNOWN_LIMITS.md`) win over factory
  defaults where they differ; record the divergence here.
- The `README.md` is a full GitHub front page, not the forty lines of
  [repository organization](repo-organization.md): the live address `payments-playground.com`
  first, badges, the three playgrounds with their links, the agentic store's flows, then how to
  run it (2026-12-04: "inspire toi des meilleur page github readme et surtout affiche le lien").
- Prose for people (the site's Docs, the README) goes through the `humanizer` skill before it is
  committed (2026-12-04).

## Toolchain

- Bun 1.4.5 (owner's yes to bump the toolchain, 2026-12-01; 1.4.4 since 2026-11-15) and Python
  3.14+ (excluding 3.14.1); Deno, Fresh, Hono and Vite are gone (2026-11-15).
- The apps' shared dependencies are managed in one place, the root `package.json`'s
  `workspaces.catalog`; the latest versions are wanted, majors included, once checks pass
  (2026-12-01).
- Browser tests are Playwright on headless Chromium alone, no BrowserStack and no staging
  (2026-12-17, AEI-54): `bun run e2e` before every push of `develop` and every pull request,
  `bun run e2e:paypal` before a release.
- Æion Template v6.4.1 through `template-update` (2026-12-30; v6.2.0 on 2026-12-27; v4.7.0 on 2026-12-15; v4.6.7 on 2026-12-14, AEI-23, through v4.6.5 and v4.6.6; v4.6.3 the same day, owner's ask, AEI-20; v4.6.1 on 2026-12-13, v4.5.0–v4.5.2 on 2026-12-11, v4.4.0 since 2026-12-08, v4.3.0 since 2026-12-07, v4.1.1 since 2026-11-27, v4.0.3 since 2026-11-15); Graphify and Archify are removed and
  must not come back; the committed `knowledge/spec/spec.json` with `axiom.lock.json` turns
  aeion-framework mode on in every clone without a service
  ([ADR-013](../decisions/ADR-013-aeion-template-v4-without-source-analysis.md)). The owner sets
  `aeion.mode team` in each clone.
- Pi workers use `opencode-go/deepseek-v4.1-flash`, headless, `--thinking max`, one scoped brief per
  worker.
- Docker images start as root only for `tools/docker/entrypoint.sh` to chown the Render disk and
  `/app/data` to uid 1993, then drop to the `app` user; the missing-user SAST rules stay waived
  inline in the Dockerfiles (2026-10-31, measured disk `root:1000`).

## Workflow

- Every UI change in every app follows the Apple HIG, Chrome's Modern Web Guidance, GSAP for page
  motion and humanizer for copy, as [the UI policy](ui-ux.md) states, without being reminded
  (2026-11-28).
- The digital wiki's guide may carry more effect and one marketing block, after adyen.com and
  bfcm.adyen.com (2026-11-28): an entrance and a "Did you know?" receipt of Adyen's own figures.
  This bends the UI policy's "motion only to show a change of state" and "no ornament" for that
  page; reduced motion still gets none, and Adyen's logo stays out unless the owner says so.
- Plan first; wait for the owner's yes.
- Keep reasoning private; speak only for a decision or a concise result.
- Report the verification level actually reached; never claim a browser, webhook or deploy check
  that was not run.
- `work/current.md` is never committed; every clone gets its own, created and checked at session
  start (chat, 2026-12-25).
- The key docs (AGENTS.md, engineering, security, UI and UX, these preferences) are hooked at the
  right moments, above all after a compaction and before "done", in every mode; ask once, never
  force; no mandatory review (chat, 2026-12-25).
- The repository reads as professional, clear and simple for everyone: each setup, from local alone
  to team, factory and aeion-framework, is documented and works (chat, 2026-12-26).
- Every GitHub release note has one short format, the one in `AGENTS.md`, made from `CHANGELOG.md`
  lines that start with `- New: `, `- Improved: ` or `- Fixed: `, first sentence 140 characters at
  most, `(#12)` at the end ([release notes](release-notes.md)); no "Generated with Claude Code"
  line (chat, 2026-11-04 and 2026-12-26).
