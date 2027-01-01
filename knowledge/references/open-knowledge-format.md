---
type: Reference
title: Open Knowledge Format v0.2
description: "The external format this knowledge/ bundle follows, and this repository's local extensions."
tags: [reference, okf, format]
status: stable
generated:
  by: claude-code/opus-5.6
  at: 2027-01-01
sources:
  - id: spec
    resource: https://github.com/GoogleCloudPlatform/open-knowledge-format
    title: Open Knowledge Format (GitHub)
  - id: validator
    resource: ../../tools/knowledge/knowledge-check.ts
    title: The local validator
---

# Open Knowledge Format v0.2

`knowledge/` is an
[Open Knowledge Format v0.2](https://github.com/GoogleCloudPlatform/open-knowledge-format) bundle:
Markdown concepts with YAML frontmatter (`type`, `title`, `description`, `status`, `generated`,
`sources`), organised by directory, each directory with an `index.md` for progressive disclosure.
The root `knowledge/index.md` declares `okf_version: "0.2"`.

Local extensions, enforced by `tools/knowledge/knowledge-check.ts` (on Bun since 2026-11-15, YAML
read with `Bun.YAML`, so dates arrive as strings and are parsed with `new Date`):

- `stale_after`: past this date a stable concept must be re-verified, or open with a banner in its
  first 12 lines: a quote that starts with `> STALE` or `> **STALE`, after a blank line or right
  under a heading. The word in a sentence, or a banner shown in a code block, does not count. An index row that names a page's `stale_after` must name the page's own date.
- `verified`: a list of `{at, check}` entries for checks actually performed.
- `scope`: at most one stable concept per scope.
- `superseded_by`: required, and must exist, on a deprecated concept.
- A source whose `resource` is a repository path must exist; `git-history:` and URL resources are
  not checked.
- `AGENTS.md` stays at or under 120 lines and 20 KiB; `CLAUDE.md` is a symlink to it or the line
  `@AGENTS.md`.
- `work/current.md` is never tracked by git: task state stays on each machine (since 2026-12-27).
- A warning, never a failure: a `Component` that lists interface files (`.tsx`, `.jsx`, `.vue`,
  `.svelte`, `.css`, `.scss`, `.html`) in its `sources` without a `## Interface` section, as in
  Æion Template 4.2.0 ([specs first](../policies/specs-first.md)).

The same conventions are used in the owner's Oualstreet repository, from which this layout was
adapted.
