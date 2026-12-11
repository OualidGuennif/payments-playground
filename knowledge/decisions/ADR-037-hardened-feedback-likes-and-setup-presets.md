---
type: Decision
title: "ADR-037: Hardened feedback, one like a browser and saved checkout setups on digital"
description: "Owner, 2026-12-11: digital takes feedback with screenshots (styling links to it), encrypted at rest and read only in digital's /console; a header like counted once a browser session; and the checkout setup kept in the browser, with named setups."
tags: [decision, digital, feedback, security, ui]
status: stable
generated:
  by: claude-code/opus-5.5
  at: 2026-12-11T15:00:00Z
sources:
  - id: profiles
    resource: ../../packages/platform/profiles.ts
    title: "PROFILE_ENCRYPTION_KEY and its local fallback, which the feedback key is derived from"
  - id: session
    resource: ../../packages/platform/security.ts
    title: "ensureSession: the signed adyen_session cookie a like is counted under"
  - id: styling-persistence
    resource: ../../apps/adyen-v6-styling/src/components/styling-persistence.ts
    title: "The styling workbench's saved state, the pattern the digital setups follow"
  - id: analytics
    resource: ADR-036-privacy-first-analytics-and-console.md
    title: "ADR-036: the /console this feedback is read in"
---

# ADR-037: Hardened feedback, one like a browser and saved checkout setups on digital

**Context.** The owner wants testers to send feedback with screenshots, to see a like count in the
digital header, and to stop losing the checkout setup (a return from a redirect reset the country
to the United States). Feedback is the first thing the public can upload to these servers, so it
is treated as hostile input from the first byte.

**Decision.**

- **Feedback lives on digital.** A Feedback button in digital's header opens a small dialog: a
  topic from a closed list of nine (General, The Wiki, The Styling, Sessions flow, Advanced flow,
  API only, Pay by Link, MIT, Back Office), a plain-text message and up to four screenshots. The
  styling toolbar's Feedback link opens digital's `/?feedback=1&topic=styling` in a new tab, which
  opens the dialog on The Styling and removes the two parameters from the address. No cross-origin
  post, no CORS. Feedback is read only in digital's `/console`.
- **The upload is bounded and checked before anything is kept.** `POST /api/digital/feedback`
  passes digital's CSRF and same-origin checks, then: 3 an hour and 6 a day per client (/64), 30 a
  day in all; an empty honeypot and two seconds at least between opening the form and sending it;
  18 MiB in all, four files, 4 MiB a file. The message is 10 to 4,000 characters of plain text:
  control, bidirectional, tag and zero-width characters are stripped, and a card number that passes
  Luhn, a CVC and an API key, token or Basic credential are replaced before it is stored.
- **A screenshot is a PNG, a JPEG or a HEIC/HEIF, proved by its bytes.** The browser's file name
  and type are ignored. A PNG's chunks are walked from the signature to `IEND` with nothing after
  it, at most 8,192 px a side and 40 million pixels, and rebuilt with rendering chunks only (no
  `eXIf`, `tEXt`, `iTXt`, `zTXt`). A JPEG's segments are walked from `SOI` to `EOI`, its frame
  bounded the same way, and its `APP1` (EXIF, GPS, XMP), other `APPn` but the ICC profile, and
  comments are dropped. A HEIC/HEIF needs an `ftyp` box with an allowed brand, top-level boxes
  that add up to the file exactly, and no `<svg`, `<script` or `<!doctype` inside. Anything else,
  SVG, HTML, WebP, GIF, PDF and ZIP included, is refused with 400.
- **Encrypted at rest, bounded on disk.** A key derived with HKDF-SHA-256 (`feedback-at-rest-v1`)
  from `PROFILE_ENCRYPTION_KEY` seals each message in SQLite and each image in
  `<database folder>/feedback-blobs/<uuid>.enc` (mode 0600) with AES-256-GCM and a fresh 96-bit IV.
  At most 150 MiB of images and 500 entries: past either, 507 and a plain message, so the 1 GB
  Render disk never fills under SQLite.
- **Read as text in the console.** A message is a React text node in `pre-wrap`: no HTML, no
  Markdown, no link. An image is served decrypted with its checked type, `nosniff`,
  `Content-Security-Policy: default-src 'none'; sandbox`, `Cross-Origin-Resource-Policy:
  same-origin` and `no-store`; a HEIC that the browser cannot show falls back to a download.
- **One like a browser session, no unlike.** Digital's header shows a heart and the count. The
  server counts a like once per `adyen_session` (stored as `sha256:<hex>` of the session id), at
  most five new likes a day per client (/64). The first like turns the heart green and, unless the
  reader asked for reduced motion, throws a burst of small green hearts that fall to the bottom of
  the window with GSAP, transforms and opacity only.
- **The checkout setup stays in the browser.** The last setup of each flow, and up to 15 named
  setups, are kept in `localStorage` (`adyen-digital:setup:last:v1`,
  `adyen-digital:setup:presets:v1`), every field checked when read; no credential is stored. A flow
  opens on its last setup, so a return from a redirect keeps its country, and a part-paid Sessions
  payment being resumed keeps its own.

**Not chosen.**

- An image library to re-encode screenshots: it would be the repository's first native decoder,
  and walking the containers removes the metadata without decoding pixels.
- WebP, GIF or PDF screenshots: each widens the parser for little gain; phones send PNG, JPEG or
  HEIC.
- An unlike: a count that can go down invites toggling, and the owner wanted a simple, permanent
  like.

**Consequences.** Images are not re-encoded, so a well-formed image whose pixels say something
unwanted is kept until the owner deletes it in the console. A like is per browser session: a new
private window can like again, within the per-client daily cap.
