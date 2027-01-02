---
type: Decision
title: "ADR-013: Follow Æion Template v4.0.3, without Graphify or Archify"
description: "The project moves from Æion Factory v1.7.0 to Æion Template v4.0.3 through template-update, drops the Graphify/Archify analysis and efficiency/, and keeps framework mode off."
tags: [decision, template, tooling]
status: stable
generated:
  by: claude-code/opus-5.6
  at: 2027-01-02
sources:
  - id: marker
    resource: ../../.aeion-template
    title: The template release this project follows
  - id: tests
    resource: ../../tools/template-tests
    title: The template suites as this project runs them
  - id: settings
    resource: ../../.claude/settings.json
    title: Hooks, doc gate and the 340k compaction window
---

# ADR-013: Follow Æion Template v4.0.3, without Graphify or Archify

## Context

[ADR-011](ADR-011-adopt-aeion-factory.md) adopted Æion Factory v1.7.0. The template was renamed Æion
Template and reached v4.0.3 (2026-11-15): a doc gate, a 340k/390k context rule, an optional
aeion-framework mode, the `template-update` tool, and no more Graphify, Archify, AxiomSpec engine or
`efficiency/` guide. The owner asked, on 2026-11-15, to take the latest release, to remove Graphify
and Archify entirely and to leave aeion-framework off by default.

## Decision

- Update with `tools/agents/template-update --ref v4.0.3 --from-ref v1.7.0`; `.aeion-template`
  records the release. Connectors and hooks are the template's byte for byte; `AGENTS.md`, the
  settings and the conflicting files were merged by hand, keeping the project's text.
- Remove `tools/architecture/`, its tasks, its CI workflow, the `graph` skill, the
  architecture-maintenance and graph-queries docs, `docs/diagrams.html` and `efficiency/`. No
  analysis receipt is part of done any more.
- Framework mode stays off: no address is set in `.aeion/settings.json` or `AEION_FRAMEWORK_URL`.
  The doc gate keeps the template default, `enforce`; only the owner changes it
  (`tools/aeion-settings`).
- The knowledge checker stays the project's TypeScript one, which enforces more rules than the
  template's Python checker; `tools/template-tests` runs its tests in place of the Python ones.
- The git lifecycle is now off unless `aeion.mode` is `team`; the owner sets it in each clone.

Amended 2026-11-27: the project follows v4.1.1, updated the same way (`--ref v4.1.1`); the
decisions above are unchanged. Amended 2026-12-07: v4.3.0, the same way (`--ref v4.3.0`); the
decisions above still hold. Amended 2026-12-08: v4.4.0, the same way (`--ref v4.4.0`); they still
hold. Amended 2026-12-11: v4.5.0, the same way (`--ref v4.5.0`); they still hold. Then v4.5.1 and
v4.5.2 the same day, the same way: the headless runner's open-input fix; they still hold. Amended
2026-12-13: v4.6.1 (`--ref v4.6.1`), adding the headless `factory` execution profile and linked
worktree transcript support in `guard-path.py`; the decisions above still hold. Amended
2026-12-14: v4.6.3 (`--ref v4.6.3`, v4.6.2 skipped for its sign-off regression), binding each
factory sign-off to every change since the base and to its own session; they still hold. Then
v4.6.5 the same day (`--ref v4.6.5`, through v4.6.4): `doc-links --worktree` parity with CI's L3
and an Antigravity SessionStart; they still hold. Then v4.6.7 the same day (`--ref v4.6.7`,
through v4.6.6): Antigravity system messages carry only adapter-owned text, and the guards refuse
CLI credential stores and credential-printing commands; they still hold. Amended 2026-12-15:
v4.7.0 (`--ref v4.7.0`), adding declarative `Aeion Packs` (`packs/`, `tools/aeion-pack`,
`aeion_packs.py`); `packs/` ships in the source archive, which stays self-consistent, and the
project's root test helpers moved to `tools/testing/` to keep 9 top-level folders; they still hold.
Amended 2026-12-27: updated to v6.2.0 (`--ref v6.2.0`, through v4.7.1 to v6.2.0). The copied
skill library and `skill-route` left the template, the context rule is 450k/500k, key docs are
asked once per context, and the committed `knowledge/spec/spec.json` with `axiom.lock.json` turns
framework mode on in every clone without a service; that supersedes the bullet that kept framework
mode off. The TypeScript knowledge checker stays canonical. Amended 2027-01-02: updated to v6.5.1
(`--ref v6.5.1`, through v6.3.x, v6.4.x and v6.5.0); they still hold.

## Consequences

- One tool fewer to install; checks need Python 3.14+, Node for the harness plugin tests, and the
  app runtimes.
- A later release is one `template-update` run from a fresh clone of `OualidGuennif/aeion-template`.
- Structural questions are answered by the `Spec:` headers, `tools/knowledge/doc-links --for` and
  the language server, not by a code graph.
