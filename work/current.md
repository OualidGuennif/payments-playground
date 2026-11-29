# Current work

Task state only. One entry per open task, newest first. At most 150 lines, 10 per entry. Finished
tasks are deleted: the commit message and knowledge/ keep what matters. Status: ACTIVE,
WAITING-OWNER, MEASURING, BLOCKED, BACKLOG. An entry is `## <title> — <STATUS>`, then the lines
`- Owner decision:`, `- State:`, `- Next:` (with who), `- Blocker:`, `- Evidence:`.

## Digital v0.20.0: pass arc, phone tips and footer, to production — ACTIVE

- Owner decision: 2026-11-29, in chat: "push main", then the arc and plane, "Bref déploie en prod".
- State: e4ff416..65fb7ca and 66fc57e on develop, not pushed; one review fix uncommitted.
- Next: commit it, final range review, push, PR, CI, merge, tag, deploy (who: agent).
- Blocker: none.
- Evidence: .aeion/tmp/review-*-pi.out; the session handover; ADR-030 kept out in a stash.

## Digital: wiki tips, home pass, seasons (ADR-027) — WAITING-OWNER

- Owner decision: 2026-11-29, in chat: "Oui, go" to the three-lot plan; then the header (sections,
  theme button, settings) and "go PR et go main", unasked; no Yoda GIF, no Underground roundel.
- State: released as v0.19.0 (PR #34, main `4e433d0`) and deployed on 2026-11-29; production was
  read back, with no payment made there.
- Next: the owner looks at `/`, `/wiki` and `/wiki/tips` in production, on a phone too, and says
  what to retouch (who: owner).
- Blocker: none.
- Evidence: knowledge/current/digital-status.md (v0.19.0 deploy row); ADR-027; GitHub release v0.19.0.

## Digital: the 3DS challenge is unreadable on the dark theme — WAITING-OWNER

- Owner decision: 2026-11-28, in chat, with a screenshot: "c'est une catastrophe la page 3DS sur
  fond noir" (Sessions, Drop-in, Adyen's TEST Mastercard); "Oui, release" after the screenshots.
- State: v0.17.0 live (main `1d7f28f`, tag v0.17.0, CI green); the rules are in the served
  stylesheet; the challenge itself paid locally on TEST only (three flows, 375 px and desktop).
- Next: in prod, dark theme, a challenge on the iPhone and in Safari (who: owner).
- Blocker: none.
- Evidence: knowledge/current/digital-status.md (v0.17.0 deploy row); GitHub release v0.17.0.

## Page width on large screens, three apps — WAITING-OWNER

- Owner decision: 2026-11-27, in chat: centre and narrow the content like ElevenLabs and Voyage
  Privé, from UI/UX guidelines and Apple's principles; 2026-11-28 "Oui, go", then "Oui, release".
- State: v0.16.0 live (main `973785c`, tag v0.16.0, CI green); widths checked in prod at 1710 px
  in the three apps; other widths, light theme and the docked Shopper checked locally only.
- Next: look at the three apps on the 15-inch MacBook and say if the column feels right (who: owner).
- Blocker: none.
- Evidence: knowledge/current/digital-status.md (v0.16.0 deploy row); GitHub release v0.16.0.

## Digital v0.18.0: ADR-023 redirect, ADR-024 profiles, ADR-025 wiki, ADR-026 shopper — WAITING-OWNER

- Owner decision: 2026-11-28: Sessions redirect through Adyen Web, Refused only; own TEST
  credentials sealed, HMAC required; the wiki as three pages ("Oui, vas-y"); "Oui, fusionne".
- State: v0.18.0 live (main `ef4f65a`, tag v0.18.0, CI green); in prod the guide is served and two
  visitors get two shopper references; every payment was made locally on TEST only.
- Next: in prod, the guide's look and a payment through it (webhook step), a payment under an own
  profile (add it again), five `DECLINED` on an order (who: owner).
- Blocker: none.
- Evidence: knowledge/current/digital-status.md (v0.18.0 deploy row); GitHub release v0.18.0.

## v0.14.0: Personal Shopper tone, chat Add to bag, page transitions — WAITING-OWNER

- Owner decision: 2026-11-27, in chat: "yes GO !!!!" to the v0.14.0 plan; a personal question gets
  only the store's generic line; "Oui, release" after the screenshots.
- State: v0.14.0 live (main `7a1b274`, tag v0.14.0, CI green); page and picture fades checked in
  prod; the store line and the chat Add to bag stepper checked locally on TEST.
- Next: in prod, ask the Personal Shopper something personal and tap Add to bag in its card
  (who: owner).
- Blocker: none.
- Evidence: knowledge/current/digital-status.md (v0.14.0 deploy row); GitHub release v0.14.0.

## Agentic v0.11.0 to v0.13.0: owner checks in prod — WAITING-OWNER

- Owner decision: 2026-11-27, in chat: the v0.11.0 plan and "Merge"; "Oui, merge" for v0.12.0
  (PR #27); the pasted v0.13.0 plan and the Safari fixes, "jusqu'en prod".
- State: all three live (CI green); guest modal, guest checkout, Test cards, footer and
  signed-out sheet checked in prod; payments made locally on TEST only.
- Next: in prod, a signed-in Pay, a new account's welcome offer and a TEST card through Drop-in;
  on the iPhone, a signed-in chat payment and a website checkout with its email step (who: owner).
- Blocker: none.
- Evidence: knowledge/current/digital-status.md (v0.11.0 to v0.13.0 deploy rows).

## Flagship storefront on the agentic store (ADR-019) — WAITING-OWNER

- Owner decision: 2026-11-27, in chat: implement the six-slice flagship plan and ship it to prod.
- State: v0.10.1 live on Render (main `8a558f6`, tag v0.10.1; v0.10.0's agentic build failed on a
  test importing packages/ui, fixed); guest flows, feed, rail and sheet checked in prod.
- Next: visual yes on prod, a signed-in check with the one-click budget and a payment (who: owner).
- Blocker: none.
- Evidence: knowledge/current/digital-status.md (v0.10.1 deploy row); GitHub release v0.10.1.

## Ask agent on the agentic store, a PAP agent — WAITING-OWNER

- Owner decision: 2026-11-26, v0.9.1 released; same day "fixe tout": canonical host, account email
  on the receipt when signed in, delivery standard/express/pickup point with preset places, test live.
- State: v0.9.3 live (delivery, account receipt, onrender host 308; guest flows checked live). The
  voice password's value is in ask-agent.md, config.test.ts and CHANGELOG.md, repository public.
- Next: signed-in receipt and delivery with the owner's throwaway account (who: owner, then agent);
  rotate `VOICE_MODE_PASSWORD` on Render (who: owner); Pi exemption ends 12-02.
- Blocker: none.
- Evidence: knowledge/current/digital-status.md (v0.9.3 deploy row); GitHub release v0.9.3.

## v0.7.1: ChatGPT widget fixes, card-save return, MCP stylist & ZIP — WAITING-OWNER

- Owner decision: 2026-11-19, in chat: fix widget checkout revert and composer leak, fix `/account`
  card-save 3DS return, expose stylist instructions/prompt on `/mcp`, fix plugin ZIP, ship to `main`.
- State: v0.7.1 merged via PR #18 (`10b59cb`), CI `44434136862` green, tag `v0.7.1`, Render live
  (`dep-dbv4mejm8hqs73almun0`, 01:06:53 UTC); live `/healthz`, `/docs/chatgpt`, ZIP, `/api/return`, `/mcp` 401 verified.
- Next: Refresh ChatGPT MCP connector, test card save on `/account#cards` and live widget checkout (who: owner).
- Blocker: needs the owner's ChatGPT and browser.
- Evidence: knowledge/current/digital-status.md (v0.7.1 deploy row); GitHub release v0.7.1.

## ChatGPT pays with a saved card through the v0.6.0 consent — WAITING-OWNER

- Owner decision: 2026-11-18, in chat: test ChatGPT buying with a card saved in the account.
- State: v0.6.0 released and deployed (main `c072111`, tag `v0.6.0`); no agent has paid with a
  saved card through the new consent screen yet (the last one on Render was v0.3.3's PAP agent).
- Next: save an Adyen test card on the account, reconnect ChatGPT (allow "Pay with your saved
  card", budget above the price), ask it to pay with the saved card (who: owner); then read the
  Back Office trace and order (who: agent).
- Blocker: needs the owner's ChatGPT.
- Evidence: knowledge/current/digital-status.md (v0.6.0 deploy row).

## Passkeys on v0.4.0: owner browser check — WAITING-OWNER

- Owner decision: 2026-11-17, ADR-015 approved; agents choose freely between saved card, front
  payment and a network token (number and expiry only, ContAuth, brand from /cardDetails).
- State: v0.4.0 released and deployed (main `e96de08`); passkeys tested only with a software
  authenticator; a network-token payment Authorised locally on Adyen TEST.
- Next: register a real passkey and sign in with it, on `http://localhost:8003` and on Render
  (who: owner).
- Blocker: needs the owner's device.
- Evidence: knowledge/current/digital-status.md (v0.4.0 row); ADR-015.

## Client address on Render: two-client check — WAITING-OWNER

- Owner decision: 2026-11-17, v0.3.1 released (the limits key on `CF-Connecting-IP` first).
- State: on Render one client is limited whatever first `X-Forwarded-For` entry it forges, and
  Cloudflare refuses a caller-written `CF-Connecting-IP`; seen from that one client only.
- Next: while one network is at 429 on agentic `/mcp`, a request from another network gets 401,
  not 429; or Render's logs show the header (who: owner).
- Blocker: needs a second network or the Render dashboard.
- Evidence: knowledge/current/digital-status.md (v0.3.1 deploy row).

## Render clean-up after v0.2.0 — WAITING-OWNER

- Owner decision: 2026-11-15, Bun + Next.js everywhere (v0.2.0); 2026-11-17, v0.3.0 and v0.3.1
  released.
- State: digital, styling and agentic serve v0.3.1 (`main` `7f7a242`, Next 16.4.6).
- Next: delete the `ipp-endless-aisle` service in the Render dashboard; add
  WEBMCP_ORIGIN_TRIAL_TOKEN to .env.example and Render if wanted (who: owner).
- Blocker: none.
- Evidence: knowledge/current/digital-status.md (v0.3.0 and v0.3.1 deploy rows).
