import { test } from "bun:test";
import { assertEquals, assertExists } from "../../testing/assert.ts";
import {
  claimTimeline,
  correlationIdFor,
  createPlatformApi,
  type PlatformContext,
  visitorTimeline,
} from "./base-api.ts";
import { signedValue } from "./security.ts";
import { Repository } from "./storage.ts";
import type { JsonValue, TimelineEntry } from "./types.ts";

const SIGNING_SECRET = "made-up-signing-secret-for-these-tests";

// Only what the timeline reads: no environment file, no profile store, no Adyen client.
function timelineContext(): PlatformContext {
  return {
    appId: "digital",
    config: { signingSecret: SIGNING_SECRET } as PlatformContext["config"],
    repository: new Repository(":memory:"),
    profiles: undefined as never,
  };
}

/** A request from the browser holding this visitor session's cookie. */
async function from(sessionId: string | null, path = "/api/timeline/unused"): Promise<Request> {
  const headers = new Headers();
  if (sessionId) {
    const signed = await signedValue(SIGNING_SECRET, `${sessionId}:${Date.now()}`);
    headers.set("cookie", `adyen_session=${encodeURIComponent(signed)}`);
  }
  return new Request(`http://127.0.0.1${path}`, { headers });
}

function recordCall(context: PlatformContext, correlationId: string) {
  context.repository.recordApiCall({
    appId: "digital",
    correlationId,
    name: "Checkout API /payments",
    method: "POST",
    endpoint: "https://checkout-test.adyen.com/v72/payments",
    status: 200,
    durationMs: 1,
    request: {
      amount: { value: 1000, currency: "EUR" },
      shopperEmail: "someone@example.com",
      shopperIP: "198.51.100.23",
      paymentMethod: { type: "sepadirectdebit", "sepa.ibanNumber": "NL00TEST0000000000" },
    },
    response: { resultCode: "Authorised", sessionData: "Ab02made-up" },
  });
}

function requestOf(entries: TimelineEntry[]): Record<string, JsonValue> {
  const call = entries.find((entry) => entry.kind === "api_call");
  assertExists(call);
  return (call.payload as Record<string, Record<string, JsonValue>>).request;
}

test("only the visitor who made an order reads its recorded calls in full", async () => {
  const context = timelineContext();
  try {
    const order = context.repository.createOrder({
      appId: "digital",
      flow: "advanced-dropin",
      amount: { value: 1000, currency: "EUR" },
    });
    await claimTimeline(context, await from("maker-session"), order.id);
    recordCall(context, order.id);
    context.repository.recordCallback({
      appId: "digital",
      correlationId: order.id,
      name: "onChange",
      payload: { data: { paymentMethod: { "sepa.ownerName": "Ada Example" } }, isValid: true },
    });
    context.repository.recordWebhook({
      appId: "digital",
      dedupeKey: "AUTHORISATION:MADEUPPSP0000001::true",
      correlationId: order.id,
      eventType: "AUTHORISATION",
      pspReference: "MADEUPPSP0000001",
      hmacValid: true,
      payload: { success: "true", additionalData: { ownerName: "Ada Example" } },
    });

    const app = createPlatformApi(context);
    const read = async (sessionId: string | null) => {
      const response = await app.handle(await from(sessionId, `/api/timeline/${order.id}`));
      assertEquals(response.status, 200);
      return ((await response.json()) as { entries: TimelineEntry[] }).entries;
    };

    const own = await read("maker-session");
    assertEquals(requestOf(own).shopperEmail, "someone@example.com");
    assertEquals(requestOf(own).shopperIP, "198.51.100.23");
    assertEquals(JSON.stringify(own).includes("Ada Example"), true);

    for (const reader of ["other-session", null]) {
      const shared = await read(reader);
      assertEquals(shared.length, own.length);
      const request = requestOf(shared);
      assertEquals(request.shopperEmail, "[redacted]");
      assertEquals(request.shopperIP, "[redacted]");
      assertEquals(request.amount, { value: 1000, currency: "EUR" });
      assertEquals(request.paymentMethod, {
        type: "sepadirectdebit",
        "sepa.ibanNumber": "[redacted]",
      });
      for (const secret of ["someone@example.com", "198.51.100.23", "NL00TEST", "Ab02", "Ada"]) {
        assertEquals(JSON.stringify(shared).includes(secret), false, secret);
      }
    }
  } finally {
    context.repository.close();
  }
});

test("an id the server mints is its visitor's; an id a body names is nobody's", async () => {
  const context = timelineContext();
  const emailSeenBy = async (reader: Request, correlationId: string) =>
    requestOf(await visitorTimeline(context, reader, correlationId)).shopperEmail;
  try {
    const maker = await from("maker-session");
    const other = await from("other-session");
    const minted = await correlationIdFor(context, maker, undefined);
    assertEquals(/^[0-9a-f-]{36}$/.test(minted), true);
    recordCall(context, minted);
    assertEquals(await emailSeenBy(maker, minted), "someone@example.com");
    assertEquals(await emailSeenBy(other, minted), "[redacted]");

    // A null id is minted too, as `body.correlationId ?? crypto.randomUUID()` did.
    const fromNull = await correlationIdFor(context, other, null);
    assertEquals(context.repository.timelineOwner(fromNull) !== undefined, true);

    // Naming an id, its own or another's, claims nothing, and a later claim never replaces the
    // first.
    assertEquals(await correlationIdFor(context, other, minted), minted);
    await claimTimeline(context, other, minted);
    assertEquals(await emailSeenBy(maker, minted), "someone@example.com");
    assertEquals(await emailSeenBy(other, minted), "[redacted]");

    const named = await correlationIdFor(context, other, "chosen-by-the-body");
    assertEquals(named, "chosen-by-the-body");
    assertEquals(context.repository.timelineOwner(named), undefined);
    recordCall(context, named);
    assertEquals(await emailSeenBy(other, named), "[redacted]");
  } finally {
    context.repository.close();
  }
});
