---
type: Decision
title: "ADR-034: The agentic store never calls GET /sessions/{id}; the webhook settles, the page shows Adyen Web's callback"
description: "The agentic store follows ADR-007: a session payment is settled on the server by its HMAC-valid AUTHORISATION webhook only, and the page shows the result Adyen Web gives onPaymentCompleted or onPaymentFailed."
tags: [decision, agentic, sessions, webhooks, checkout]
status: stable
generated:
  by: claude-code/opus-5.6
  at: 2027-01-01T01:51:00Z
sources:
  - id: adr-007
    resource: ./ADR-007-order-state-from-authoritative-events.md
    title: "ADR-007: an order's state comes only from authoritative events (Digital, amended 2026-10-15)"
  - id: adr-022
    resource: ./ADR-022-sessions-renewal-decided-by-the-server.md
    title: "ADR-022: the browser asks, the server answers from its webhooks"
  - id: webhooks
    resource: ../../apps/adyen-agentic-commerce/src/server/commerce/webhooks.ts
    title: "applyNotification: the one place a session payment becomes an order or a refusal"
  - id: form
    resource: ../../apps/adyen-agentic-commerce/src/components/DropinPanel.tsx
    title: "The payment form: what it shows from onPaymentCompleted and onPaymentFailed"
  - id: runbook
    resource: ../operations/webhooks-without-a-tunnel.md
    title: "Webhooks locally, without a tunnel"
---

# ADR-034: The agentic store never calls GET /sessions/{id}

**Context.** Digital stopped calling `GET /sessions/{id}` on 2026-10-15
([ADR-007](ADR-007-order-state-from-authoritative-events.md)): Adyen does not update the status it
returns. The agentic store, written later, still asked it after every form payment, card save and
hosted-page return, and placed the order from that answer. Owner, 2026-12-04: "je ne veux pas
qu'on utilise get/sessions ID ! Dans le back la source of truth c'est le webhook et dans le front
la source of truth c'est onPaymentCompleted, comme on fait dans digital playground".

**Decision.**

- The server never calls `GET /sessions/{id}`. `sessionResult` is gone from
  `server/payments/adyen.ts`, and with it `finishShopperSession`, `finishHostedReturn` and the
  route `POST /api/checkouts/:id/session-result`.
- Server: an order is placed, a refusal recorded, a form's hold freed and a waiting checkout
  reopened by the HMAC-valid `AUTHORISATION` webhook alone (`applyNotification`). An agent's saved
  card payment keeps its own answer from `POST /payments`, as before.
- Page: the form shows what Adyen Web says. `onPaymentCompleted` shows the payment as accepted and
  the page waits for the order, which it reads from the store every few seconds;
  `onPaymentFailed` shows the refusal and gives the same session a new form. The browser reports
  neither to the server: nothing the browser says moves a checkout, a hold or an order.
- A retry stays on its session. The checkout is held for the payment's reference (15 minutes,
  `PAYING_MS`), so the same form may pay again while another session may not. The refusal's
  webhook frees the hold; without one it runs out by itself.
- The hosted page's return (`GET /api/checkouts/:id/paid`) reads neither `sessionId` nor
  `sessionResult` and redirects to the checkout's page.
- A card save: the page reads `onPaymentCompleted`, then asks the store for the account again;
  the cards come from Adyen's stored payment methods, as before.

**Consequences.** An order appears a moment after the payment, when the webhook arrives, and a
store whose webhook is not delivered places no order at all. Locally no notification arrives
without a replay or a tunnel ([runbook](../operations/webhooks-without-a-tunnel.md)): the page
shows the payment as accepted and keeps waiting. Adyen sends no webhook for a payment that stays
pending, so such a payment no longer moves the checkout to `complete_in_progress`: its hold runs
out after 15 minutes, as it did when a shopper never came back to the page. A session a shopper
abandons after a refusal keeps its hold until the refusal's webhook, or those 15 minutes.

**Amended 2027-01-01.** One more thing frees a hold, and it is not the browser's word: an express
session's own hold ends when the store gave no browser the data that pays it, since nothing can
then be paid and no webhook will come. And the webhook of a session bound to PayPal places an
order only when it names PayPal ([storefront](../components/agentic-storefront.md) invariant 17).
