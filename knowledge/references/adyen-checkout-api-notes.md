---
type: Reference
title: "Checkout API v72: what each endpoint accepts, and other facts this repo relies on"
description: "Per-endpoint field acceptance learned from rejections, why GET /sessions is not polled, modification references in webhooks, what makes a session payable, the Node library's query-string quirk, and the fields that tie a checkout together."
tags: [reference, adyen, checkout-api]
status: stable
generated:
  by: claude-code/opus-5.6
  at: 2027-01-01T01:50:00Z
sources:
  - id: api
    resource: ../../apps/adyen-digital/src/server/requests.ts
    title: Request bodies and the comments recording each rejection (moved out of server/api.ts on 2026-11-25)
  - id: routes
    resource: ../../apps/adyen-digital/src/server/routes
    title: The flow routes that send them, one file per flow
  - id: typings
    resource: https://www.npmjs.com/package/@adyen/api-library/v/32.3.0
    title: "@adyen/api-library 32: lib/src/typings/checkout/*.d.ts are the field lists"
  - id: docs
    resource: https://docs.adyen.com/api-explorer/Checkout/72/overview
    title: Checkout API v72 reference
---

# Checkout API v72 notes

Adyen's documentation and the Customer Area are authoritative. These are the facts this repository
depends on; most were learned from a rejected request.

## Unknown fields are rejected, and the endpoints disagree

`/sessions`, `/payments` and `/paymentLinks` answer "contains the following unknown fields" to
anything outside their schema. The field lists in `@adyen/api-library`'s typings (`PaymentRequest`,
`CreateCheckoutSessionRequest`, `PaymentLinkRequest`) are the quickest check.

| Field                                                                                               | `/sessions` | `/payments`  | `/paymentLinks` | Notes                                                         |
| --------------------------------------------------------------------------------------------------- | ----------- | ------------ | --------------- | ------------------------------------------------------------- |
| `channel: "Web"`                                                                                    | required    | required     | rejected        | `/payments` fails without it, MIT included                    |
| `merchantRiskIndicator`                                                                             | rejected    | accepted     | rejected        |                                                               |
| `deliveryAddress.firstName/lastName`                                                                | accepted    | accepted     | rejected        | Omitted across `adyen-digital` endpoints; still sent on `styling`'s `/sessions` |
| `allowedPaymentMethods`                                                                             | accepted    | not sent     | not sent        | Sent on `adyen-digital` `/sessions` only when the caller narrows the checkout, after `allowedMethodsFrom` checked the list. Seen on TEST (2026-11-28): the seven card types answered 200 and Drop-in offered the card form alone |
| `metadata`                                                                                          | accepted    | accepted     | accepted        | Sent on `adyen-digital` `/sessions`, Advanced `/payments` and `/api-only` (2 keys; max 20 pairs, 20-char keys, 80-char values) |
| `shopperConversionId`                                                                               | rejected    | accepted     | rejected        | Also on `/paymentMethods`; repeat the same id on `/payments`  |
| `shopperIP`                                                                                         | in typings  | accepted     | not in typings  | Sent on `/payments` only, from the connection, never the body |
| `storePaymentMethodMode`                                                                            | accepted    | n/a          | n/a             | Advanced uses `enableStoreDetails` + `storePaymentMethod`     |
| `shopperReference`                                                                                  | sent        | sent         | not sent        | The visitor's own (ADR-026); also on `/paymentMethods`, which lists that reference's stored cards. A link names none, and `/paymentLinks` answered 200 without it. A token charged under another reference: 422 "PaymentDetail not found". Seen on TEST, 2026-11-28 |
| `lineItems`                                                                                         | accepted    | accepted     | accepted        | Without them BNPL methods (Klarna...) are excluded. With them, a session's update takes no other amount (below) |
| `riskData`, `installments`, `socialSecurityNumber`, `shopperName`, `telephoneNumber`, `dateOfBirth` |             | accepted     |                 | From Adyen Web `state.data`; forward them                     |
| `clientStateDataIndicator`                                                                          |             | **rejected** |                 | Not in `PaymentRequest` 32; never forward it                  |
| `checkoutAttemptId` as a sibling field                                                              |             | duplicate    |                 | Already inside `sdkData`; stripped from `paymentMethod`       |

## Sessions results

Adyen Web's `onPaymentCompleted` and `onPaymentFailed` receive a `sessionResult` in the Sessions
flow. `GET /sessions/{id}?sessionResult=<it>` exists, but Adyen's reference for it (as quoted by the
owner on 2026-10-15) says the status in its response is not updated and the request must not be made
again to follow the payment: use webhooks or the Customer Area's Transactions list. This playground
does not call it (owner, 2026-10-15); the AUTHORISATION webhook writes a Sessions attempt.

## The Node library drops query strings

`HttpURLConnectionClient.createRequest` builds the path from `url.pathname` only. A query string in
the endpoint disappears silently; pass `requestOptions.params` instead (`adyen.ts` supports it; no
call uses it today).

## Modifications and their webhooks

`POST /payments/{pspReference}/captures|cancels|refunds` answer `status: received` with a new PSP
reference. The outcome arrives as a CAPTURE, CANCELLATION or REFUND notification whose
`pspReference` is the modification's, `originalReference` the payment's, and `merchantReference` the
`reference` sent with the modification (here `capture-<order reference>`). Correlate on
`originalReference`.

## A session outlives a refusal

A refused payment leaves the session usable until its `expiresAt` (1 hour by default, at most 24
hours) or until a payment succeeds. Seen on TEST on 2026-10-16: one session, gift card 50.00 into an
order, a card refused (holder name `DECLINED`), then a retry in the same AdyenCheckout instance paid
the remaining 59.99, `onPaymentCompleted`. Starting a new session instead leaves the first order,
and what the gift card paid into it, to expire. Adyen's test holder names: `DECLINED` (Refused),
`CVC_DECLINED`, `NOT_ENOUGH_BALANCE`, `CARD_EXPIRED`.

A session takes 5 refused payments. Seen on TEST on 2026-10-16: five `DECLINED` attempts in one
session answered `200 Refused`; the sixth, with a valid card, answered HTTP 422, `errorCode`
`14_0422`, "The provided session identifier or data is invalid.". Adyen Web hands that to `onError`
and `onPaymentFailed` as `{ name: "NETWORK_ERROR", cause: { status: 422, errorCode:
"14_0422" } }`,
with no `resultCode`. After the fifth refusal, or on `14_0422`/`14_0423` (expired), only a new
session can pay. The AUTHORISATION webhook of a Sessions payment names its session in
`additionalData.checkoutSessionId` (seen on TEST on 2026-10-09 on a `success=true` item; a refused
one not yet observed), which is what a server can count refusals by
([ADR-022](../decisions/ADR-022-sessions-renewal-decided-by-the-server.md)). Only refusals count: in one session a gift card paid 50.00 (`Authorised`,
`remainingAmount` 5999) and the card was then refused five times, each answering `200 Refused`
(2026-10-16); a counted success would have made the fifth refusal a 422.

## A session made payable by an update

`/sessions` with `payable: false`, then one `PATCH /sessions/{id}` with the final amount and `payable:
true`: how the agentic store's express wallets pay. Seen on TEST on 2027-01-01; no Adyen document
found promises it:

- `payable: false` refuses every payment. `allowedPaymentMethods` decides what is shown, not what
  can pay.
- After the update only the session data it returned can pay. Older data, and what `/setup` or
  `/orders` answer afterwards or at the same instant, get 422 `14_0422`. If that answer is lost,
  nothing can pay the session any more.
- A session takes one update. Of two sent at once one is 200 and the other 422 `999_422_002`,
  whichever came first: a 422 alone does not say that the session is not payable.
- With `lineItems`, an update at an amount they do not add up to is 422 `999_422_001`. Without them, a
  lower and a higher amount pass, and so do PayPal's order updates (`/paypal/updateOrder`) after them.
- A PayPal payment's `AUTHORISATION` webhook says `paymentMethod: "paypal"`. The HMAC signature does
  not cover that field.

## Gift cards and orders (partial payments)

Seen on TEST on 2026-10-16 with the Givex card `6036 2800 0000 0000 000`, PIN `122222` (balance
50.00 EUR) on a 109.99 EUR order:

- A gift card sent to `/payments` for more than its balance is `Refused`, "Not enough balance"
  (refusal code 12). Nothing splits it automatically.
- `/paymentMethods/balance` answers `NotEnoughBalance` with `balance` (5000) for this card.
- `/orders` (`amount`, `reference`, `merchantAccount`) answers `Success` with `orderData`,
  `pspReference` and `remainingAmount`. Each `/payments` into it carries `order` (`orderData`,
  `pspReference`) and its own `amount`: 5000 for the gift card, then 5999 for the card. Each answer
  carries `order.remainingAmount` (5999, then 0).
- `/paymentMethods` accepts the same `order`; `/orders/cancel` (`merchantAccount`, `order`) answers
  `Received`, the outcome comes as ORDER_CLOSED `success=false`.
- In the Sessions flow Adyen Web calls `sessions/{id}/paymentMethodBalance`, `sessions/{id}/orders`
  and `sessions/{id}/payments` itself; the merchant's server is not involved.

## Redirects and 3DS

`returnUrl` must be an origin the shopper's browser can reach. The `origin` field on `/payments` is
the page's origin, used by the native 3DS2 flow. Both follow the request's own origin here
([ADR-008](../decisions/ADR-008-redirects-follow-the-browser-origin.md)).

`authenticationData.threeDSRequestData.nativeThreeDS` (`preferred` or `disabled`, accepted by
`/sessions` and `/payments`) picks the 3DS2 experience. With the challenge card
`4917 6100 0000
0000`: `preferred` answers `IdentifyShopper` with a `threeDS2` action rendered
inside the checkout; `disabled` answers `RedirectShopper` with a `redirect` action to Adyen's
full-page simulator, and the return to `/result` settles through `/payments/details`. Seen for both
flows on 2026-10-15. Since 2026-11-28 a Sessions return is submitted by Adyen Web instead: the
return URL carries `sessionId` and `redirectResult`, and `AdyenCheckout({ session: { id } })`
then `submitDetails({ details: { redirectResult } })` call `/sessions/{id}/paymentDetails`
(Adyen's Sessions guide; [ADR-023](../decisions/ADR-023-sessions-redirect-completed-by-adyen-web.md)).

## Idempotency

Every mutating call sends an `Idempotency-Key`. Lifecycle actions take it from the client's
`Idempotency-Key` header so a double click cannot capture twice.
