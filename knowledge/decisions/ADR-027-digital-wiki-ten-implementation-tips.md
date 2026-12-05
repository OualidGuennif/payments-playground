---
type: Decision
title: "ADR-027: The digital wiki is a guide and ten implementation tips"
description: "Owner, 2026-11-29: the payment story and the technical notes leave the wiki; /wiki/tips carries ten short tips, a signed note and the playground's own Sessions and Advanced payloads, on the story's scroll mechanism without its drawing."
tags: [decision, digital, wiki, gsap, ui]
status: stable
generated:
  by: claude-code/fable-5.2
  at: 2026-12-05T18:05:00Z
sources:
  - id: tips
    resource: ../../apps/adyen-digital/src/components/wiki/tips.ts
    title: "The ten tips, the signed note and the reading list, as data"
  - id: page
    resource: ../../apps/adyen-digital/src/app/wiki/tips/page.tsx
    title: "The tips page: tips, signed note, bonus payloads"
  - id: payloads
    resource: ../../apps/adyen-digital/src/server/samplePayloads.ts
    title: "The bonus payloads, built by the request builders with placeholder values"
  - id: config
    resource: ../../apps/adyen-digital/next.config.ts
    title: "The redirects from the two removed routes"
  - id: script-security
    resource: https://docs.adyen.com/development-resources/pci-dss-compliance-guide/script-security/
    title: "Adyen: script security for ecommerce, the recommended CSP (read 2026-11-29)"
  - id: live-endpoints
    resource: https://docs.adyen.com/development-resources/live-endpoints
    title: "Adyen: live endpoints, prefix, regions and the Adyen Web URL per region (read 2026-11-29)"
  - id: apple-principles
    resource: https://developer.apple.com/design/human-interface-guidelines/design-principles
    title: "Apple: Human Interface Guidelines, design principles (read 2026-11-29)"
---

# ADR-027: The digital wiki is a guide and ten implementation tips

**Context.** [ADR-025](ADR-025-digital-wiki-guide-notes-and-story.md) gave the wiki three pages: a
guide, a scrolled story of one payment and short technical notes. The owner kept the guide and
asked (2026-11-29) to delete the technical notes, to drop the story's navy three-lane drawing,
which he found ugly, and to turn that page into "10 Implementation Journey tips": ten points he
gives merchants at the start of an integration, each a short topline in the voice of adyen.com,
with the story's scroll effect, a note he signs, and a bonus that shows the payloads this
playground sends.

**Decision.**

- The wiki has two pages: the guide on `/wiki` and the tips on `/wiki/tips`, named `10 Implementation
  Journey tips` at first and `Implementation tips` since the third pass below. They were two tabs
  under the wiki's name until that pass moved them into the header.
  `/wiki/payments` and `/wiki/technical` answer a temporary redirect to `/wiki/tips`, so an old
  link still lands in the wiki.
- The ten tips are data in `components/wiki/tips.ts`: GitHub and the API Explorer; Sessions with
  Drop-in as the standard; the web best practices; the CSP that 3D Secure
  needs; the go-live checklist; accessibility; idempotency; OAuth 2.0 and HMAC on webhooks; regions,
  prefixes and the Adyen Web URL that goes with each; the MCP server. Each tip is a title of one to
  four lines, at most two short paragraphs and its links; tip 09's rules and hosts wait in a
  disclosure. The words are the owner's, tightened; facts from the removed notes that still help
  went into tips 02, 07 and 08.
- The scroll mechanism is the story's: `useActiveStep` and its reading line. A sticky rail takes
  the drawing's place: a two-digit numeral that rolls from 01 to 10 and a progress line. The
  rail is decoration (`aria-hidden`); every tip says its own number to a screen reader and reads
  in full without script and under reduced motion. Under 900 px the rail is a slim bar pinned to
  the top once the page's script runs.
- Tip 08 quotes Yoda's word order in its title, and its block rises and settles three times when it
  becomes the one being read. Tip 10, "By MCP you will rise.", rises once and stays up while it is
  read. The owner asked for a Yoda GIF; none is committed, because the character belongs to
  Lucasfilm and the repository is public.
- A note signed `@Oualid` follows the tips, plain text with no card, in the first person: start
  coding agents from `adyen-examples`, follow three OWASP lists, and automate a weekly security
  watch, with his twelve sources.
- The bonus prints two request bodies, `POST /sessions` and `POST /payments`, each in a disclosure,
  built on the server by `buildSessionRequest` and `buildPaymentRequest` themselves
  (`server/samplePayloads.ts`): the merchant account, shopper, order and card values are
  placeholders. The page prints what the builders return, and a test pins the placeholders and the
  fields that carry the advice. A line under them tells travel and reservation merchants to add
  `deliverAt`, a field of both requests in `@adyen/api-library` that this playground does not send.
- Three statements are the owner's, from his work with merchants, and were not found on the docs
  pages read for this change: North-East Asia is mandatory for Japanese schemes in Japan, plugins
  usually run the Advanced flow, and `deliverAt` is mandatory for travel and reservations.
- Second pass (owner, 2026-11-29, on seeing the first version): respect the reader, with less
  text and fewer elements, and Apple's design principles as the reference [apple-principles]. A
  title breaks one idea per line; a tip says it in two short paragraphs and keeps longer detail
  for who opens it; a title that warned or excluded became a kind one ("3DS will thank you.",
  "Every shopper is welcome."); the pills, the accent bars and the boxes went, and only the two
  cards that move are cards. `tips.test.ts` pins the line and paragraph limits.
- Third pass (owner, 2026-11-29, on seeing the second): shorter again. The page is "Implementation
  tips" and shows no title of its own. The wiki's name stood over the two tabs at first, larger,
  its letters flapping into place; the owner then asked for both to go and for the sections to sit
  in the header instead, so the header names the page ("Wiki" and "Implementation", his words
  after a first try at "The Guide" and "Implementation Tips") and each wiki page keeps an `h1`
  for screen readers only. From 900 px up the first tip starts about a fifth of the window down:
  under the header it read as stuck to the top while the rail's numeral stood mid-window. Tip 03
  also links to the suite's styling playground, at the owner's request, so
  `styling.payments-playground.com` joins `TIP_LINK_HOSTS`. The header itself is described in
  [the UI package](../components/ui-package.md). The rail keeps its numeral and loses "/ 10" and its
  label; its line stands upright beside the numeral, three numerals tall, and the tips sit a
  little closer together. A tip shows no number of its own: the small numeral over each title, and
  the short line tried after it, went on the owner's word ("keep just the text"), and the number is
  left for screen readers. A title
  that says it all has nothing under it but its links (tips 01 and 02), and tip 02 links to the
  plugins where "2 bis" stood. Tip 02's four ideas share one line and flip from one to the next; the
  loop has no end, so the tip's corner holds a pause button, and without script or under reduced
  motion the four stay a list. Tip 07 loses its second line. Tip 08 reads "OAuth and HMAC, we
  shall." and has a small drawing in its corner, a hovering sage drawn for this page; it is not the
  film character, for the reason given above. The note stands well clear of the last tip: the
  owner's words on agents as one quote, his name right after it, with one link, and security
  apart, its fifteen links behind a disclosure. The bonus is titled "You made it this far!" with no tag over it, and its `deliverAt`
  line ends "(mandatory for scheme compliance)", the owner's words. The page no longer says that
  plugins run the Advanced flow. The box that sent the reader back to the guide is gone: the page
  ends on a small glass disc with an arrow, a link to the page's top. The arrow rises and settles
  three times each time it comes into view and then rests, since a loop longer than five seconds
  would need a pause control. Tip 10's title is written the way an agent writes, after a screenshot
  the owner sent of white monospace type on Adyen navy: one character at a time behind a prompt,
  with a caret that blinks three times and stays. The card was navy in both themes at first; the
  owner then asked for tip 08's colours, so that the two cards read as one kind. The type is the
  page's own monospace stack; the pixel face of the screenshot is a font the repository does not
  have. Tip 04, "Mind your CSP.", has a drawing too: a comic caption that says "Mind the gap" over
  a platform's edge and a train. The owner sent a picture of the Underground's ring and bar; that
  sign is Transport for London's registered mark, so the drawing is an original one, for the same
  reason as the sage. A soft green light follows a mouse over the page, as on the front page's pass, and fainter
  than there because small green text is read over it. Now and then a faint shooting star crosses
  behind the text: three streaks on cycles of different lengths, part of the ambience, so the
  footer's "Hide ambience" removes them and reduced motion never draws them
  ([ADR-029](ADR-029-digital-seasonal-ambience.md)). On the guide, "Where to go next" is cut to
  four links (Adyen's "Build your integration" and standard integration pages, the Test Cards Chrome
  extension, the tips), and the "Next page" box under it is gone, since the fourth row says it.
  `tips.test.ts` and `demo.test.ts` pin the new limits.
- Titles on this page are toplines, some of them jokes, at the owner's request. The UI policy's
  rule that a title names the thing still holds everywhere else.

**Not chosen.**

- Keeping the story without its drawing: twelve steps of text with nothing to look at.
- Keeping the technical notes as a third tab: the owner asked for their removal, and their
  capability table already lives in the Back Office and in
  [the capability reference](../references/capture-and-refund-capabilities.md).
- Hand-written sample payloads: they would drift from what the server sends.
- A CSP for the playground itself, at the time (ADR-005). Since 2026-12-05 the playground sends
  one, with the four directives of tip 04 open
  ([ADR-035](ADR-035-content-security-policy-from-adyens-list.md)).

**Consequences.**

- `PaymentStory.tsx`, `StoryStage.tsx`, `story.ts`, its test, the technical page and their styles
  are deleted. `useActiveStep.ts`, `useReveal.ts` and `gsap.ts` stay.
- Tip 09 prints live URL shapes (`checkoutshopper-live-us`, `[prefix]-checkout-live`) as text. No
  code builds or calls one, no link points at one, and `packages/platform/test-only.ts` is
  unchanged: the playground stays TEST only.
- The tips link to pages outside Adyen's own sites (OWASP and twelve security news sites). A test
  pins the list of hosts, so a new one is a reviewed change.
- Amended 2026-12-05 (owner): tip 01 gains a third link, Adyen's API collection on Postman
  (`www.postman.com/adyendev/adyen-apis`, without the share parameters of the pasted address), and
  `www.postman.com` joins the pinned hosts.
- The page's copy is public and signed with the owner's first name at his request.
