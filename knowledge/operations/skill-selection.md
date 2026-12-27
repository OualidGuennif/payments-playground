---
type: Reference
title: "Skills"
description: "Which skills a profile activates, what a skill may and may not authorize, and the check they pass."
status: stable
review_after: 2027-06-26
generated:
  by: aeion-template/local-skill-maintenance
  at: 2026-12-26
sources:
  - resource: ../../.claude/skills/
    title: "The maintained skills"
  - resource: ../../.agents/skills/
    title: "Shared discovery links"
---

# Skills

A skill is a short procedure for one task: plan, build, test, debug, review, ship. The maintained files are in
`.claude/skills/`, and `.agents/skills/` links to them for the other agents. [The command reference](../../command.md#skills)
lists them. An agent opens the skill that owns the task and nothing else.

## Profiles

`tools/aeion-settings --profile factory` (or `AEION_PROFILE=factory` for one worker) changes the active set without
touching a tracked file. `factory` turns on `factory-run` and `goldfish-spec`, and mutes the skills only a person needs:
`adopt`, `pr-taste`, `retro`, `tech-watch` and `template-update`. The default `human` profile does the reverse.
`tools/aeion-settings skills [--json]` prints the result.

## What a skill does not authorize

A skill is guidance. It never grants a tool, a model or a permission, and never starts an agent. The project's rules and
the owner win over it. A review is independent only when another authorized reviewer made it: a self-assessment says so,
and does not produce the push gate's receipt ([review checklist](../../.claude/skills/pr-review/references/review-checklist.md)).
`security-scan` keeps a manual review apart from the result of a scanner.

## The check

This project does not carry the template's `tools/skills` linter; skill changes are reviewed as code. The maintained
skills under `.claude/skills/` stay linked from `.agents/skills/` and keep their front matter and size within the
template's published limits.

## No library of copied skills

Up to 6.0.0 the template shipped 1,297 files copied from public skill collections, for reference: four files out of five
in every clone. Current models do not need them, so they left. A project that wants one keeps its own copy.
