---
type: Decision
title: "ADR-025: The digital wiki is a guide, short technical notes and a scrolled payment story"
description: "Owner, 2026-11-28: /wiki becomes a guide to the playground, /wiki/technical short notes linking to Adyen's docs, /wiki/payments a scrolled story of one payment, with GSAP from the root lockfile."
tags: [decision, digital, wiki, gsap, ui]
status: stable
generated:
  by: claude-code/opus-5.5
  at: 2026-11-28T21:00:00Z
sources:
  - id: wiki
    resource: ../../apps/adyen-digital/src/app/wiki
    title: "The three wiki pages"
  - id: components
    resource: ../../apps/adyen-digital/src/components/wiki
    title: "The wiki's client components, story data and GSAP registration"
  - id: capabilities
    resource: ../../packages/platform/lifecycle.ts
    title: "PAYMENT_METHOD_CAPABILITIES, which the story and the notes read"
  - id: narrative
    resource: https://narrative.allen.ai/scaling-up-training
    title: "Ai2's scrolled explainer the owner named as the model (read 2026-11-28)"
---

# ADR-025: The digital wiki is a guide, short technical notes and a scrolled payment story

**Context.** The wiki was one long page of ten dense sections, hard to read and to navigate. The
owner asked (2026-11-28) for a guide to using the playground with a little GSAP, shorter technical
notes that send the reader to Adyen's docs, and a page modelled on Ai2's scrolled explainer that
tells the front end, the back end and the payment lifecycle simply, including immediate and manual
capture and the methods that can only be captured at once. The UI rules behind it are written once
in [the UI policy](../policies/ui-ux.md), so no agent needs telling again.

**Decision.**

- `/wiki` is the guide: one annotated Sessions workbench and eight steps (pick a flow, set the
  scenario, pay with a test card, read the Adyen Web callbacks, the API calls and the webhook, act
  on the order in the Back Office, bring your own TEST account); the step in view lights its part
  of the drawing.
- `/wiki/technical` keeps one short section per topic, each with links to Adyen's docs, and the
  capability table rendered from `PAYMENT_METHOD_CAPABILITIES`.
- `/wiki/payments` follows one order through three chapters (front end, back end, after the
  payment) beside a sticky SVG drawing on an Adyen navy stage (its own `--color-stage*` tokens, the
  same in both themes) that GSAP moves as the reader scrolls. The wiki tabs read Guide, Payment
  story and Technical notes, short enough for a 375 px phone. A switch compares immediate and manual
  capture; the methods that cannot be captured separately are read from
  `PAYMENT_METHOD_CAPABILITIES` (`separateCapture: false`), never listed by hand.
- The digital app takes `gsap` 3.15.1 and `@gsap/react` 2.1.2, the versions the store already pins
  in the root `bun.lock` (ADR-019), so nothing new is downloaded.

**Not chosen.** CSS scroll-driven animations alone: Baseline only since 2026-10-27 and the owner
asked for GSAP; they stay the choice for simple reveals. Copying Ai2's drawings or wording: the
story is our own, about payments.

**Consequences.** Every wiki page reads in full without JavaScript and under reduced motion. The
story's claims about capture come from the same table as the Back Office, so a capability change
updates both. Links to the old anchors (`/wiki#lifecycle` and others) land on the guide's top.
