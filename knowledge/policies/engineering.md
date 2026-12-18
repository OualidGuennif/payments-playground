---
type: Policy
title: "How code is written here"
description: "Steps that read top to bottom, comments that say why, no needless abstraction, and the branch, pull request and review flow."
status: stable
generated:
  by: claude-code/opus-5.5
  at: 2026-12-17T21:52:46Z
sources:
  - resource: ../../tools/git-hooks/pre-push
    title: "pre-push, which names this doc as its spec"
  - resource: ../../tools/release/release
    title: "release, which names this doc as its spec"
  - resource: ../../tools/repo-health/repo-health
    title: "repo-health, which names this doc as its spec"
  - resource: ../../package.json
    title: "The check script and its steps, and the e2e scripts"
---

# How code is written here

## Code reads top to bottom

A function that chains steps writes them one after the other, one call per step, each preceded by a
one-line comment saying the step's intent (a level above the code, never a paraphrase).

```ts
// Read the request; never re-fetch it here.
const order = parseOrder(request.body);
// Price it with the rules in force today.
const total = priceOrder(order, rules);
// Fail closed: an unreadable total is a refusal, never a guess.
return totalOrRefusal(total);
```

Not done here: one line chaining several steps; a helper around a single call; an interface with one
implementation; a "Manager", "Factory" or "Helper" without two real users; a parameter added "in
case". Allowed: a deep function whose name says everything and which hides real complexity.

## Comments

| Where                | At most                                    | What it says                                                       |
| -------------------- | ------------------------------------------ | ------------------------------------------------------------------ |
| File or class header | 10 lines                                   | what it is for, its authority boundary, `Spec: knowledge/<doc>.md` |
| Public method        | 6 lines                                    | its contract: inputs, output, refusals                             |
| Inside a function    | 1 line per step (3 for a non-obvious trap) | the intent, or the why                                             |

Never in a comment: dates, ticket numbers, the story of a bug, or a list of what is not done. The
story goes in the commit message.

`repo-health` applies source-size/comment heuristics to its documented suffix set and to
extensionless files that start with a shebang (`#!`), excluding `test_*` files. It reads tracked and
untracked files alike, ignored ones aside, because local mode keeps the work uncommitted. It also
counts the unfilled handover skeletons in the ignored `work/handovers/` and warns past 20, without
failing, since the checkpoint runs it. Three more warnings never fail either, one line each: a
source file over 600 lines, a folder with more than 25 source files of its own, and an
`apps/<name>` or `packages/<name>` without a `README.md`
([repository organization](repo-organization.md)). Its JSON scorecard reports that set and how many
files were checked. This is a structural scorecard; each project's
build, linter and tests provide language-specific validation. Here that is Biome (formatter and
linter), `tsc --noEmit` per package and app, `bun test`, the three Next.js builds and an SSR
assertion on each standalone server, all through `bun run check`. Outside it, `bun run e2e`
(Playwright on headless Chromium, [build and test](../operations/build-and-test.md)) passes on the
exact commit before a push of `develop` and before a pull request; `bun run e2e:paypal` as well
before a release.

## Branch, review, release

This is the team flow, under git only. In a plain folder there is no branch, review, CI or tag: the
tests for what changed and the `CHANGELOG.md` line are the whole ritual. Without
`git config aeion.mode team` (local mode, the template default; see
[build and test](../operations/build-and-test.md)) commits stay local, without review, CI or a
`work/current.md` entry, and pre-push lets the user's own push through; tests for what changed still
run.

- Daily work is committed on `develop`; a parallel session uses a worktree on `task/<slug>` cut from
  `develop` and merges back locally. Small commits, each with its `CHANGELOG.md` line under
  Unreleased.
- Before each push of `develop`, the skill `pr-review` reviews `origin/develop..HEAD`, verifies
  every finding and records `Review: OK` or `Review: NOT OK` (at most five findings) for the exact
  commit in `.aeion/reviews/<sha>.md`, then posts it on the commit. The hook
  `tools/git-hooks/pre-push` (`git config core.hooksPath tools/git-hooks`) refuses a push of
  `develop` without `Review: OK` and any direct push to `main`. One push needs no review: a
  fast-forward from the remote `develop` that changes only `work/current.md`, because task state is
  not code. CI runs on pushes to `main` and
  `develop` and on pull requests into them (`.github/workflows/ci.yml`). A loop's pull request into `develop` merges after its `Review: OK`
  comment and a green CI; then the local `develop` pulls it before new commits.
- A release (skill `ship`): `tools/release/release <part>` bumps `VERSION` (SemVer) and dates the
  changelog; a pull request `develop → main` is reviewed again and merged with a merge commit after
  a green CI; the merged commit is tagged `vX.Y.Z` with its changelog section as release notes.
- A new project or a demo copy starts with `tools/release/release --new-project`: `VERSION` 0.1.0,
  an empty `Unreleased`, and `work/current.md` holding only the "Adapt Æion Template to this
  project" entry, dated today, and records the release in `.aeion-template`. It refuses in Æion
  Template's own clone (origin `OualidGuennif/aeion-template`, or `aeion-factory` before the
  rename), and running it twice changes nothing.
- Independent review requires an authorized independent pass. Reading a pool agent profile does not
  authorize creating an agent; local self-assessment cannot issue the independent push-gate receipt.
- A deploy or a human decision waits for that human. The owner's comments become preferences (skill
  `pr-taste`).
- Limit: the review record is written by the agent that ran the review; the hook checks that one
  exists for the exact commit, not how it was produced.

## Before changing code

Locate the current owner of the behaviour, its tests and its spec; change the minimum; keep existing
contracts unless the task requires changing them. No abstraction is created "for later".

## This project

- TEST only. Never add a LIVE path or weaken `packages/platform/test-only.ts`.
- Secrets stay server-side and out of git, logs, images, URLs and chat. Anything a `"use client"`
  module imports is public.
- Never forward Adyen Web `state.data` wholesale: add a field only after checking it in the
  `@adyen/api-library` typings; `/sessions`, `/payments` and `/paymentLinks` reject unknown fields.
- An order's state comes from Adyen's answers and HMAC-valid webhooks, never from the browser. A
  refusal ends an attempt, not an order.
- Money is an integer in minor units; display goes through `formatMinorAmount`.
- A dependency is pinned exactly and only once it is two weeks old (one week until 2026-12-08):
  `bunfig.toml`'s `minimumReleaseAge` makes `bun install` refuse anything newer.
- Component docs follow [specs first](specs-first.md) and carry its eight sections.
- The public security model is [SECURITY.md](../../docs/SECURITY.md); the internal rules are
  [security](security.md). Verification levels are
  [verification and reporting](verification-and-reporting.md).

## Passive upstream data

The 525-folder upstream skill/agent pool and the `demo/` playground are deliberately not imported.
The 16 maintained procedures live in `.claude/skills`; the template adaptations are checked by
`tools/template-tests`. No upstream executable is tracked or run.
