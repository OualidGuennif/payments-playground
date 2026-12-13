---
type: Runbook
title: "GitHub main protection"
description: "Required pull requests and real CI checks on main, including administrators, and how to verify adopted repositories."
status: stable
generated:
  by: aeion-adoption/1.0
  at: 2026-11-16T00:30:00Z
sources:
  - resource: ../../.github/workflows/ci.yml
    title: "The CI jobs required on main"
  - resource: ../../AGENTS.md
    title: "The delivery flow"
  - resource: ../../render.yaml
    title: "The deployment that main triggers"
verified:
  - at: 2026-11-16
    check: "gh api branches/main/protection read back after the PUT: five checks pinned to app 15368, strict, PR with 0 approvals, conversations, enforce_admins, no force-push or deletion; rulesets []."
  - at: 2026-12-13
    check: "Added Docker build (Render images) to .github/workflows/ci.yml and verified delete_branch_on_merge stays off so develop survives release merges."
---

# GitHub main protection

Repository files do not impose GitHub settings. At adoption, an administrator must configure branch
protection/rulesets for main, then read the effective result back through the API.

Require pull requests, branches up to date with main, the repository's actual CI job names and
resolved conversations; allow merge commits and do not require linear history, because a release
pull request `develop → main` merges with a merge commit so `develop` stays an ancestor of `main`
(owner decision, 2026-10-28). Enforce these rules for administrators; disallow force-push and branch
deletion. Preserve stronger existing rules. Pin required checks to their actual GitHub App where
available; do not invent check names or require disabled optional jobs.

The checks to require are the CI jobs "Knowledge, links and repository health", "Bun check",
"Docker build (Render images)", secret-scan, dependency-scan and sast-scan; the Graphify/Archify
check is gone since 2026-11-15. The
fresh `Review: OK` comment remains required by the delivery workflow; it is not an approving forge
review. The solo-owner workflow uses zero required human approvals, rather than making the author
approve their own PR. This distinction is explicit: CI/PR requirements are server-enforced; the
comment verdict is a reviewed procedure.

On 2026-11-15 the job "Deno check" became "Bun check" (`bun install --frozen-lockfile`, then
`bun run check`). `OualidGuennif/payments-playground` had no protection on `main` until 2026-11-16,
when it was applied at the owner's request and read back: `protected: true`; the five checks above
required, each pinned to GitHub Actions (app 15368), with `strict` (up to date with main); a pull
request with zero approvals; resolved conversations; enforced for administrators; no linear-history
requirement; force-push and deletion refused; still no ruleset (`[]`). `develop` is unprotected and
`delete_branch_on_merge` stays off, so merging the release pull request keeps `develop`.

On 2026-10-25, main protection was applied and re-read for OualidGuennif's aeion-factory,
aeion-spaceship, aeion-playground, aeion-croa, aeion-ops, aeion-observability and aeion-website.
Each uses its own observed CI names. Playground's existing restrictions were preserved and its
additional product/telemetry jobs added. No production deployment setting was changed.

Verify after configuration changes (substitute the actual repository):

```bash
gh api repos/OWNER/REPO/branches/main --jq '{name,protected}'
gh api repos/OWNER/REPO/branches/main/protection
gh api repos/OWNER/REPO/rulesets
```

A protection update must preserve existing restrictions, bypass policies and required signatures
unless the owner explicitly changes them. Save before/after evidence locally. Never temporarily
remove protection to push or merge. Fix a failing required check through a PR.
