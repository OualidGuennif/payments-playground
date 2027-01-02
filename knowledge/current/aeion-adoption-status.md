---
type: Current State
title: "Æion Factory adoption: verified state"
description: "What the adoption itself verified on 2026-10-31: checks, factory suites, analysis receipt, island sizes and the untouched Render root."
status: stable
stale_after: 2026-12-31
generated:
  by: aeion-adoption/1.0
  at: 2027-01-02
sources:
  - resource: ../../AGENTS.md
    title: "The merged agent rules and repository map"
  - resource: git-history:deno.json
    title: "The complete check task on 2026-10-31 (removed on 2026-11-15)"
  - resource: ../../.aeion-template
    title: "The template release this project follows"
  - resource: ../../render.yaml
    title: "The root deployment blueprint"
---

# Æion Factory adoption: verified state

> **STALE: history, not the present.** The table below is the state of 2026-10-31, on Deno with four
> apps, and nobody has re-verified it since. For the present, read `.aeion-template` for the template
> version in use and run `bun run check` for the checks.

Adopted from tag `v1.7.0` (commit `a2dc66e`) on 2026-10-31. Code, tests and builds only; no
production or Adyen TEST call was made by the adoption itself.

## Verified on 2026-10-31

| Check                           | Evidence                                                                                                                                                             |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `deno task check`               | fmt, lint, knowledge, links, health, types, 91 tests, four builds and SSR asserts pass                                                                               |
| `tools/factory-tests`           | doc-links 45, knowledge 11, hooks 574, context, health, pre-push, release, architecture 37, agents, loops pass                                                       |
| `tools/repo-health/repo-health` | AGENTS 108 lines, 9 folders, 0 files over 1,500, 0 comment blocks over 20                                                                                            |
| `tools/knowledge/doc-links`     | 201 links, both directions                                                                                                                                           |
| Graphify/Archify                | PASS receipt for the exact HEAD, three diagrams and the artifact hashes                                                                                              |
| Island split                    | `FlowWorkbench` 1,340 lines; `StylingPlayground` 799 lines                                                                                                           |
| Docker                          | four images built from the root context with the pinned Deno 2.9.4 image; the shared entrypoint drops to uid 1993                                                    |
| `deno task verify`              | four apps: `/healthz` plus 18 rendered pages                                                                                                                         |
| Render                          | root `render.yaml` and its five services unchanged; `main` `7b72543` is live, the four `/healthz` and the landing answer 200, and the logs show no permission errors |

## Changed since

- 2026-11-15: AGENTS.md and the root `deno.json` name Adyen Web 6.48.1 and `@adyen/api-library`
  32.3.0. The root `deno.json` drops `apps/adyen-agentic-commerce` from the workspace (it is a Bun
  app now) and adds `check:agentic` to `check`. The table above is the 2026-10-31 state and was not
  re-run for these changes.
- 2026-11-15: updated to Æion Template v4.0.3 (`.aeion-template`). Graphify, Archify, their receipt
  and `efficiency/` are gone, so the Graphify/Archify row above no longer applies;
  `tools/template-tests` replaces `tools/factory-tests`; the context rule is 340k/390k; the doc gate
  runs in `enforce` and framework mode is off (no address set).
- 2026-11-15: Deno, Fresh and Vite left the repository
  ([ADR-014](../decisions/ADR-014-every-playground-on-bun-and-next.md)); the `deno task` rows above
  are history, the gate is now `bun run check` and the images build on `oven/bun:1.4.4`.
- 2026-11-27: updated to Æion Template v4.1.1 (`.aeion-template`): a 300k handover notice, reads
  open during closure, a `work/current.md`-only push of `develop` without a review, handover
  pruning; the README, the Bun `knowledge-check` and the AGENTS.md wording stayed the project's.
- 2026-12-07: updated to Æion Template v4.3.0 (`.aeion-template`): closure admits a commit that
  carries only `Docs-Checked:` trailers and `TaskStop`/`KillShell`, a manual `/compact` is never
  refused, headless Pi has a deadline; from 4.2.x the UI and repository-organization policies, the
  OWASP checklists and the `pr-review` workflow moved to `.github/workflow-examples/` (it was never
  enabled here, so the active copy was removed). The Bun `knowledge-check` stayed the project's and
  gained the template's warning for a component with screens but no `## Interface` section.
- 2026-12-08: updated to Æion Template v4.4.0 (`.aeion-template`): the crypto policy
  (`knowledge/policies/crypto.md`) and `tools/security/crypto-check`, which skill `security-scan` runs;
  closure admits a `git commit --only` trailer commit with code staged and reads quoted operators as
  text; the first 20 calls after a compaction pass unmeasured; a headless Pi run keeps its session,
  so a review stopped at its deadline can be reopened. AGENTS.md kept its wording and, on the
  owner's yes, gained a row pointing hashes, signatures and keys to the crypto policy.
- 2027-01-02: updated to Æion Template v6.5.2 via `template-update --ref v6.5.2` (through v6.3.x, v6.4.x and v6.5.x): the Bash guard
  judges what a command does to a secret file (`command_effects.py`), a clone of the project's own code runs without a
  question, a question is a refusal in the factory profile, `engineering.md` is given at each start and compaction, a file's
  short docs come with its first read, and the machine's own git hooks run before the project's. The guards judge a command
  the same way wherever it stands in a line, with the values that line gives to plain variables, and refuse a call that names two
  different files; the settings tool saves only from a terminal, which stops a mistake and an ordinary command, no more
  ([security](../policies/security.md#secrets)); the pre-commit names the docs a change left behind and looks for secrets
  where gitleaks is installed, the dependency scan refuses a requirements line without an exact version, Semgrep is 1.190.0, and the crypto
  policy advises P-384, then ML-DSA. The TypeScript knowledge checker, docs, AGENTS.md map, test commands, CI workflow,
  accepted advisories and deny rules stayed the project's.
- 2026-12-27: updated to Æion Template v6.2.0 via `template-update --ref v6.2.0` (through
  v4.8.0–v6.2.0): the copied skill library and `skill-route` left, the context rule is 450k/500k
  with a 410k handover notice, key docs are asked once per context, prompt defense reads 256 KiB,
  `tools/framework/serve|spec|spec-change|spec-signoff`, `tools/security/repo-check|unseen` and the
  `.devcontainer/` arrived, and `work/` is ignored by git with its copy untracked here; the
  committed `knowledge/spec/spec.json` with `axiom.lock.json` turns framework mode on in every
  clone without a service. The project's TypeScript knowledge checker, docs, AGENTS.md map, test
  commands and deny rules stayed the project's.
- 2026-12-11: updated to Æion Template v4.5.0 on the owner's ask: the optional loops (off here) run
  with narrower rights (`.claude/hooks/loop_rules.py` bounds their git and gh calls, the retro only
  proposes, writing jobs run in their own worktree), and the path guard also runs on Glob, which
  `.claude/settings.json` now wires. `.github/renovate.json` is the owner's, merged on `main` in
  PR #65 (read: the template's file, its `extends` list on one line), and came to `develop` with
  `main`; no Renovate pull request has appeared since, so whether the app runs it is not verified.
- 2026-12-11: updated to Æion Template v4.5.1, then v4.5.2, on the owner's word: `tools/agents/run`
  gives a headless Pi, `codex exec` or `opencode run` an empty input (a review from a background
  shell hung 20 minutes on the open pipe), stops a headless Pi with no session after 120 s, and
  (4.5.2) reads the one-shot subcommand only where the CLI does. Taken byte for byte: `run`, its
  tests; `agent-compatibility.md` carries the note by hand.
- 2026-12-13: updated to Æion Template v4.6.1 via `template-update --ref v4.6.1` on the owner's ask:
  adds the headless `factory` execution profile (`AEION_PROFILE=factory`, `factory-run` and
  `goldfish-spec` skills, session-bound `.aeion/sign-off/<session>.json` receipts) and fixes
  `.claude/hooks/guard-path.py` so `retro` reads and `test_hooks.py` pass inside linked git
  worktrees. `adapter-check --ref v4.6.1` PASS (33/33 matching) and `bun run template:test` PASS.
- 2026-12-14: updated to Æion Template v4.6.3 via `template-update --ref v4.6.3` (AEI-20), skipping
  v4.6.2, whose factory sign-off got a listing finding whenever `.aeion/` is ignored. The factory
  sign-off now examines every change since the base however it was written, Devin and Droid
  sessions without a native id get a per-session nonce, Antigravity is keyed on `conversationId`,
  a partly staged index is a finding and every `doc-links` `RULE` line is kept. Taken byte for byte:
  the contract hooks and their tests; the four edited knowledge docs merged by hand.
- 2026-12-14: updated to Æion Template v4.6.5 via `template-update --ref v4.6.5` (AEI-23), through
  v4.6.4. v4.6.4 makes the template suites ignore the caller's `AEION_` profile and use a private
  temporary folder. v4.6.5 makes `doc-links --diff BASE --worktree` check the tree a commit would
  take against the merge base, so a doc reverted after its commit is an L3 before the push as in CI,
  and registers an Antigravity SessionStart that names the factory receipt and its `--run` command.
  Taken byte for byte: the contract hooks, `doc-links` and their tests; `tools/template-tests` and
  the four edited knowledge docs merged by hand.
- 2026-12-14: updated to Æion Template v4.6.7 via `template-update --ref v4.6.7` (AEI-23), through
  v4.6.6. v4.6.6 makes Antigravity's two system messages (the SessionStart `injectSteps` and the
  Stop `continue` reason) carry only the adapter's own text, never repository data: sign-off
  findings go to `.aeion/stop-findings/<session>.txt`. v4.6.7 makes the shared guards refuse the
  CLIs' credential stores and the commands that print a stored credential. Taken byte for byte: the
  guards, `secret_names.py`, `hook.py` and their tests; the three edited knowledge docs
  (agent compatibility, security, bounded intake) merged by hand.
- 2026-12-15: updated to Æion Template v4.7.0 via `template-update --ref v4.7.0`. v4.7.0 adds
  declarative `Aeion Packs` (`packs/human-dev/pack.toml`, `packs/autonomous-factory/pack.toml` and
  canonical `aeion-formula/v1` DAGs), `.claude/hooks/aeion_packs.py`, `tools/aeion-pack` CLI and
  its tests (`tools/framework/tests/test_packs.py`). `packs/` ships in the source archive, which
  stays self-consistent (its docs, hook, CLI and tests find the packs); the project's root test
  helpers moved to `tools/testing/` to keep the 9-folder repo-health cap (AEI-33).

## Open

- Owner opens one real browser flow against the live services.
