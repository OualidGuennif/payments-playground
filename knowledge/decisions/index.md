---
type: Reference
title: Decisions index
description: "One architecture decision record per durable choice."
status: stable
generated:
  by: claude-code/opus-5.6
  at: 2027-01-02T10:47:00Z
---

# Decisions

Each ADR states its context, the decision and its consequences. Supersede an ADR with a new one
(`status: deprecated` plus `superseded_by`) rather than rewriting it.

| ADR                                                                                                           | Status | Decided                  |
| ------------------------------------------------------------------------------------------------------------- | ------ | ------------------------ |
| [ADR-001: TEST only, enforced in code](ADR-001-test-only-enforced-in-code.md)                                 | stable | before 2026-08           |
| [ADR-002: The official Adyen Node library, not fetch](ADR-002-official-adyen-node-library.md)                 | stable | before 2026-08           |
| [ADR-003: SQLite on a single instance](ADR-003-sqlite-single-instance.md)                                     | stable | before 2026-08           |
| [ADR-004: One Adyen Web and one Preact](ADR-004-one-adyen-web-and-one-preact.md)                              | deprecated (ADR-014) | 2026-10-09 (Preact part) |
| [ADR-005: No Content-Security-Policy](ADR-005-no-content-security-policy.md)                                  | deprecated (ADR-035) | before 2026-08           |
| [ADR-006: Adyen Web as one bundle in dev](ADR-006-adyen-web-one-bundle-in-dev.md)                             | deprecated (ADR-014) | 2026-10-09               |
| [ADR-007: Order state from authoritative events](ADR-007-order-state-from-authoritative-events.md)            | stable | 2026-10-09               |
| [ADR-008: Redirects follow the browser origin](ADR-008-redirects-follow-the-browser-origin.md)                | stable | 2026-10-09               |
| [ADR-009: No secrets in Docker images](ADR-009-no-secrets-in-images.md)                                       | stable | 2026-10-09               |
| [ADR-010: One theme attribute, two token sets](ADR-010-one-theme-attribute-and-token-sets.md)                 | stable | 2026-10-10               |
| [ADR-011: Adopt Æion Factory v1.7.0](ADR-011-adopt-aeion-factory.md)                                          | stable | 2026-10-31               |
| [ADR-012: The agentic app on Bun and Next.js](ADR-012-agentic-app-on-bun-and-next.md)                         | stable | 2026-11-15               |
| [ADR-013: Æion Template v4.0.3, no Graphify or Archify](ADR-013-aeion-template-v4-without-source-analysis.md) | stable | 2026-11-15               |
| [ADR-014: Every playground on Bun, Next.js, Elysia and Eden](ADR-014-every-playground-on-bun-and-next.md)      | stable | 2026-11-15               |
| [ADR-015: Customer accounts and agent network tokens](ADR-015-customer-accounts-and-agent-network-tokens.md)  | stable | 2026-11-17               |
| [ADR-016: A client assertion's aud may be the token endpoint](ADR-016-client-assertion-audience-for-mcp-clients.md) | stable | 2026-11-18               |
| [ADR-017: MCP Apps UI on the UCP MCP server](ADR-017-mcp-apps-ui-on-the-ucp-server.md) | stable | 2026-11-18               |
| [ADR-018: Ask agent, Flue in-process on the store's own MCP](ADR-018-ask-agent-flue-in-process.md) | stable | 2026-11-25               |
| [ADR-019: Flagship storefront, product feed, GSAP, Personal Shopper](ADR-019-flagship-storefront.md) | stable | 2026-11-27               |
| [ADR-020: Pay email step, first-order welcome offer, seasons](ADR-020-pay-identity-welcome-offer-and-seasons.md) | stable | 2026-11-27               |
| [ADR-021: Durable Personal Shopper grant, chat-pay confirmation, checkout in the chat](ADR-021-durable-ask-grant-step-up-and-in-chat-checkout.md) | stable | 2026-11-27               |
| [ADR-022: The server decides when a Sessions order gets a new session](ADR-022-sessions-renewal-decided-by-the-server.md) | stable | 2026-11-27               |
| [ADR-023: Adyen Web completes a Sessions redirect](ADR-023-sessions-redirect-completed-by-adyen-web.md) | stable | 2026-11-28               |
| [ADR-024: A stored profile opens only with its browser's key](ADR-024-profiles-sealed-with-a-browser-key.md) | stable | 2026-11-28               |
| [ADR-025: The digital wiki is a guide, technical notes and a payment story](ADR-025-digital-wiki-guide-notes-and-story.md) | stable | 2026-11-28               |
| [ADR-026: Each visitor session has its own shopper reference](ADR-026-shopper-reference-per-visitor-session.md) | stable | 2026-11-28               |
| [ADR-027: The digital wiki is a guide and ten implementation tips](ADR-027-digital-wiki-ten-implementation-tips.md) | stable | 2026-11-29               |
| [ADR-028: The digital front page hands out the wiki's boarding pass](ADR-028-digital-home-wiki-boarding-pass.md) | stable | 2026-11-29               |
| [ADR-029: adyen-digital shows the season, on the store's calendar](ADR-029-digital-seasonal-ambience.md) | stable | 2026-11-29               |
| [ADR-031: /mcp serves a guest, sign-in asked by the tool that needs it](ADR-031-guest-mcp-and-tool-level-sign-in.md) | stable | 2026-12-03               |
| [ADR-032: One conversational checkout; an agent carries no card data](ADR-032-conversational-checkout-and-no-agent-card-data.md) | stable | 2026-12-03               |
| [ADR-033: A confirmed order takes its own lines out of the bag; the conversation resolves the bag, the address and the offer](ADR-033-paid-lines-leave-the-bag-and-the-conversation-resolves-it.md) | stable | 2026-12-04               |
| [ADR-034: The agentic store never calls GET /sessions/{id}; the webhook settles](ADR-034-agentic-sessions-settled-by-webhook.md) | stable | 2026-12-04               |
| [ADR-035: A Content-Security-Policy built from Adyen's recommended configuration](ADR-035-content-security-policy-from-adyens-list.md) | stable | 2026-12-05               |
| [ADR-036: Cookieless, privacy-first analytics and one hardened /console in each app](ADR-036-privacy-first-analytics-and-console.md) | stable | 2026-12-11               |
| [ADR-037: Hardened feedback, one like a browser and saved checkout setups on digital](ADR-037-hardened-feedback-likes-and-setup-presets.md) | stable | 2026-12-11               |
| [ADR-038: PAP Sessions need P-256, a curve that ends in 2027](ADR-038-pap-sessions-need-p-256.md) | stable | recorded 2027-01-02      |
