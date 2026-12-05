---
type: Decision
title: "ADR-028: The digital front page hands out the wiki's boarding pass"
description: "Owner, 2026-11-29: the wiki gets a place on the front page of adyen-digital, a boarding pass from TEST to go-live with the two ways in, on the model of the guide's receipt."
tags: [decision, digital, wiki, home, gsap, ui]
status: stable
generated:
  by: claude-code/fable-5.2
  at: 2026-12-05T17:45:00Z
sources:
  - id: pass
    resource: ../../apps/adyen-digital/src/components/home/WikiPass.tsx
    title: "The boarding pass: markup, the board's letters and the tilt under a mouse"
  - id: flaps
    resource: ../../apps/adyen-digital/src/components/home/flaps.ts
    title: "The letters a board tile shows before it stops on its own"
  - id: page
    resource: ../../apps/adyen-digital/src/app/page.tsx
    title: "The front page: the pass, then the flow tiles"
  - id: styles
    resource: ../../apps/adyen-digital/src/styles/home.css
    title: "The pass's paper, its slot, its entrance and its living route"
  - id: barcode
    resource: ../../apps/adyen-digital/src/components/home/barcode.ts
    title: "The EAN-13 number printed under the pass's barcode"
---

# ADR-028: The digital front page hands out the wiki's boarding pass

**Context.** The front page of adyen-digital was only the flow tiles, and the wiki was a word in
the footer. The owner asked (2026-11-29) for "an incredible place" for the wiki on the front page,
with a GSAP effect on the model of the guide's "Did you know?" receipt. The same day, on seeing
the tips page, he asked for less text and fewer elements, so the pass carries only what a reader
needs to choose.

**Decision.**

- A boarding pass sits above "Checkout flows" (`components/home/WikiPass.tsx`): its name, a route
  drawn as two departure boards, TEST and LIVE, with a plane between them (a paper plane on a
  straight line at first, an airliner on an arc since the revision below), and a stub with the
  two ways in: "The Guide" to `/wiki` and the tips' title to `/wiki/tips`. The first version also
  had a title, "The wiki: from TEST to go-live", and a sentence that counted the guide's steps and
  the tips; the owner found that too much text the same day. The name is all the pass says now, and
  it carries the season the ambience shows ([ADR-029](ADR-029-digital-seasonal-ambience.md)):
  "Winter boarding pass" from 21 November, "Boarding pass" until the page has mounted. A screen
  reader hears ": the wiki" after it.
- The route and the barcode are decoration, hidden from screen readers. The words and the two
  links say everything, and they are in the server's HTML.
- The pass is a cousin of the receipt: the same paper, out of the same kind of slot. Its entrance
  is CSS (`home.css`), so it runs from the first paint and without script: the paper feeds out,
  then the plane takes off. It runs once and ends in under three seconds; the revision below
  replaces the take-off with a loop unless the ambience is hidden.
- The script adds two things, inside `useGSAP` and `gsap.matchMedia`: each board tile turns
  through a few letters before it stops on its own (`flaps.ts`), and under a mouse the paper
  tilts three degrees at most while a soft light follows the pointer. Without script, or with
  reduced motion, the pass is simply there, with TEST and LIVE on its boards.
- LIVE is a word on a drawing. The playground stays TEST only: the pass adds no route, no key and
  no link to a live host.
- On a phone the stub goes under the pass and the route under its name.
- Revised the same evening (owner, 2026-11-29): the two ways in read "Check-in here" (`/wiki`) and
  "Onboarding" (`/wiki/tips`); the barcode keeps its drawn strip and gains its number, printed
  small under it across its whole width (2026112900647, in GS1's 200 to 299 range for a store's
  own use, so it names no product); the name sits in the pass's top left corner at every width,
  the route under it. The route is a dashed arc from one board to the other, flatter on a wider
  row, and the plane a small airliner seen from above (the owner asked for a plain plane icon and
  "un demi cercle" in place of the straight line). In place of the take-off the plane keeps flying
  the arc from TEST to LIVE, every 8 s, on a small swell, drawing the line it has flown, and LIVE's
  board lights up as it lands. Reduced motion never shows it; it starts only once the page's script
  runs (`data-loop`), since only the script can stop it; and the footer's "Hide ambience" stops it,
  which is the pause WCAG 2.2.2 asks of a loop that does not end; the pass then climbs once
  from TEST to the arc's apex and stays still.

**Not chosen.**

- A hero with a headline and a paragraph: more words on a page whose job is to let a reader pick
  a flow.
- A seventh tile for the wiki: it would be one tile among flows, which is the place it had.
- A list of facts on the pass (gate, environment, counts): decoration, cut on the owner's second
  remark.
- Bars encoding the number module for module: tried the same evening, and the owner found them
  ugly next to the drawn strip, which he kept.
- Dashes flowing towards LIVE: tried the same evening, replaced by the crossing plane, which says
  the direction with one moving thing. A straight crossing and a paper plane followed, then gave
  way to the arc and the airliner.

- Amended 2026-12-05 (owner: "rends les dynamiques avec l'heure du browser"): the twelve digits
  under the strip are the reader's own year, month, day, hour and minute (`passNumberAt`), then
  the check digit, and change with each minute. The server and the first paint print the fixed
  2026112900647, since no reader's clock exists there; a year from 2000 to 2999 keeps the number
  in GS1's 200 to 299 range.

**Consequences.** The front page is taller than the window on a small laptop, so it can scroll.
The UI policy's motion rule gains an owner exception for this entrance and for the route's loop. The `/` rows of the
component doc name the pass.
