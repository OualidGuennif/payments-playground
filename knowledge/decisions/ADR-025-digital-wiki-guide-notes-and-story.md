---
type: Decision
title: "ADR-025: The digital wiki is a guide, short technical notes and a scrolled payment story"
description: "Owner, 2026-11-28: /wiki becomes a guide to the playground, /wiki/technical short notes linking to Adyen's docs, /wiki/payments a scrolled story of one payment, with GSAP from the root lockfile."
tags: [decision, digital, wiki, gsap, ui]
status: stable
generated:
  by: claude-code/opus-5.5
  at: 2026-11-29T00:50:00Z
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

**Superseded in part (2026-11-29).** [ADR-027](ADR-027-digital-wiki-ten-implementation-tips.md)
removed the payment story and the technical notes and put ten implementation tips in their place.
The guide, the GSAP registration and the motion rules below still stand.

**Context.** The wiki was one long page of ten dense sections, hard to read and to navigate. The
owner asked (2026-11-28) for a guide to using the playground with a little GSAP, shorter technical
notes that send the reader to Adyen's docs, and a page modelled on Ai2's scrolled explainer that
tells the front end, the back end and the payment lifecycle simply, including immediate and manual
capture and the methods that can only be captured at once. The UI rules behind it are written once
in [the UI policy](../policies/ui-ux.md), so no agent needs telling again.

**Decision.**

- `/wiki` is the guide: a live Sessions demo. The first version drew the workbench by hand; the
  owner found it ugly and asked for a real session the reader starts and pays (2026-11-28), with
  `allowedPaymentMethods` `cartebancaire, visa, mc, amex, discover, diners, cup`. A coach names
  five steps (session, card, Pay, result, webhook) and ticks each when its real event arrives,
  beside the workbench's own checkout card and inspector; rows under it then send the reader to
  the full workbench, Adyen's test cards and Adyen's Test Cards Chrome extension. Nothing starts on load: each start creates a TEST order. The owner found that
  version misaligned and wordy, its titles slogans (2026-11-28): the coach and the checkout now
  share a row (one top, one bottom, one padding) and the inspector runs across
  the page under them, which reads better on a 15-inch laptop than three narrow columns; the
  panes open at the card form's height, so the page keeps its length when the session starts, the
  coach's five steps share that height and the button that starts the session sits on top of the
  card pane; a step or a row is a name and one or two short sentences, each step says which side
  runs it (Front-end or Back-end), a switch picks the test card's result, and before the start the
  card pane shows the main fields of the `/sessions` body, with the merchant account of the
  profile in use. A second cut the same day removed what repeated the page: the guide's title and
  lead (the green "Wiki" over the tabs is its `h1`, a size up), the panes' header rows and the
  result card's Back Office button. The coach and the request were Adyen navy in both themes; the
  owner liked that by night and found it hard on the eyes by day, so in the light theme they are
  white with green accents, like the inspector. A third cut the same day: the full-width green
  bar did not read as a button, so "Start a session" is a pill with a play mark under the
  request's last line; the space under it holds a "Did you know?" in Adyen's favour, set as a till
  receipt after bfcm.adyen.com, with the figures adyen.com's home page showed that day and a link
  to it; and the page gets a CSS entrance (panes and steps rise, the request is uncovered line by
  line, the receipt feeds out and its figures roll in, the button rings three times), every run
  finite and none under reduced motion.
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

**Not chosen.** A drawing of the workbench: it showed an invented screen where the real one was
a click away. Copying adyen.com's pages, which the owner named for their motion and scrolling:
only the ideas are taken (expo-out entrances, rows that rise as they scroll in). A marketing
voice, with a slogan for a title and a paragraph under it: the owner asked for names and facts,
and the receipt is the one place that praises Adyen, in Adyen's own figures. Adyen's logo on the
receipt: the playgrounds carry their own mark (`PlaygroundWordmark`), so the receipt says Adyen
in type. A receipt that rotates its facts: a loop longer than five seconds needs a pause control,
and five rows fit at once. CSS scroll-driven animations alone: Baseline only since 2026-10-27 and the owner
asked for GSAP; they stay the choice for simple reveals. Copying Ai2's drawings or wording: the
story is our own, about payments.

**Consequences.** Every wiki page reads in full without JavaScript and under reduced motion; the
demo itself needs scripts and says so, while its steps stay readable. `POST /api/digital/sessions`
now refuses an `allowedPaymentMethods` that is not a short list of method types. The
story's claims about capture come from the same table as the Back Office, so a capability change
updates both. Links to the old anchors (`/wiki#lifecycle` and others) land on the guide's top.
