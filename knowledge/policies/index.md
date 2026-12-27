---
type: Reference
title: Policies index
description: "Durable rules for changing and verifying this repository."
status: stable
generated:
  by: claude-code/opus-5.5
  at: 2026-12-08T17:00:00Z
---

# Policies

| Concept                                                     | Status     | Notes                                               |
| ----------------------------------------------------------- | ---------- | --------------------------------------------------- |
| [Engineering](engineering.md)                               | stable     | Discipline, conventions, commits, DO-NOT list, done |
| [Verification and reporting](verification-and-reporting.md) | stable     | Evidence ladder, statuses, report sections          |
| [Security](security.md)                                     | stable     | Secrets, input, access boundaries, scans            |
| [Untrusted repositories](untrusted-repositories.md)         | stable     | Code from another account: read with repo-check, contain it, pin it |
| [Cryptography](crypto.md)                                   | stable     | Hashes, signatures and keys per job; algorithm labels and migration; the crypto check |
| [Specs first](specs-first.md)                               | stable     | Eight component sections, doc-to-code links         |
| [Repository organization](repo-organization.md)             | stable     | Layout first, folders by role, one dependency direction, growth warnings |
| [UI and UX](ui-ux.md)                                       | stable     | Tokens, one centred column, phone navigation, HIG, rendered evidence, truthfulness |
| [Bounded intake](bounded-intake.md)                         | stable     | Targeted reads and summary commands                 |
| [Release notes](release-notes.md)                           | stable     | Changelog line shape and the one GitHub release format |
| [Owner preferences](owner-preferences.md)                   | stable     | Render root, TEST only, scope, toolchain, pi        |
| [Engineering rules (deprecated)](engineering-rules.md)      | deprecated | Superseded by `engineering.md`                      |

The security model (what stays on the server, card data, controls, what is not protected) is the
public [SECURITY.md](../../docs/SECURITY.md); the TEST-only rule is
[ADR-001](../decisions/ADR-001-test-only-enforced-in-code.md).
