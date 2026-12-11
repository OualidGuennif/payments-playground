---
type: Decision
title: "ADR-029: adyen-digital shows the season, on the store's calendar"
description: "Owner, 2026-11-29: the digital playground gets the agentic store's faint seasonal ambience, a month ahead of the calendar; the calendar is one module in packages/ui, the store's own is pinned to it by a test, and the reader can hide the loop."
tags: [decision, digital, ui, seasons, motion]
status: stable
generated:
  by: claude-code/fable-5.2
  at: 2026-12-11T14:00:00Z
sources:
  - id: calendar
    resource: ../../packages/ui/seasons.ts
    title: "The season calendar: four seasons, each from the 21st of the month before, in UTC"
  - id: calendar-test
    resource: ../../packages/ui/seasons.test.ts
    title: "The boundaries, and the store's calendar pinned to this one day by day"
  - id: ambience
    resource: ../../packages/ui/SeasonalAmbience.tsx
    title: "The ambience layer, the ?season= preview and the footer's switch"
  - id: styles
    resource: ../../packages/ui/ambience.css
    title: "The canvas layer, the drift and its one-minute settle"
  - id: field
    resource: ../../packages/ui/ambience-field.ts
    title: "The particles on one canvas, and the drift's outline"
  - id: store
    resource: ../../apps/adyen-agentic-commerce/src/lib/seasons.ts
    title: "The agentic store's seasons, which keep their own copy of the calendar"
  - id: adr-020
    resource: ADR-020-pay-identity-welcome-offer-and-seasons.md
    title: "ADR-020: the store's seasons, a month ahead, and its ambience"
---

# ADR-029: adyen-digital shows the season, on the store's calendar

**Context.** The agentic store has shown its season since
[ADR-020](ADR-020-pay-identity-welcome-offer-and-seasons.md): a faint ambience of at most sixteen
particles, with each season starting a month ahead of the calendar's. The owner asked
(2026-11-29) for the same discreet ambience behind adyen-digital, starting a month ahead too, "for
example 20 November for winter".

**Decision.**

- One calendar. `packages/ui/seasons.ts` gives `seasonIdFor(date)`: winter from 21 November,
  spring from 21 February, summer from 21 May, autumn from 21 August, the day read in UTC. These
  are the store's dates; the owner's "20 November" was an example of the month ahead.
- adyen-digital draws the ambience behind every page (`packages/ui/SeasonalAmbience.tsx`, mounted
  by `DigitalLayout`): snow that falls, petals that drift, warm motes that rise, leaves that turn.
  Sixteen particles, ten on a phone, in the season's colour, a token for each theme in
  `packages/ui/styles.css`. The layer is fixed, under the content, hidden from screen readers and
  out of a pointer's way.
- The season is the browser's day, read after the page mounts: a page built last week shows
  today's season. `?season=winter|spring|summer|autumn` previews one; any other value is ignored.
- The loop runs longer than five seconds, so the reader can stop it (UI policy, motion): the
  footer carries "Hide ambience" and "Show ambience", and the choice stays in this browser
  (`localStorage`, key `playground-ambience`). With reduced motion the ambience and its switch
  are not shown at all.
- CSS only, `transform` and `opacity`: no script moves a particle.
- The same day the owner asked for the ambience in the styling playground too, so the layer, its
  switch and its stylesheet are shared: `SeasonalAmbience.tsx` and `ambience.css` in `packages/ui`.
  adyen-digital mounts the layer from `DigitalLayout` with the switch in the shell's footer;
  adyen-v6-styling first mounted it in its root layout with the switch on `/` only, and a review
  found the loop running on `/disclaimer`, and on the 404, with nothing to stop it. So each of its
  two pages now mounts the layer itself, with the switch in its footer, and the root layout mounts
  neither; `src/app/pages.test.tsx` fails a file that mounts the layer without the switch. Each
  host keeps its own choice. The digital front page's pass is named after the season, through the
  same `useSeason`.
- A page's own ambient decoration reads the same switch through `useAmbienceHidden`, so one
  control stops every loop: the digital tips page's shooting stars are the first
  ([ADR-027](ADR-027-digital-wiki-ten-implementation-tips.md)).

**Not chosen.**

- The store importing `packages/ui/seasons.ts`. The store's image is built from its own folder
  alone (its Dockerfile copies no shared package), so the import would change a deployed
  service's build. The store keeps its copy of the four comparisons, and
  `packages/ui/seasons.test.ts` fails if the two calendars differ on any day of a leap year.
- The ambience over the content, as in the store. Here it would cross payment forms and JSON.
- A season picked on the server: the front page and the tips page are built ahead of time, so
  their season would be the build day's.

**Consequences.** The store's ambience still has no switch; ADR-020 stands for the store. A new
season needs its colour tokens, its shape in `ambience-field.ts` and its name in the calendar.

**Amended (owner, 2026-12-11).** The owner found the sixteen dots looked like nothing and asked for
a light snow, with a faint drift gathered at the foot of the page. The particles now move on one
canvas (`packages/ui/ambience-field.ts`): one per 15,000 square pixels of winter page, 22 on a
phone and at most 110, far flakes smaller, slower and fainter than near ones, a few soft
out-of-focus flakes in front; fewer petals, motes and leaves in the other seasons. A falling
particle fades into a low two-tone bank (an SVG, 26 px, 16 on a phone) that gathers over the first
minute and then holds still; summer has a warm haze instead. The canvas reads the token through
the layer's computed colour, so a theme switch reaches it within two seconds; it pauses with the
tab and draws nothing under reduced motion. The bullet "CSS only, no script moves a particle" no
longer holds: a canvas animated by `requestAnimationFrame` replaces it. The store took the same
canvas and drift through its own copy of the file (it builds without `packages/`), which
`packages/ui/ambience-field.test.ts` keeps equal.
