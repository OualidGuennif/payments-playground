---
type: Policy
title: "UI and UX"
description: "Sober interfaces: tokens in one file with light and dark sets, AA contrast, phone first, shared blocks, unknown never reads as fine, a visual yes before shipping."
status: stable
generated:
  by: aeion-factory/1.0
  at: 2026-12-07T21:00:00Z
sources:
  - resource: ../../packages/ui/theme.ts
    title: "The theme tokens"
  - resource: ../../packages/ui/styles.css
    title: "The shared light and dark token sets, and the page width tokens"
  - resource: https://developer.apple.com/design/human-interface-guidelines/design-principles
    title: "Apple HIG, design principles: familiarity, flexibility, simplicity (read 2026-11-27)"
  - resource: https://developer.apple.com/design/human-interface-guidelines/layout
    title: "Apple HIG, layout: align, group with space, backgrounds fill the window (read 2026-11-27)"
  - resource: https://www.w3.org/WAI/WCAG22/Understanding/visual-presentation.html
    title: "WCAG 2.2 SC 1.4.8 Visual Presentation: lines of at most 80 characters"
  - resource: https://github.com/GoogleChrome/modern-web-guidance
    title: "Chrome's Modern Web Guidance: per-pattern guides for agents (read 2026-11-28)"
  - resource: https://developer.apple.com/design/human-interface-guidelines/motion
    title: "Apple HIG, motion: purposeful, brief, optional under Reduce Motion"
  - resource: ../decisions/ADR-025-digital-wiki-guide-notes-and-story.md
    title: "ADR-025: the digital wiki as a guide, technical notes and a scrolled story"
  - resource: ../decisions/ADR-027-digital-wiki-ten-implementation-tips.md
    title: "ADR-027: the digital wiki's ten implementation tips, their toplines and their scroll"
  - resource: ../decisions/ADR-028-digital-home-wiki-boarding-pass.md
    title: "ADR-028: the wiki's boarding pass on the digital front page and its entrance"
  - resource: ../decisions/ADR-029-digital-seasonal-ambience.md
    title: "ADR-029: the digital seasonal ambience and the switch that hides it"
---

# UI and UX

Sober and exact rather than decorative. The [owner's preferences](owner-preferences.md) win over this page. A project lists its interface folder in this doc's
`sources`, so the [doc gate](../components/doc-gate.md) asks for this page before an edit under it.

## Tokens

- Every colour, radius, font size and spacing value is a token in one file, with a light and a dark
  set (system preference and an explicit choice). A hard-coded colour is a dark-mode bug. The dim
  under an overlay is a token too: `--backdrop` under a sheet the visitor may leave,
  `--backdrop-strong` under a dialog that must be answered (the 3D Secure popup). A page that is
  not ours keeps its own colour in both sets: `--color-issuer-page`, the white of a card
  issuer's page in a whole-screen 3D Secure challenge.
- Text meets WCAG AA (4.5:1). One primary colour and one accent; amber and red only for meaning.
- A spacing scale (for example 4, 8, 12, 16, 20, 28, 44 px) and a type scale; tabular figures for
  amounts and times.

## Layout and behaviour

- Phone first: every changed screen checked at 375 px and 1440 px, light and dark. Tables stack into
  cards on small screens; touch targets are at least 44 px; a bottom tab bar on phones when there
  are a few destinations.
- Every screen has its empty, loading and error states designed, not left to a default.
- Page width (owner, 2026-11-27): on a wide window the content stays in one centred column, so the
  eye does not cross a 15-inch laptop from edge to edge. The tokens: `--page-max` 1140 px for a
  page, `--page-max-wide` 1240 px for two columns that need it (a checkout beside its inspector, the
  store's header row), `--page-max-workbench` 1440 px for the Styling workbench, side margins
  `--page-gutter` `clamp(16px, 4vw, 48px)` and `--measure` 68ch for running text (WCAG 1.4.8 asks
  for at most 80 characters). They live in `packages/ui/styles.css`, and with the same values in
  the store's own `globals.css`. A page and its footer share the column's edges; backgrounds still
  fill the window (Apple HIG, Layout). Changed screens are also checked at 1710 px, a 15-inch
  MacBook Air set to More Space.
- One grid (owner, 2026-11-28): blocks that sit side by side share their top, their bottom, their
  padding and their header row, and what follows them reuses their columns. Space separates
  groups, so text is never packed to fill a block.
- Shared building blocks before new components: page header, section, stat, meter, list, card.
- No inline styles (a strict content security policy will drop them).
- Motion only to show a change of state (140–220 ms), none under reduced motion.
  The digital guide also has an entrance, in CSS, which the owner asked for (2026-11-28,
  [ADR-025](../decisions/ADR-025-digital-wiki-guide-notes-and-story.md)): every run ends, and
  reduced motion gets none. The digital front page's boarding pass has one on the same terms
  (owner, 2026-11-29, [ADR-028](../decisions/ADR-028-digital-home-wiki-boarding-pass.md)), and
  after it one loop that does not end, by the owner's word the same evening: its plane keeps
  flying an arc from TEST to LIVE, drawing its line, and LIVE lights up as it lands, on transforms
  and opacity only, never under reduced motion and only once the page's script runs, and the
  footer's "Hide ambience" stops it, which is its pause.
- A plain wordmark; no ornament that carries no information; no caption that says nothing.

## Navigation

- Every screen can be reached and left on a phone: a visible way in from the main navigation and
  a visible way back.
- One primary navigation, which shows the current place. On a phone it is a bottom tab bar for up
  to five destinations, otherwise a menu button that opens the full list.
- Nothing exists only on hover: what a hover reveals also opens by tap and by keyboard.
- A screen has its own URL, so reload, back and a shared link land on it. Back returns to the
  previous screen with its state (scroll position, filters, what was typed).
- No horizontal scroll at 375 px. A wide table stacks into cards or scrolls inside its own frame.
- Focus follows the reading order; every control is reachable by keyboard with a visible focus.

## Sources every UI change follows

The owner asked once (2026-11-28) and should not have to ask again, in any app:

- **Apple HIG.** Read the page that matches the change (design principles, layout, typography,
  motion, accessibility) before designing it.
- **Chrome's Modern Web Guidance.** Read the guides that match from the repository, for example
  `gh api repos/GoogleChrome/modern-web-guidance/contents/skills/modern-web-guidance/guides/ui-behaviors/motion.md --jq .content | base64 -d`:
  always `accessibility/accessibility` and `css/css`, then the pattern's own guide
  (`ui-behaviors/motion`, `ui-behaviors/scrollytelling`, `ui-components/scrollspy`,
  `visual-design/improve-text-layout-and-legibility`, and so on; `skills/modern-web-guidance/SKILL.md`
  lists how to search them). Its `npx modern-web-guidance` command is not run: it executes an
  unpinned npm package (AGENTS.md rule 8). A Baseline Widely available feature needs no fallback;
  a newer one gets the guide's fallback or is a progressive enhancement.
- **Words.** Copy goes through the `humanizer` skill before it ships. A deep topic is two or three
  plain sentences and a link to Adyen's documentation, not a restatement of it. A title names
  the thing ("Test cards"), never a slogan, with one exception the owner asked for (2026-11-29):
  the titles of the digital wiki's ten tips are toplines in the voice of adyen.com. A step or a
  row is one or two short sentences of fact; a line that only reassures or sells is cut (owner,
  2026-11-28).

## Motion with GSAP

GSAP is the library for page motion: the agentic store (ADR-019) and the digital wiki (ADR-025),
`gsap` 3.15.1 and `@gsap/react` 2.1.2 pinned exactly from the root `bun.lock`.

- One `gsap.ts` per app registers the plugins once; components animate inside `useGSAP` and
  `gsap.matchMedia("(prefers-reduced-motion: no-preference)")`, so unmounting reverts everything.
- The markup's own state is the final, complete state: with reduced motion, without JavaScript or
  before hydration the page reads in full and nothing stays hidden.
- Animate `transform`, `opacity` and SVG strokes only. Nothing flashes more than three times a
  second; a loop longer than five seconds has a pause control (the ambience's is the footer's "Hide
  ambience", [ADR-029](../decisions/ADR-029-digital-seasonal-ambience.md); the flipping title of the
  digital wiki's tip 02 has a pause button in the tip's corner,
  [ADR-027](../decisions/ADR-027-digital-wiki-ten-implementation-tips.md)).
- A scrolled story keeps a sticky drawing beside its steps (above them on a phone). Each step says
  in words what the drawing shows, buttons that move the drawing are shortcuts next to "or keep
  scrolling", and its steps may run 400 to 900 ms because the reader drives them. The digital
  wiki's tips ([ADR-027](../decisions/ADR-027-digital-wiki-ten-implementation-tips.md)) keep the
  mechanism with a rail in place of the drawing: the rail is decoration, hidden from screen
  readers, and each step says its own number to them.

## Truthfulness

- An unknown or missing value reads "unknown", never "fine"; a blank is not zero.
- A visual change gets a human's visual yes before it ships.
- Passing checks are not a rendered page. A report says which it has: code verified, browser
  verified (the screen opened in a real browser at both widths, its navigation walked) or not
  observed. A level is never claimed from the one below it.
