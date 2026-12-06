---
type: Decision
title: "ADR-010: Dark mode is one data-theme attribute over two token sets"
description: "An inline script sets data-theme on <html> before paint; every colour is a token defined for light and dark; digital's checkout follows the theme, styling's Drop-in never does."
tags: [decision, ui, theme, dark-mode]
status: stable
generated:
  by: claude-code/opus-5.5
  at: 2026-12-06T11:05:00Z
sources:
  - id: theme
    resource: ../../packages/ui/theme.ts
    title: THEME_SCRIPT, currentTheme, the storage key and change event
  - id: tokens
    resource: ../../packages/ui/styles.css
    title: Light and dark token sets
  - id: shell
    resource: ../../packages/ui/components.tsx
    title: ThemeScript, ThemeToggle, ThemeCycle, TestPill, AppShell
  - id: workbench
    resource: ../../apps/adyen-digital/src/components/workbench/FlowWorkbench.tsx
    title: The theme-driven remount
  - id: methods
    resource: ../../apps/adyen-digital/src/checkout/methods.ts
    title: securedFieldStyles on every method typed into secured fields
---

# ADR-010: Dark mode is one data-theme attribute over two token sets

**Context.** The owner asked for a dark mode in digital and styling, switched by a sliding toggle
that is easy to find on a phone (2026-10-09). Colours were partly hard-coded, digital and IPP share
`AppShell` (agentic did until it moved to Bun on 2026-11-15, see below), styling's preview must keep
showing the merchant's configured look, and Adyen's secured-field iframes take their colours only
when they mount. The `AppShell` footer reads "Adyen Web 6.48.1" since 2026-11-15. The Bun agentic
store has its own light and dark tokens in `src/app/globals.css`, switched by `prefers-color-scheme`
only.

**Decision.**

- `THEME_SCRIPT` runs inline in every root `layout.tsx` `<head>`: it sets `data-theme` on `<html>` from the
  stored choice (`localStorage` `playground-theme`) or `prefers-color-scheme`, so the first paint is
  already in the right theme. The same script handles the toggle by event delegation, so it works
  before React hydrates, and announces changes with `playground-themechange`. Amended 2026-11-29:
  an app may name the theme a visitor with no stored choice gets (`themeScript(first)`, rendered by
  `<ThemeScript first>`). adyen-digital names dark, at the owner's request; the page then ignores
  the system preference and its changes, and a stored choice still wins. The styling playground
  names none and follows the system. Amended again the same day, when the owner asked for a
  light, dark and auto button in digital's header: the stored choice has a third value, `auto`,
  which follows the system, and a visitor with no stored choice and no named theme is on `auto`.
  The script writes the mode on `<html data-theme-mode>` beside `data-theme`, so CSS alone shows
  the icon of the mode in use. Digital's header carries one button that turns through auto, light
  and dark (`ThemeCycle`, `[data-theme-cycle]`); the styling playground keeps its two-way switch,
  which stores the other theme as before.
- `packages/ui/styles.css` defines every colour as a token in a light set (`:root`) and a dark set
  (`:root[data-theme="dark"]`). Light values are the ones the playground had before. Amended
  2026-11-28: the `--color-stage*` tokens are a third case, a drawing stage that is dark in both
  themes (Adyen navy, a shade deeper in dark), declared in the light set with only the background
  overridden in the dark set (the digital wiki's story,
  [ADR-025](ADR-025-digital-wiki-guide-notes-and-story.md); the story left with
  [ADR-027](ADR-027-digital-wiki-ten-implementation-tips.md) and the guide still uses them).
- Digital's checkout follows the theme: dark `--adyen-sdk-*` tokens on `.checkout-pay`,
  secured-field `styles` from `securedFieldStyles(theme)`, and a remount when the theme changes.
  Amended 2026-10-16: those `styles` go to every method typed into secured fields (card, stored
  card, gift card, Bancontact, French meal vouchers); with only the card, gift card digits stayed
  dark on the dark theme. Amended 2026-11-28: the issuer's 3DS challenge page is drawn for a white
  page and Adyen keeps its frame transparent, so in dark mode the challenge frame itself is a white
  panel (`adyen-dark.css`), never its parent, which on API only also holds the card form; its dark
  text was unreadable on the dark card. Amended 2026-12-05: API only's own card form gives its
  Secure Fields the page's tokens read at mount (`customCardStyles`), in light and in dark. The
  same day its challenge moved to a popup over the form: the popup's card is `.keep-light`, white
  in both themes for the issuer's page, and the page under it is dimmed with `--backdrop-strong`,
  a token with a light and a dark value like every other. Amended 2026-12-06: on a phone the
  challenge is the whole screen, and the popup and the page under it take `--color-issuer-page`,
  white in both sets, so no dark page shows between the issuer's page and the keyboard.
- Styling's Drop-in column opts out with `.keep-light` (the light token set) and
  `color-scheme: light`: the checkout and the export look the same in both themes. Everything around
  it is the tool's and follows the switch: toolbar, test data, options panel and the canvas, which
  is the tool's background in both themes and never the merchant's `background-secondary` (that
  painted half the page dark with a dark theme in the light playground). A dark checkout is the Dark
  theme preset, chosen in Theme and exported like any other; the switch never changes the theme
  being configured. The first version kept the whole canvas light, which on a phone left a dark
  toolbar over a white page (owner, 2026-10-10).
- Every page sits on fixed green and blue glows over the page colour (`body::before`, both themes),
  and headers stay at the top of the page instead of floating over the content as it scrolls (owner,
  2026-10-10).
- The full-width TEST banner became a permanent TEST pill, visible on mobile too: in the header
  (IPP, agentic), in the footer on digital and styling, whose headers keep only navigation or
  preview controls, the theme switch and settings (owner, 2026-10-10).

**Consequences.** A new colour means a token in both sets; a hard-coded colour is a bug in dark
mode. Toggling the theme on a checkout remounts it, which for Sessions creates a new order,
except once a gift card has paid part of it: that session is resumed instead (amended 2026-11-24,
`checkout/session-restore.ts`). IPP and
agentic get the dark shell for free; their app-specific CSS was not reworked for it.
