import { test } from "bun:test";
import { assertEquals, assertExists } from "../../tools/testing/assert.ts";
import {
  claimTimeline,
  correlationIdFor,
  createPlatformApi,
  type PlatformContext,
  REQUEST_BODY_MAX_BYTES,
  serveSecurely,
  visitorTimeline,
} from "./base-api.ts";
import { signedValue } from "./security.ts";
import { MAX_LOG_ROWS, MAX_LOG_ROWS_PER_ORDER, Repository } from "./storage.ts";
import type { JsonValue, TimelineEntry } from "./types.ts";

const SIGNING_SECRET = "made-up-signing-secret-for-these-tests";

// Only what the timeline reads: no environment file, no profile store, no Adyen client.
function timelineContext(): PlatformContext {
  return {
    appId: "digital",
    config: { signingSecret: SIGNING_SECRET } as PlatformContext["config"],
    repository: new Repository(":memory:"),
    profiles: undefined as never,
    analytics: undefined as never,
    consoleSessions: undefined as never,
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

// F11, F15: a callback adds to a timeline every visitor's Back Office draws, so only the session
// that made the correlation id adds to it, with a bounded name and payload.
test("only the visitor who made a correlation id records its callbacks, bounded", async () => {
  const context = timelineContext();
  try {
    const app = createPlatformApi(context);
    const maker = await from("maker-session");
    const minted = await correlationIdFor(context, maker, undefined);
    const post = async (sessionId: string, body: Record<string, unknown>) => {
      const request = await from(sessionId, "/api/callbacks");
      const headers = new Headers(request.headers);
      headers.set("content-type", "application/json");
      const response = await app.handle(
        new Request(request.url, { method: "POST", headers, body: JSON.stringify(body) }),
      );
      return response.status;
    };
    const callbacks = () =>
      context.repository.timeline(minted).filter((e) => e.kind === "frontend_callback");
    const ok = { correlationId: minted, name: "onChange", payload: { isValid: true } };
    assertEquals(await post("other-session", ok), 404);
    assertEquals(callbacks().length, 0);
    // No owner row, or no session at all, is no maker: both fail closed.
    assertEquals(await post("maker-session", { ...ok, correlationId: "never-minted" }), 404);
    const anonymous = await app.handle(
      new Request(`http://127.0.0.1/api/callbacks`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...ok, correlationId: "never-minted" }),
      }),
    );
    assertEquals(anonymous.status, 404);
    assertEquals(context.repository.timeline("never-minted").length, 0);
    assertEquals(callbacks().length, 0);
    assertEquals(await post("maker-session", { ...ok, name: "n".repeat(65) }), 400);
    assertEquals(await post("maker-session", { ...ok, correlationId: "c".repeat(101) }), 400);
    const big = Object.fromEntries([0, 1, 2].map((i) => [`k${i}`, "x".repeat(30_000)]));
    assertEquals(await post("maker-session", { ...ok, payload: big }), 413);
    // 6,000 three-byte characters: under 16 Ki as a string's length, over it in bytes.
    assertEquals(await post("maker-session", { ...ok, payload: { note: "€".repeat(6_000) } }), 413);
    assertEquals(callbacks().length, 0);
    assertEquals(await post("maker-session", { ...ok, occurredAt: "not a date" }), 201);
    const [recorded] = callbacks();
    assertEquals(Number.isFinite(Date.parse(recorded?.occurredAt ?? "")), true);
  } finally {
    context.repository.close();
  }
});

test("a request body over the cap is refused before any route reads it", async () => {
  let seen = "";
  const serve = serveSecurely(
    {
      async handle(request: Request) {
        seen = await request.text();
        return new Response("ok");
      },
    },
    { config: { signingSecret: SIGNING_SECRET, publicOrigin: "http://127.0.0.1" } },
  );
  const post = (body: string, headers: Record<string, string> = {}) =>
    serve(new Request("http://127.0.0.1/webhook", { method: "POST", body, headers }));
  assertEquals((await post("x".repeat(REQUEST_BODY_MAX_BYTES + 1))).status, 413);
  assertEquals(seen, "");
  // A compressed body could expand past the cap after the count, so it is refused unread.
  for (const encoding of ["gzip", "GZIP", "x-gzip", "identity, gzip", "br"])
    assertEquals((await post("x", { "content-encoding": encoding })).status, 415);
  assertEquals(seen, "");
  // A streamed body carries no length to trust: the bytes are counted as they come.
  const chunk = new Uint8Array(64 * 1024).fill(120);
  let sent = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      sent += chunk.byteLength;
      controller.enqueue(chunk);
      if (sent > REQUEST_BODY_MAX_BYTES * 2) controller.close();
    },
  });
  const streamed = await serve(
    new Request("http://127.0.0.1/webhook", {
      method: "POST",
      body: stream,
      duplex: "half",
    } as RequestInit),
  );
  assertEquals(streamed.status, 413);
  assertEquals(seen, "");
  assertEquals((await post("{}", { "content-encoding": "identity" })).status, 200);
  assertEquals(seen, "{}");
  seen = "";
  const small = await post('{"notificationItems":[]}');
  assertEquals(small.status, 200);
  assertEquals(seen, '{"notificationItems":[]}');
  seen = "unread";
  const health = await serve(new Request("http://127.0.0.1/healthz"));
  assertEquals(health.status, 200);
  assertEquals(seen, "");
});

// F11, F15: a flood of correlation ids never takes a retained order from the visitor who made it.
test("a retained order keeps its timeline owner however many ids are claimed after it", () => {
  const repository = new Repository(":memory:");
  try {
    const order = repository.createOrder({
      appId: "digital",
      flow: "sessions",
      amount: { value: 1000, currency: "EUR" },
    });
    repository.claimTimeline(order.id, "maker");
    repository.claimTimeline("early", "someone");
    for (let i = 0; i < MAX_LOG_ROWS + 20; i++) repository.claimTimeline(`flood-${i}`, "flooder");
    assertEquals(repository.timelineOwner(order.id), "maker");
    assertEquals(repository.timelineOwner("early"), undefined);
    assertEquals(repository.timelineOwner(`flood-${MAX_LOG_ROWS + 19}`), "flooder");
  } finally {
    repository.close();
  }
});

// F11, F15: a flood under other ids never erases a retained order's events; one order keeps its newest.
test("a retained order's log rows outlive a flood, up to its own cap", () => {
  const repository = new Repository(":memory:");
  try {
    const order = repository.createOrder({
      appId: "digital",
      flow: "sessions",
      amount: { value: 1000, currency: "EUR" },
    });
    const event = (correlationId: string, name: string) =>
      repository.recordCallback({ appId: "digital", correlationId, name, payload: {} });
    event(order.id, "first");
    for (let i = 0; i < MAX_LOG_ROWS + 20; i++) event(`flood-${i}`, "flood");
    const count = (sql: string, ...args: string[]) =>
      (repository.database.prepare(sql).get(...args) as { n: number }).n;
    const rows = "SELECT count(*) AS n FROM frontend_callbacks WHERE correlation_id = ?";
    assertEquals(count(rows, order.id), 1);
    assertEquals(
      count("SELECT count(*) AS n FROM frontend_callbacks WHERE correlation_id != ?", order.id),
      MAX_LOG_ROWS,
    );
    for (let i = 0; i < MAX_LOG_ROWS_PER_ORDER + 5; i++) event(order.id, `own-${i}`);
    assertEquals(count(rows, order.id), MAX_LOG_ROWS_PER_ORDER);
    assertEquals(count("SELECT count(*) AS n FROM frontend_callbacks WHERE name = 'first'"), 0);
  } finally {
    repository.close();
  }
});

// F13, F15: rows any visitor's requests add are kept newest first; signed webhooks stay.
test("log rows are trimmed to the newest, and a signed webhook is never trimmed", () => {
  const repository = new Repository(":memory:");
  try {
    const webhook = (n: number, hmacValid: boolean) =>
      repository.recordWebhook({
        appId: "digital",
        dedupeKey: `k${n}:${hmacValid}`,
        correlationId: "order",
        eventType: "AUTHORISATION",
        hmacValid,
        payload: {},
      });
    webhook(0, true);
    for (let i = 0; i < MAX_LOG_ROWS + 20; i++) {
      repository.audit({ appId: "digital", correlationId: "c", action: "a", outcome: "o" });
      webhook(i + 1, false);
    }
    const count = (sql: string) => (repository.database.prepare(sql).get() as { n: number }).n;
    assertEquals(count("SELECT count(*) AS n FROM audit_log"), MAX_LOG_ROWS);
    assertEquals(count("SELECT count(*) AS n FROM webhooks WHERE hmac_valid = 1"), 1);
    assertEquals(count("SELECT count(*) AS n FROM webhooks WHERE hmac_valid = 0"), MAX_LOG_ROWS);
    const kept = (key: string) =>
      count(`SELECT count(*) AS n FROM webhooks WHERE dedupe_key = '${key}'`);
    assertEquals(kept(`k${MAX_LOG_ROWS + 20}:false:unverified`), 1);
    assertEquals(kept("k1:false:unverified"), 0);
    assertEquals(kept("k0:true"), 1);
  } finally {
    repository.close();
  }
});
