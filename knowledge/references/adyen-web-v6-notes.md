---
type: Reference
title: "Adyen Web v6: behaviour this repo relies on"
description: "Where callbacks must be configured, what beforeSubmit's resolve does, how the package is laid out on disk, why ad blockers hit it in dev, which errors are not failures, and recent version notes."
tags: [reference, adyen-web, drop-in]
status: stable
generated:
  by: claude-code/opus-5.6
  at: 2026-12-26T11:50:00Z
sources:
  - id: workbench
    resource: ../../apps/adyen-digital/src/components/workbench/FlowWorkbench.tsx
    title: The AdyenCheckout configuration and the callbacks shared by every flow
  - id: flows
    resource: ../../apps/adyen-digital/src/checkout
    title: The per-flow callbacks (Sessions beforeSubmit, Advanced onSubmit and partial payments)
  - id: methods
    resource: ../../packages/ui/paymentMethods.ts
    title: Per-method configuration and non-fatal errors
  - id: releases
    resource: https://github.com/Adyen/adyen-web/releases
    title: Adyen Web release notes
---

# Adyen Web v6 notes

## Configuration levels

- **`AdyenCheckout(...)`**: environment, client key, locale, country, amount,
  `paymentMethodsResponse` or `session`, and the flow callbacks (`onSubmit`, `onAdditionalDetails`,
  `onPaymentCompleted`, `onPaymentFailed`, `onError`, `onChange`, `beforeSubmit`). Unknown keys only
  produce a console warning.
- **Card level** (`paymentMethodsConfiguration.card`/`scheme` for Drop-in, the Card's own props
  otherwise): `onBinLookup`, `onBinValue`, `onBrand`, installments, holder name (digital puts it
  above the card number with `positionHolderNameOnTop`), store details. Set
  on `AdyenCheckout`, these never fire.
- A redirect-only method mounted as a single Component needs an explicit `type`, or
  `state.data.paymentMethod` comes back empty.

## Callback semantics

- `beforeSubmit(state, component, actions)`: whatever `actions.resolve(x)` receives becomes the
  payload. `resolve()` with nothing submits no `paymentMethod`.
- `beforeSubmit`'s `actions.reject()` calls no other callback, whatever the method: the page ends the
  payment itself. Until 6.48.1 Apple Pay, Google Pay, Amazon Pay and ANCV called `onPaymentFailed`
  after it. `onAuthorized`'s `actions.reject()` still does, for Apple Pay and Google Pay.
- `onSubmit`/`onAdditionalDetails` (Advanced): call the backend, then `actions.resolve(response)` or
  `actions.reject()`.
- `onPaymentCompleted`/`onPaymentFailed` are terminal. In Sessions they carry `sessionResult`.
- `onActionHandled({ componentType, actionDescription, originalAction })` fires once Adyen Web has
  put an action on screen (3DS challenge, redirect, QR code); the workbench only records it.
- `handleAction(action, props)` (6.50.0, read in `dist/es`): an own bound property of each
  component, which creates the action element with `createFromAction(action, { ...props })`,
  unmounts the component and mounts the action in the component's node. A 3DS2 fingerprint that
  ends in a challenge calls `handleAction` again on `props.elementRef`. To draw a challenge
  elsewhere, create it with the same props and `elementRef`, and mount it in another node
  (digital's API-only popup, `threeds-popup.ts`). Re-read this on every Adyen Web upgrade.
- Sessions redirect return (6.50.0): `AdyenCheckout({ session: { id } })` with no `sessionData`
  sets the session up from the copy Adyen Web kept in `localStorage` (the setup answer supplies the
  country `validateCoreConfiguration` requires), and `checkout.submitDetails({ details })` posts to
  the session, then calls `onPaymentCompleted` or `onPaymentFailed`; a session error reaches
  `onError` first, then `onPaymentFailed`.
- Partial payments: after a payment whose `order.remainingAmount` is above zero, Adyen Web applies
  the order to the checkout (`core.update({ order })`, or in Advanced `onPaymentMethodsRequest` then
  the update) and only then calls `onOrderUpdated({ order })`, never `onPaymentCompleted`. A
  component mounted from `onOrderUpdated` charges only what is left; a lone Giftcard component just
  empties. Without a session and without `onBalanceCheck`, Giftcard skips the balance check and
  submits the full amount. `onOrderCancel(data, { resolve, reject })` expects `resolve({ amount })`.
- Sessions, part-paid order after a reload (6.50.0): mounting on `session: { id, sessionData }` with
  the `sessionData` from `onOrderUpdated` resumes the order, and `/sessions/{id}/setup` answers it
  (`orderData`, `remainingAmount`), but `initializeCore` prices the checkout from the
  configuration's `order` before reading the answer's, so Pay shows the full amount until
  `checkout.update({ order: checkout.options.order })`. Drop-in's "Supprimer" in Sessions calls
  `session.cancelOrder` then `core.update({ order: undefined })` and no merchant callback; the latest
  blob stays readable as `checkout.session.data`. With `sessionData`, Adyen Web uses it and stores
  it in its own `localStorage`; with only an `id`, it falls back to that stored copy.
- `onError` also receives non-failures: `SCRIPT_ERROR` and `SDK_ERROR` (a wallet SDK that cannot
  load here) and `CANCEL` (the shopper closed a wallet sheet).

## Package layout and its consequences

- `dist/es/` is ~620 small modules; `core/Analytics/*.js` among them. Served unbundled, ad blockers
  block those and the import fails ([ADR-006](../decisions/ADR-006-adyen-web-one-bundle-in-dev.md);
  Next bundles them into chunks since 2026-11-15).
- Adyen Web vendors its runtime Preact and classnames under `dist/es/external/`; its npm `preact`
  dependency matters for resolution and types, not at runtime
  ([ADR-004](../decisions/ADR-004-one-adyen-web-and-one-preact.md), superseded: the apps use React).
- `analytics: { enabled: false }` still sends one call to `checkoutanalytics-test.adyen.com`;
  blocking it is harmless.
- `components` is a namespace of every payment method class; registering all of them
  (`packages/ui/registerPaymentMethods.ts`) avoids a per-method whitelist.

## Versions

- 6.41.0: healthcare data in `onBinLookup`, stricter callback types.
- 6.42.0: WebAuthn and SPC attributes on the 3DS2 iframe; `paymentListDisplayed` analytics event.
- 6.45.0: Sessions `onReview` callback; Google Pay CSP nonce; Drop-in methods keep their state.
  6.45.1 is flagged "do not use" upstream (payment action mounting); 6.45.2 fixes it.
- 6.46.0: configurable disclaimer above the Pay button; Japanese address fields; pins `preact`
  10.29.8; `adyen.css` adds three tokens and changes `color-label-highlight` to `#00112c`.
- 6.47.0: a failed gift card balance check is shown to the shopper; gift cards take per-brand
  placeholders; `CoreConfiguration.suppressConfigWarnings` silences the new warning about several
  AdyenCheckout instances on one page; `adyen.css` adds `animation-duration-slow` (`.25s`, the
  Drop-in expand transition); same `preact` 10.29.8.
- 6.48.0: `onOrderUpdated` also returns the latest `sessionData` in the Sessions flow; a stale 3DS2
  challenge listener no longer triggers a duplicate `onAdditionalDetails`; Apple Pay rejections are
  handled.
- 6.48.1: UPI regulatory update, IRIS bank list only on mobile, secured fields accept
  `checkoutshopper-beta` hosts; same `preact` 10.29.8.
- 6.49.0: a wallet's `beforeSubmit` rejection no longer calls `onPaymentFailed`;
  `UIElement.onComplete` is renamed `onActionComplete` (this repository uses neither); a declined
  donation is cancelled on the session before `onDonationSuccess({ didDonate: false })`.
- 6.50.0 (pinned): BECS (AU); Bento design tokens v2. Defaults go from navy to near-black, some are
  `rgba()`, `border-radius-m` is 6px and `-l` 8px. The pay button reads
  `color-background-inverse-primary`, `-hover` and `-active`, which also paint a toggle that is on;
  the two `color-background-always-dark` tokens and what is left of the `alert-*`,
  `button-tertiary-*` and `toggle-*` ones are fallbacks behind core tokens;
  `color-background-quaternary`, two `button-tertiary-*` and sixteen `toggle-*` tokens are no longer
  read.
