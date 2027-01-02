---
type: Reference
title: "Æion Template v4.0.3: upstream and local adaptations"
description: "The template release this repository adopted (v4.0.3, now v6.5.1), how it got there from Æion Factory v1.7.0, what was kept, what was omitted and where the local adaptations live."
status: stable
generated:
  by: claude-code/opus-5.6
  at: 2027-01-02
sources:
  - resource: https://github.com/OualidGuennif/aeion-template/releases/tag/v4.0.3
    title: "Release v4.0.3"
  - resource: ../../.aeion-template
    title: "The release marker template-update reads"
  - resource: ../../tools/template-tests
    title: "The template suites as this project runs them"
---

# Æion Template v4.0.3

Upstream: `OualidGuennif/aeion-template` (renamed from `aeion-factory`), tag `v4.0.3`, commit
`5b92e13`. Adopted first as Æion Factory v1.7.0 (commit `a2dc66e`, 2026-10-31), updated with
`tools/agents/template-update --ref v4.0.3 --from-ref v1.7.0` on 2026-11-15
([ADR-013](../decisions/ADR-013-aeion-template-v4-without-source-analysis.md)). The read-only
reference clone lives under the ignored `.aeion/reference/`.

Updated to `v4.1.1` (commit `18604d6`) on 2026-11-27 with `tools/agents/template-update --ref v4.1.1`
from the template checkout, on the owner's yes. What it changed and what stayed the project's is in
the commit `chore: update Æion Template to v4.1.1` and in
[the adoption status](../current/aeion-adoption-status.md); the adoption described below holds.
Updated to `v4.3.0` (commit `e7f8e2f`) on 2026-12-07 the same way, in the commit
`chore: update Æion Template to v4.3.0`, then to `v4.4.0` (commit `c0d0044`) on 2026-12-08 and
to `v4.5.0` (commit `d1452d3`) on 2026-12-11, `v4.5.2` (commit `dc58d70`) the same day, and
`v4.6.1` (commit `55b1297`) on 2026-12-13, then `v4.6.3` (commit `28d03cd`) on 2026-12-14,
skipping `v4.6.2`, then `v4.6.5` (commit `ca2ce5f`) and `v4.6.7` (commit `1f3e03d`) the same day,
`v4.7.0` (commit `fe43f9b`) on 2026-12-15, `v6.2.0` (commit `6812064`) on 2026-12-27, through
v4.8.0–v6.1.0, and `v6.5.1` (commit `7c5e1f4`) on 2027-01-02, through v6.3.x, v6.4.x
and v6.5.0.

## Adopted

- `AGENTS.md` routing, the knowledge format, `work/` task state and `tech-watch/`.
- The checks: knowledge, links, repository health, release and `tools/template-tests`.
- The maintained skills, the harness adapters and the shared hooks, byte for byte, including the doc
  gate (`enforce`) and the 450k/500k context rule.
- The git gates, CI, release flow and the optional loops (off by default). The team git flow runs
  because the owner set `aeion.mode team`.
- Framework mode is on in every clone from the committed `knowledge/spec/spec.json` and
  `axiom.lock.json`; no service address is set.

## Omitted deliberately

- Graphify and Archify (removed by the owner, 2026-11-15), the AxiomSpec engine and `efficiency/`
  (removed upstream), the passive skill/agent pool and the template's `demo/`.
- The template's own decision records (its ADR-001 and ADR-002); ADR-013 carries what applies here.

## Local adaptations

- The architecture spec is `knowledge/architecture/system-overview.md`; the template's
  `template-architecture` page describes the template's own mechanics.
- The TypeScript knowledge checker stays canonical: it enforces more rules than the template's
  Python one, and `tools/template-tests` runs its tests instead.
- Existing public docs (`README.md`, `docs/SECURITY.md`, `docs/KNOWN_LIMITS.md`) win over template
  defaults. Divergences are recorded in [owner preferences](../policies/owner-preferences.md).
