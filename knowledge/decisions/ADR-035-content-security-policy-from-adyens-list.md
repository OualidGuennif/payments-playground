---
type: Decision
title: "ADR-035: A Content-Security-Policy built from Adyen's recommended configuration"
description: "The three apps and the landing page send a Content-Security-Policy: Adyen's recommended list, frames, images, connections and form posts left open, plus what Next.js and the wallets need. Supersedes ADR-005."
tags: [decision, security, headers, csp]
status: stable
generated:
  by: claude-code/opus-5.6
  at: 2026-12-26T11:50:00Z
sources:
  - id: adr-005
    resource: ./ADR-005-no-content-security-policy.md
    title: "ADR-005: the first policy was removed for blocking Adyen and wallet resources"
  - id: policy
    resource: ../../packages/platform/security.ts
    title: "contentSecurityPolicy and SECURITY_HEADERS: the policy of digital and styling"
  - id: agentic-policy
    resource: ../../apps/adyen-agentic-commerce/src/lib/csp.ts
    title: "The agentic app's copy of the same policy, which it builds without the platform package"
  - id: tests
    resource: ../../packages/platform/security.test.ts
    title: "The policy's directives, dev against production, and the two copies held equal"
  - id: landing
    resource: ../../render.yaml
    title: "The landing page's own policy, a header of the static site"
  - id: adyen-script-security
    resource: https://docs.adyen.com/development-resources/pci-dss-compliance-guide/script-security/
    title: "Adyen: script security for ecommerce"
verified:
  - at: 2026-12-05
    by: claude-code/fable-5.2
    check: "Local dev, Chromium, console read for violations. Digital: Sessions Drop-in, a TEST card through 3D Secure (Authorised), Advanced, API only, Back Office: none. Styling workbench: none. Agentic chat, wallets, bag, checkout Drop-in: two, fixed (Apple font, Mastercard Click to Pay)."
  - at: 2026-12-05
    by: claude-code/fable-5.2
    check: "Production, v0.32.0, Chromium, no payment: the header on pages and APIs of the three apps; digital Sessions Drop-in with its Secure Fields, API only, the styling workbench, the agentic chat's bag with its wallets: no violation. The landing's deploy failed: no header there yet."
---

# ADR-035: A Content-Security-Policy built from Adyen's recommended configuration

**Context.** ADR-005 removed the first policy: it listed hosts one by one and kept blocking an
issuer's 3D Secure page, a wallet SDK or an icon until someone noticed. The owner asked for a policy
on every app again (2026-12-05) and gave Adyen's recommended configuration, which avoids that
failure by design: it names the hosts scripts, styles and fonts come from, and leaves frames,
images, connections and form posts open, because nobody can list every issuer and wallet host.

**Decision.** One policy, built by `contentSecurityPolicy` and sent with the other security
headers on every page and every API answer of the three apps:

| Directive         | Value                                                                                                   | From                                   |
| ----------------- | ------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| `default-src`     | `'self'`                                                                                                | Adyen                                  |
| `script-src`      | `*.adyen.com pay.google.com *.payments-amazon.com *.paypal.com *.ratepay.com *.cash.app`                | Adyen                                  |
|                   | `'self' 'unsafe-inline'`                                                                                | Next.js: prerendered pages, no nonce   |
|                   | `applepay.cdn-apple.com`                                                                                | Apple's SDK, loaded by Adyen Web       |
|                   | `sandbox.src.mastercard.com sandbox-assets.secure.checkout.visa.com`                                    | Click to Pay, loaded by the card form  |
|                   | `'unsafe-eval'`, in `next dev` only                                                                     | React's dev tooling                    |
| `style-src`       | `*.cash.app`, plus `'self' 'unsafe-inline'`                                                             | Adyen; Next.js and the wallets' styles |
| `font-src`        | `cash-f.squarecdn.com`, plus `'self' applepay.cdn-apple.com`                                            | Adyen; the Apple Pay button's font     |
| `frame-src`       | `*`                                                                                                     | Adyen                                  |
| `img-src`         | `*`, plus `data: blob:`                                                                                 | Adyen; inline icons and pictures       |
| `connect-src`     | `*`                                                                                                     | Adyen                                  |
| `form-action`     | `*`                                                                                                     | Adyen                                  |
| `base-uri`        | `'self'`                                                                                                | not covered by `default-src`           |
| `object-src`      | `'none'`                                                                                                | no plugin content anywhere             |
| `frame-ancestors` | `'none'`                                                                                                | same rule as `X-Frame-Options: DENY`   |

Apple's font and Mastercard's Click to Pay script were seen blocked in a browser before they were
added; Apple's SDK and Visa's sandbox SDK are the scripts Adyen Web 6.50.0 names beside them (its bundle
names the same 39 hosts as 6.48.1, compared 2026-12-26). Not
exercised: Safari, a wallet payment. In production since v0.32.0 on the three apps; the landing's
header waits for a Blueprint sync in Render's dashboard, still absent from the live site on
2026-12-22 ([Docker and Render](../operations/docker-and-render.md#render)). The landing page, a static site with one stylesheet and no script, gets a policy of its own in
`render.yaml`: `default-src 'none'; style-src 'self'; img-src 'self' data:`, no base, no form, no
framing.

**Consequences.**

- The agentic app builds without the platform package, so it holds the same text in
  `src/lib/csp.ts`; `security.test.ts` fails when the two differ.
- The chat's widget is a `srcdoc` frame and inherits the page's policy; its own stricter `meta`
  policy (no connection, the store's images only) still applies on top.
- `'unsafe-inline'` means the policy does not stop an injected inline script. It limits where
  scripts, styles and fonts load from, forbids plugins, a foreign `<base>` and framing. Card data
  stays in Adyen-hosted iframes, the PCI boundary, as before.
- A payment method that loads a script from a host not listed here will be blocked and shows in the
  browser console as a policy violation: Klarna's widget (`x.klarnacdn.net`, off here:
  `useKlarnaWidget: false`) is the known one. Add the host to both copies, with the test.
- Tip 04 of the digital wiki ("Mind your CSP") now describes what the playground itself does.

**Not chosen.**

- A nonce per request with `'strict-dynamic'`: stronger, but Next.js applies a nonce only to pages
  rendered on each request, so every prerendered page would become dynamic, and the widget frame
  and the theme script would need one too. Worth a decision of its own.
- Report-only first: the owner asked for the policy itself, and each flow was exercised locally.
- Listing frame, image and connection hosts: that is what ADR-005 undid.
