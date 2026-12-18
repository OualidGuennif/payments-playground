---
type: Policy
title: "Verification levels, statuses and what a report must contain"
description: "The cumulative evidence ladder from CODE VERIFIED to DEPLOYED VERIFIED, the PASS/FAIL/PARTIAL/NOT_OBSERVED/OWNER_ACTION_REQUIRED vocabulary, and the sections of a final report."
tags: [policy, verification, reporting]
status: stable
scope: verification-and-reporting
generated:
  by: claude-code/opus-5.5
  at: 2026-12-17T21:52:46Z
sources:
  - id: oualstreet
    resource: git-history:knowledge/operations/reporting-and-confidence-levels.md
    title: "Adapted from the owner's Oualstreet confidence levels (separate repository)"
  - id: check
    resource: ../../package.json
    title: The check script behind CODE VERIFIED
  - resource: ../../tools/e2e/run.ts
    title: "bun run e2e and e2e:paypal, the BROWSER VERIFIED suites"
---

# Verification and reporting

## Levels (cumulative)

| Level                 | Means                                                                     | Typical evidence                                    |
| --------------------- | ------------------------------------------------------------------------- | --------------------------------------------------- |
| **CODE VERIFIED**     | `bun run check` passes, including tests that pin the behaviour            | test names, script output                           |
| **TEST API VERIFIED** | A real Adyen TEST call answered as expected                               | the `api_calls` row: status, `resultCode`, PSP ref  |
| **BROWSER VERIFIED**  | The flow completed in a real browser against the dev or built server      | screenshot, DOM state, the order row it produced    |
| **WEBHOOK VERIFIED**  | A notification with a valid HMAC was processed and changed what it should | `webhooks.hmac_valid = 1`, the order state after    |
| **DEPLOYED VERIFIED** | The same behaviour observed on the Render deployment                      | `/api/health` versions, a flow on the public origin |

For the agentic store, CODE VERIFIED is the same `bun run check`, which runs Biome over it, its
types and `bun test`; its TEST API evidence is the app's `payments` record and Back Office
trace (result code and PSP reference), not an `api_calls` row.

`bun run e2e` and `bun run e2e:paypal` ([build and test](../operations/build-and-test.md)) give
BROWSER VERIFIED evidence, in headless Chromium against the built standalone servers (or a deployed
app with `E2E_BASE_URL`). `e2e` proves that Drop-in mounts with its payment methods in the three
apps, that digital's TEST card comes back `Authorised` from Adyen, that the agentic store's PayPal
Express button shows and a click creates the PayPal order through Adyen (its SDK action and token),
that its guest checkout mounts Drop-in and that its console signs in with `CONSOLE_PASSWORD`. In
the styling app it proves the mount, not the styling. `e2e:paypal` proves that the
sandbox buyer's login and approval come back `Authorised` and that the store says Adyen accepted the
payment. Neither is WEBHOOK VERIFIED on a local run: the order the AUTHORISATION webhook places is
checked only against a deployed store, and a local `e2e:paypal` prints that it did not check it.
`bun run e2e` is outside `bun run check` and passes at the exact commit before a push of `develop`
or a pull request; `e2e:paypal` as well before a release.

A level is never claimed from the one below it. A build is not a payment; an accepted capture
(`status: received`) is not a captured payment; a simulated notification signed with the local key
is not Adyen's delivery. Say which one you have.

Browser-specific problems need the browser in question: an ad blocker or a Firefox-only failure is
not reproduced in Chromium. Headless Firefox with a request intercept is an acceptable stand-in; the
owner's own browser is the final word.

## Statuses

`PASS`, `FAIL`, `PARTIAL`, `NOT_OBSERVED` (not exercised), `OWNER_ACTION_REQUIRED` (needs the owner:
a Customer Area setting, a browser extension, a credential). "Probably works" is not a status. Every
`PASS` names its evidence.

## A final report says

BEFORE, AFTER, TESTS RUN, RUNTIME EVIDENCE (with level), REMAINING GAPS, OWNER ACTIONS. Durable
facts from it go into `knowledge/current/`, with the date and the level reached.
