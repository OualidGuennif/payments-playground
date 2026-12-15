import { test } from "bun:test";
import { assertEquals, assertExists, assertThrows } from "../../tools/testing/assert.ts";
import { Repository } from "./storage.ts";

test("webhooks and lifecycle actions are deduplicated idempotently", () => {
  const repository = new Repository(":memory:");
  try {
    const webhook = {
      appId: "digital" as const,
      dedupeKey: "AUTHORISATION:PSP-1:true",
      correlationId: "order-1",
      eventType: "AUTHORISATION",
      pspReference: "PSP-1",
      hmacValid: true,
      payload: { apiKey: "never-persist-this" },
    };
    assertEquals(repository.recordWebhook(webhook).duplicate, false);
    assertEquals(repository.recordWebhook(webhook).duplicate, true);

    const action = {
      appId: "digital" as const,
      correlationId: "order-1",
      action: "capture",
      state: "requested",
      idempotencyKey: "capture-order-1",
      payload: { amount: { value: 1000, currency: "EUR" } },
    };
    assertEquals(repository.recordAction(action).duplicate, false);
    assertEquals(repository.recordAction(action).duplicate, true);

    const timeline = repository.timeline("order-1");
    assertEquals(timeline.length, 2);
    const stored = timeline.find((entry) => entry.kind === "webhook");
    assertExists(stored);
    assertEquals((stored.payload as Record<string, unknown>).apiKey, "[redacted]");
  } finally {
    repository.close();
  }
});

test("an unsigned copy posted first never takes the signed webhook's place", () => {
  const repository = new Repository(":memory:");
  try {
    const item = (hmacValid: boolean) => ({
      appId: "digital" as const,
      dedupeKey: "CAP-1:PSP-1:CAPTURE:true",
      correlationId: "order-1",
      eventType: "CAPTURE",
      pspReference: "CAP-1",
      hmacValid,
      payload: { pspReference: "CAP-1", originalReference: "PSP-1", eventCode: "CAPTURE" },
    });
    assertEquals(repository.recordWebhook(item(false)).duplicate, false);
    assertEquals(repository.recordWebhook(item(false)).duplicate, true);
    assertEquals(repository.recordWebhook(item(true)).duplicate, false);
    assertEquals(repository.recordWebhook(item(true)).duplicate, true);
    assertEquals(
      repository.modificationEvents("order-1").map((event) => event.eventCode),
      ["CAPTURE"],
    );
  } finally {
    repository.close();
  }
});

test("modification requests and their webhooks read back for reconciliation", () => {
  const repository = new Repository(":memory:");
  try {
    const order = repository.createOrder({
      appId: "digital",
      flow: "sessions-dropin",
      amount: { value: 10_000, currency: "EUR" },
    });
    const action = repository.recordAction({
      appId: "digital",
      orderId: order.id,
      correlationId: order.id,
      action: "capture",
      state: "requested",
      idempotencyKey: "key-1",
      payload: { amount: { value: 4_000, currency: "EUR" } },
    });
    repository.updateAction(action.id, { state: "received", pspReference: "CAP-1" });
    const [stored] = repository.listActions(order.id);
    assertEquals(stored.state, "received");
    assertEquals(stored.value, 4_000);
    assertEquals(stored.pspReference, "CAP-1");
    assertEquals(repository.findAction("key-1")?.id, action.id);

    for (const [hmacValid, eventType] of [
      [true, "CAPTURE"],
      [false, "REFUND"],
    ] as const) {
      repository.recordWebhook({
        appId: "digital",
        dedupeKey: `${eventType}:CAP-1`,
        correlationId: order.id,
        eventType,
        pspReference: "CAP-1",
        hmacValid,
        payload: { success: "true", pspReference: "CAP-1", amount: { value: 4_000 } },
      });
    }
    // Only the HMAC-valid event counts.
    const events = repository.modificationEvents(order.id);
    assertEquals(events.length, 1);
    assertEquals(events[0].eventCode, "CAPTURE");
    assertEquals(events[0].value, 4_000);
  } finally {
    repository.close();
  }
});

test("the timeline gives each API call its method and endpoint", () => {
  const repository = new Repository(":memory:");
  try {
    repository.recordApiCall({
      appId: "digital",
      correlationId: "order-2",
      name: "Checkout API /payments",
      method: "POST",
      endpoint: "https://checkout-test.adyen.com/v72/payments",
      status: 200,
      durationMs: 412,
      request: { amount: { value: 1000, currency: "EUR" } },
      response: { resultCode: "Authorised" },
    });
    const [entry] = repository.timeline("order-2");
    assertEquals(entry.method, "POST");
    assertEquals(entry.endpoint, "https://checkout-test.adyen.com/v72/payments");
  } finally {
    repository.close();
  }
});

test("orders beyond the retained cap are purged per app on creation", () => {
  const repository = new Repository(":memory:");
  try {
    for (let index = 0; index < 75; index++) {
      repository.createOrder({
        appId: "digital",
        flow: "sessions-dropin",
        amount: { value: 1000, currency: "EUR" },
      });
    }
    assertEquals(repository.listOrders("digital", 200).length, 70);
  } finally {
    repository.close();
  }
});

test("one PSP reference records one payment part, however often it is reported", () => {
  const repository = new Repository(":memory:");
  try {
    const order = repository.createOrder({
      appId: "digital",
      flow: "advanced-dropin",
      amount: { value: 1000, currency: "EUR" },
    });
    const part = {
      orderId: order.id,
      pspReference: "PSP-1",
      amount: { value: 1000, currency: "EUR" },
      state: "authorised",
    };
    const first = repository.recordPaymentPart(part);
    assertEquals(repository.recordPaymentPart(part), first);
    const count = repository.database
      .prepare<{ count: number }, [string]>(
        "SELECT COUNT(*) AS count FROM payment_parts WHERE order_id = ?",
      )
      .get(order.id);
    assertEquals(count?.count, 1);
  } finally {
    repository.close();
  }
});

test("an order is found from an attempt's PSP reference", () => {
  const repository = new Repository(":memory:");
  try {
    const order = repository.createOrder({
      appId: "digital",
      flow: "sessions-dropin",
      amount: { value: 1000, currency: "EUR" },
    });
    repository.createSession({ orderId: order.id, kind: "sessions-dropin", adyenSessionId: "CS1" });
    repository.createAttempt({
      orderId: order.id,
      amount: { value: 1000, currency: "EUR" },
      state: "authorised",
      pspReference: "PSP-1",
    });

    assertEquals(repository.findOrderByPspReference("PSP-1")?.id, order.id);
    assertEquals(repository.findOrderByPspReference("PSP-unknown"), undefined);
  } finally {
    repository.close();
  }
});

test("session refusals count only HMAC-valid refused AUTHORISATION webhooks of that session, once per PSP reference", () => {
  const repository = new Repository(":memory:");
  try {
    const webhook = (
      key: string,
      payload: Record<string, unknown>,
      overrides: { eventType?: string; hmacValid?: boolean; correlationId?: string } = {},
    ) =>
      repository.recordWebhook({
        appId: "digital",
        dedupeKey: key,
        correlationId: overrides.correlationId ?? "order-1",
        eventType: overrides.eventType ?? "AUTHORISATION",
        pspReference: String(payload.pspReference),
        hmacValid: overrides.hmacValid ?? true,
        payload,
      });
    const refused = (psp: string, sessionId?: string) => ({
      pspReference: psp,
      success: "false",
      additionalData: sessionId ? { checkoutSessionId: sessionId } : {},
    });
    webhook("a", refused("PSP-1", "CS1"));
    // The same refusal delivered under another key still counts once.
    webhook("a-again", refused("PSP-1", "CS1"));
    webhook("b", { ...refused("PSP-2", "CS1"), success: false });
    webhook("c", refused("PSP-3", "CS1"), { hmacValid: false });
    webhook("d", { ...refused("PSP-4", "CS1"), success: "true" });
    webhook("e", refused("PSP-5", "CS1"), { eventType: "CANCELLATION" });
    webhook("f", refused("PSP-6", "CS2"));
    webhook("g", refused("PSP-7"));
    // Signed for another order (its own profile's key), naming this order's session: not counted.
    webhook("h", refused("PSP-8", "CS1"), { correlationId: "order-2" });

    assertEquals(repository.sessionRefusals("order-1", "CS1"), 2);
    assertEquals(repository.sessionRefusals("order-1", "CS2"), 1);
    assertEquals(repository.sessionRefusals("order-1", "CS-unknown"), 0);
    assertEquals(repository.sessionRefusals("order-2", "CS1"), 1);
  } finally {
    repository.close();
  }
});

test("a session is claimed for renewal once, and the newest session is the one in use", () => {
  const repository = new Repository(":memory:");
  try {
    const order = repository.createOrder({
      appId: "digital",
      flow: "sessions-dropin",
      amount: { value: 1000, currency: "EUR" },
      metadata: { profileId: "default" },
    });
    assertEquals(repository.latestSession(order.id), undefined);
    const first = repository.createSession({
      orderId: order.id,
      kind: "sessions-dropin",
      adyenSessionId: "CS1",
    });
    assertEquals(repository.latestSession(order.id)?.adyenSessionId, "CS1");
    assertEquals(repository.latestSession(order.id)?.state, "created");

    assertEquals(repository.claimSession(first, "created", "renewing"), true);
    assertEquals(repository.claimSession(first, "created", "renewing"), false);
    assertEquals(repository.latestSession(order.id)?.state, "renewing");

    repository.createSession({ orderId: order.id, kind: "sessions-dropin", adyenSessionId: "CS2" });
    assertEquals(repository.claimSession(first, "renewing", "replaced"), true);
    assertEquals(repository.latestSession(order.id)?.adyenSessionId, "CS2");
    assertEquals(repository.orderMetadata(order.id).profileId, "default");
    assertEquals(repository.orderMetadata("order-unknown"), {});
  } finally {
    repository.close();
  }
});

test("an alias's waiting webhook is kept once, applied once, kept on a failed apply and goes with its order", () => {
  const repository = new Repository(":memory:");
  try {
    const order = repository.createOrder({
      appId: "digital",
      flow: "sessions-dropin",
      amount: { value: 1000, currency: "EUR" },
    });
    const waiting = {
      appId: "digital" as const,
      profileId: "profile-1",
      orderId: order.id,
      dedupeKey: "PSP-1::AUTHORISATION:true",
      item: { pspReference: "PSP-1", additionalData: { hmacSignature: "sig" } },
    };
    assertEquals(repository.awaitProfileKey(waiting), true);
    assertEquals(repository.awaitProfileKey(waiting), true);
    const [first, ...rest] = repository.awaitingWebhooks("profile-1");
    assertEquals(rest.length, 0);
    assertEquals(first.item, waiting.item);
    assertThrows(() =>
      repository.settleAwaitingWebhook(first.id, () => {
        throw new Error("apply failed");
      }),
    );
    assertEquals(repository.awaitingWebhooks("profile-1").length, 1);
    let applied = 0;
    assertEquals(
      repository.settleAwaitingWebhook(first.id, () => applied++),
      true,
    );
    assertEquals(
      repository.settleAwaitingWebhook(first.id, () => applied++),
      false,
    );
    assertEquals(applied, 1);

    repository.awaitProfileKey({ ...waiting, dedupeKey: "PSP-2::AUTHORISATION:true" });
    repository.database.prepare("DELETE FROM orders WHERE id = ?").run(order.id);
    assertEquals(repository.awaitingWebhooks("profile-1").length, 0);
  } finally {
    repository.close();
  }
});
