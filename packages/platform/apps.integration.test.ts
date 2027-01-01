import { afterAll, beforeAll, spyOn, test } from "bun:test";
import adyenApiLibrary from "@adyen/api-library";
import { assertEquals } from "../../tools/testing/assert.ts";
import { handle as digitalHandle } from "../../apps/adyen-digital/src/server/api.ts";
import { context as digitalContext } from "../../apps/adyen-digital/src/server/context.ts";
import { orderOfAnswer } from "../../apps/adyen-digital/src/server/orders.ts";
import {
  applyWebhookItem,
  correlateWebhook,
} from "../../apps/adyen-digital/src/server/webhook-items.ts";
import { AdyenTestClient } from "./adyen.ts";
import { claimTimeline } from "./base-api.ts";
import { calculateStandardHmac, type StandardWebhookItem } from "./hmac.ts";
import { SESSION_MAX_AGE_SECONDS, signedValue } from "./security.ts";
import { shopperReferenceFor } from "./shopper.ts";
import { handle as stylingHandle } from "../../apps/adyen-v6-styling/src/server/api.ts";

// A local Basic Auth pair would answer 401 before the checks these tests pin.
const BASIC_AUTH = ["PLAYGROUND_BASIC_AUTH_USER", "PLAYGROUND_BASIC_AUTH_PASSWORD"] as const;
const saved = new Map<string, string | undefined>();
beforeAll(() => {
  for (const name of BASIC_AUTH) {
    saved.set(name, process.env[name]);
    delete process.env[name];
  }
  // A fixed server key, so saving a profile writes no key file next to the test database.
  saved.set("PROFILE_ENCRYPTION_KEY", process.env.PROFILE_ENCRYPTION_KEY);
  process.env.PROFILE_ENCRYPTION_KEY = "cd".repeat(32);
});
afterAll(() => {
  for (const [name, value] of saved) {
    if (value !== undefined) process.env[name] = value;
    else delete process.env[name];
  }
});

test("the suite writes to an in-memory database, not the developer's", () => {
  assertEquals(digitalContext.config.databasePath, ":memory:");
});

for (const [name, handle] of [
  ["digital", digitalHandle],
  ["styling", stylingHandle],
] as const) {
  test(`${name} health route responds without external credentials`, async () => {
    const response = await handle(new Request("http://localhost/api/health"));
    assertEquals(response.status, 200);
    const body = await response.json();
    assertEquals(body.status, "ok");
    assertEquals(body.environment, "TEST");
  });

  test(`${name} refuses a POST without the CSRF token`, async () => {
    const response = await handle(
      new Request("http://localhost/api/profiles", { method: "POST", body: "{}" }),
    );
    assertEquals(response.status, 403);
    assertEquals(response.headers.get("set-cookie"), null);
  });
}

test("digital refuses a webhook whose HMAC matches no profile", async () => {
  const response = await digitalHandle(
    new Request("http://localhost/webhook", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        live: "false",
        notificationItems: [
          {
            NotificationRequestItem: {
              eventCode: "AUTHORISATION",
              merchantReference: "digital-unknown",
              pspReference: "TESTPSP0000000001",
              success: "true",
              amount: { value: 1000, currency: "EUR" },
              additionalData: { hmacSignature: "invalid" },
            },
          },
        ],
      }),
    }),
  );
  assertEquals(response.status, 401);
});

test("digital refuses to renew the session of an unknown order", async () => {
  const response = await digitalHandle(
    new Request("http://localhost/api/digital/orders/order-unknown/sessions", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: "adyen_csrf=renewal-test",
        "x-csrf-token": "renewal-test",
      },
      body: "{}",
    }),
  );
  assertEquals(response.status, 404);
});

const CSRF = { cookie: "adyen_csrf=profile-test", "x-csrf-token": "profile-test" };
const ALIAS_HMAC_KEY = "0123456789abcdef".repeat(4);

/** Saves an alias through the API and returns its id and the key cookie the browser got. */
async function saveAlias(): Promise<{ id: string; cookie: string }> {
  const response = await digitalHandle(
    new Request("http://localhost/api/profiles", {
      method: "POST",
      headers: { ...CSRF, "content-type": "application/json" },
      body: JSON.stringify({
        label: "i-love-crumbles",
        secrets: {
          apiKey: "fake-test-api-key",
          merchantAccount: "CrumblesTestAccount",
          clientKey: "test_FAKECLIENTKEY",
          hmacKey: ALIAS_HMAC_KEY,
        },
      }),
    }),
  );
  assertEquals(response.status, 201);
  const { profile } = (await response.json()) as { profile: { id: string } };
  const issued = response.headers.getSetCookie();
  const keyCookie = issued.find((line) => line.startsWith(`adyen_key_digital_${profile.id}=`));
  assertEquals(Boolean(keyCookie?.includes("HttpOnly")), true);
  return { id: profile.id, cookie: (keyCookie ?? "").split(";")[0] };
}

async function deleteAlias(id: string, cookie: string): Promise<Response> {
  return await digitalHandle(
    new Request(`http://localhost/api/profiles/${id}`, {
      method: "DELETE",
      headers: { ...CSRF, cookie: `${CSRF.cookie}; ${cookie}` },
    }),
  );
}

test("an alias is listed, chosen and deleted only by the browser holding its key", async () => {
  const { id, cookie } = await saveAlias();
  const list = async (cookies: string) =>
    (
      (await (
        await digitalHandle(
          new Request("http://localhost/api/profiles", { headers: { cookie: cookies } }),
        )
      ).json()) as { profiles: Array<{ id: string; label: string }> }
    ).profiles.map((profile) => profile.label);

  assertEquals(await list(""), ["Standard"]);
  assertEquals(await list(cookie), ["Standard", "i-love-crumbles"]);
  assertEquals((await deleteAlias(id, "")).status, 404);
  const deleted = await deleteAlias(id, cookie);
  assertEquals(deleted.status, 200);
  assertEquals(
    deleted.headers.getSetCookie().some((line) => line.includes("Max-Age=0")),
    true,
  );
});

test("a profile delete that removes nothing writes no audit row", async () => {
  const audited = () =>
    (
      digitalContext.repository.database
        .prepare("SELECT count(*) AS n FROM audit_log WHERE action = 'profile.delete'")
        .get() as { n: number }
    ).n;
  const before = audited();
  // Any caller writes the path: a made-up id, long or not, and an unknown UUID cost no row (F21).
  for (const id of ["x".repeat(8000), "default", crypto.randomUUID()])
    assertEquals((await deleteAlias(id, "")).status, 404);
  assertEquals(audited(), before);
  const { id, cookie } = await saveAlias();
  assertEquals((await deleteAlias(id, cookie)).status, 200);
  assertEquals(audited(), before + 1);
});

test("a signed item sent again with another order's link id stays on its own order", async () => {
  const secrets = digitalContext.config.defaultSecrets;
  const savedKey = secrets.hmacKey;
  // A fixed key, so the test does not depend on the developer's environment.
  secrets.hmacKey = "44782DEF547AAA06C910C43932B1EB0C71FC68D9D0C057550C48EC2ACF6BA056";
  try {
    const linked = digitalContext.repository.createOrder({
      appId: "digital",
      flow: "pay-by-link",
      amount: { value: 1000, currency: "EUR" },
      paymentLinkId: `PLLINKED${Date.now()}`,
    });
    const own = digitalContext.repository.createOrder({
      appId: "digital",
      flow: "sessions-dropin",
      amount: { value: 1000, currency: "EUR" },
    });
    const post = (item: StandardWebhookItem) =>
      digitalHandle(
        new Request("http://localhost/webhook", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            live: "false",
            notificationItems: [{ NotificationRequestItem: item }],
          }),
        }),
      );
    const signed = async (merchantReference: string, pspReference: string, success: string) => {
      const item: StandardWebhookItem = {
        eventCode: "AUTHORISATION",
        merchantAccountCode: "CrumblesTestAccount",
        merchantReference,
        pspReference,
        success,
        amount: { value: 1000, currency: "EUR" },
      };
      // The HMAC leaves additionalData out, so link and session ids added after signing keep the
      // signature valid: what a visitor can do with the item their own timeline shows.
      item.additionalData = {
        hmacSignature: await calculateStandardHmac(item, secrets.hmacKey ?? ""),
        paymentLinkId: linked.paymentLinkId ?? "",
        checkoutSessionId: "CSLINKED",
      };
      return item;
    };

    for (const success of ["true", "false"]) {
      const item = await signed(own.reference, `REPOINT${Date.now()}${success}`, success);
      assertEquals((await post(item)).status, 202);
    }
    assertEquals(digitalContext.repository.listAttempts(linked.id), []);
    assertEquals(digitalContext.repository.listAttempts(own.id).length, 2);
    assertEquals(
      digitalContext.repository.timeline(linked.id).some((entry) => entry.kind === "webhook"),
      false,
    );
    assertEquals(digitalContext.repository.sessionRefusals(linked.id, "CSLINKED"), 0);

    // An item no signed field ties to an order made here still finds its link by the link id.
    const elsewhere = await signed(`elsewhere-${Date.now()}`, `LINK${Date.now()}`, "false");
    assertEquals((await post(elsewhere)).status, 202);
    assertEquals(
      digitalContext.repository.listAttempts(linked.id).map((attempt) => attempt.state),
      ["refused"],
    );
  } finally {
    secrets.hmacKey = savedKey;
  }
});

test("an alias's webhook waits, unapplied, until its browser brings the key", async () => {
  const { id, cookie } = await saveAlias();
  const order = digitalContext.repository.createOrder({
    appId: "digital",
    flow: "sessions-dropin",
    amount: { value: 1000, currency: "EUR" },
    metadata: { profileId: id },
  });
  const item = (pspReference: string): StandardWebhookItem => ({
    eventCode: "AUTHORISATION",
    merchantAccountCode: "CrumblesTestAccount",
    merchantReference: order.reference,
    pspReference,
    success: "true",
    amount: { value: 1000, currency: "EUR" },
  });
  const signed = item(`ALIAS${Date.now()}A`);
  signed.additionalData = { hmacSignature: await calculateStandardHmac(signed, ALIAS_HMAC_KEY) };
  const forged = { ...item(`ALIAS${Date.now()}F`), additionalData: { hmacSignature: "Zm9yZ2Vk" } };
  const delivered = await digitalHandle(
    new Request("http://localhost/webhook", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        live: "false",
        notificationItems: [
          { NotificationRequestItem: signed },
          { NotificationRequestItem: forged },
        ],
      }),
    }),
  );
  assertEquals(delivered.status, 202);

  const read = async (cookies: string) =>
    (
      (await (
        await digitalHandle(
          new Request(`http://localhost/api/digital/orders/${order.id}`, {
            headers: { cookie: cookies },
          }),
        )
      ).json()) as { attempts: Array<{ pspReference?: string; state: string }> }
    ).attempts.map((attempt) => `${attempt.pspReference}:${attempt.state}`);

  assertEquals(await read(""), []);
  assertEquals(await read(cookie), [`${signed.pspReference}:authorised`]);
  // Both items are recorded once settled: the signed one valid, the forged one invalid.
  const verdicts = digitalContext.repository
    .timeline(order.id)
    .filter((entry) => entry.kind === "webhook")
    .map((entry) => (entry as { status?: string }).status)
    .sort();
  assertEquals(verdicts, ["hmac-invalid", "hmac-valid"]);
  assertEquals((await deleteAlias(id, cookie)).status, 200);
});

test("digital gives each visitor their own shopper reference, for 30 days", async () => {
  const ask = async (cookie?: string) => {
    const response = await digitalHandle(
      new Request("http://localhost/api/digital/shopper", { headers: cookie ? { cookie } : {} }),
    );
    assertEquals(response.status, 200);
    // One visitor's answer must never be served to another from a cache.
    assertEquals(response.headers.get("cache-control"), "no-store");
    const session = response.headers
      .getSetCookie()
      .map((line) => line.split(";")[0])
      .find((pair) => pair.startsWith("adyen_session="));
    return { reference: (await response.json()).shopperReference as string, session };
  };

  const visitor = await ask();
  assertEquals(/^shopper-[0-9a-f]{32}$/.test(visitor.reference), true);
  assertEquals(typeof visitor.session, "string");
  assertEquals((await ask(visitor.session)).reference, visitor.reference);
  assertEquals((await ask()).reference === visitor.reference, false);

  // A session the server itself signed, one second past its 30 days: its reference is gone.
  const secret = digitalContext.config.signingSecret;
  const id = "0b6f6c1e-5a0f-4f0e-9c56-0a2b1c3d4e5f";
  const minted = Date.now() - SESSION_MAX_AGE_SECONDS * 1000;
  const cookieFor = async (at: number) =>
    `adyen_session=${encodeURIComponent(await signedValue(secret, `${id}:${at}`))}`;
  const old = await ask(await cookieFor(minted - 1000));
  assertEquals(old.reference === (await shopperReferenceFor(secret, id)), false);
  assertEquals(typeof old.session, "string");
  // The control: the same session a minute before its end still answers with its own reference.
  const live = await ask(await cookieFor(minted + 60_000));
  assertEquals(live.reference, await shopperReferenceFor(secret, id));
  assertEquals(live.session, undefined);
});

test("a payment, a renewed session or a cancel goes only into an order its own visitor made", async () => {
  const secret = digitalContext.config.signingSecret;
  const session = async (id: string) =>
    `adyen_session=${encodeURIComponent(await signedValue(secret, `${id}:${Date.now()}`))}`;
  const { id: profile, cookie: key } = await saveAlias();
  const as = async (visitor: string) => ({
    ...CSRF,
    "content-type": "application/json",
    "x-profile-id": profile,
    cookie: `${CSRF.cookie}; ${key}; ${await session(visitor)}`,
  });
  const maker = await as("5d2e3f40-0000-4000-8000-00000000a001");
  const other = await as("5d2e3f40-0000-4000-8000-00000000b002");
  const amount = { value: 1000, currency: "EUR" };
  const made = async (flow: string, profileId: string) => {
    const order = digitalContext.repository.createOrder({
      appId: "digital",
      flow,
      amount,
      metadata: { profileId },
    });
    await claimTimeline(
      digitalContext,
      new Request("http://127.0.0.1/", { headers: maker }),
      order.id,
    );
    return order.id;
  };
  const post = (path: string, headers: Record<string, string>, body: unknown) =>
    digitalHandle(
      new Request(`http://localhost${path}`, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      }),
    );
  // Adyen is never asked by a refused call; the ones let through get made-up answers.
  const spies = {
    createOrder: spyOn(AdyenTestClient.prototype, "createOrder").mockResolvedValue({
      pspReference: "PSPOWNORDER0000",
      orderData: "order-data",
      resultCode: "Success",
    }),
    payments: spyOn(AdyenTestClient.prototype, "payments").mockResolvedValue({
      resultCode: "Authorised",
      pspReference: "PSPOWNORDER0001",
    }),
    sessions: spyOn(AdyenTestClient.prototype, "sessions").mockResolvedValue({
      id: "CS-OWN",
      sessionData: "x",
    }),
    cancelOrder: spyOn(AdyenTestClient.prototype, "cancelOrder").mockResolvedValue({
      resultCode: "Received",
    }),
  };
  const calls = () => Object.values(spies).reduce((sum, spy) => sum + spy.mock.calls.length, 0);
  try {
    // The gift card's order is made by the route, so the route's own claim is what lets its maker in.
    const opened = await post("/api/digital/partial-orders", maker, { amount });
    assertEquals(opened.status, 201);
    const giftCard = ((await opened.json()) as { correlationId: string }).correlationId;
    const sessions = await made("sessions-dropin", profile);
    const otherProfile = await made("partial-payment", "default");
    const pay = (headers: Record<string, string>, orderId: unknown) =>
      post("/api/digital/payments", headers, {
        orderId,
        amount,
        paymentMethod: { type: "scheme" },
      });
    const before = calls();
    for (const [headers, orderId] of [
      [other, giftCard],
      [maker, sessions],
      [maker, otherProfile],
      [maker, "order-unknown"],
      [maker, 42],
    ] as const) {
      const orders = digitalContext.repository.listOrders("digital", 10_000).length;
      assertEquals((await pay(headers, orderId)).status, 404);
      assertEquals(digitalContext.repository.listOrders("digital", 10_000).length, orders);
    }
    const cancel = { order: { pspReference: "PSPOWNORDER0000", orderData: "order-data" } };
    assertEquals(
      (await post(`/api/digital/partial-orders/${giftCard}/cancel`, other, cancel)).status,
      404,
    );
    assertEquals((await post(`/api/digital/orders/${sessions}/sessions`, other, {})).status, 404);
    // Its maker reaches the renewal decision: no session yet, so refused, not hidden.
    assertEquals((await post(`/api/digital/orders/${sessions}/sessions`, maker, {})).status, 409);
    assertEquals(digitalContext.repository.listAttempts(giftCard).length, 0);
    assertEquals(calls(), before);
    // The gift card's rest, paid by the browser that made its order, which can also cancel it.
    assertEquals((await pay(maker, giftCard)).status, 201);
    assertEquals(digitalContext.repository.listAttempts(giftCard).length, 1);
    assertEquals(spies.payments.mock.calls.length, 1);
    assertEquals(
      (await post(`/api/digital/partial-orders/${giftCard}/cancel`, maker, cancel)).status,
      200,
    );
    assertEquals(spies.cancelOrder.mock.calls.length, 1);
  } finally {
    for (const spy of Object.values(spies)) spy.mockRestore();
  }
});

/** The two routes that confirm a payment of an order the request names: another one is one more row. */
const CONFIRMATIONS: Array<{ route: string; ask: (orderId: string) => [string, unknown] }> = [
  {
    route: "/payments/details",
    ask: (correlationId) => [
      "/api/digital/payments/details",
      { correlationId, details: { redirectResult: "made-up-redirect-result" } },
    ],
  },
  {
    route: "/redirect-result",
    ask: (orderId) => [
      `/api/digital/orders/${orderId}/redirect-result`,
      { redirectResult: "made-up-redirect-result" },
    ],
  },
];

const DEFAULT_API_KEY = "made-up-default-api-key";

/**
 * Runs with a made-up Adyen in place of the library's transport: it gives `adyen.answer` to every
 * call and keeps the API key each one was sent with.
 */
async function withMadeUpAdyen(
  run: (adyen: { answer: Record<string, unknown>; keys: unknown[] }) => Promise<void>,
): Promise<void> {
  const secrets = digitalContext.config.defaultSecrets;
  const savedKey = secrets.apiKey;
  const savedAccount = secrets.merchantAccount;
  secrets.apiKey = DEFAULT_API_KEY;
  secrets.merchantAccount = "CrumblesTestAccount";
  const adyen = { answer: {} as Record<string, unknown>, keys: [] as unknown[] };
  const transport = spyOn(
    adyenApiLibrary.HttpURLConnectionClient.prototype,
    "request",
  ).mockImplementation(async (_endpoint, _json, config) => {
    adyen.keys.push(config.apiKey);
    return JSON.stringify(adyen.answer);
  });
  try {
    await run(adyen);
  } finally {
    transport.mockRestore();
    secrets.apiKey = savedKey;
    secrets.merchantAccount = savedAccount;
  }
}

/** An order waiting for its confirmation, as /payments leaves it. */
async function waitingOrder(
  maker: Record<string, string> | undefined,
  metadata: Record<string, unknown> = { profileId: maker?.["x-profile-id"] },
  flow = "advanced-dropin",
) {
  const amount = { value: 2500, currency: "EUR" };
  const order = digitalContext.repository.createOrder({ appId: "digital", flow, amount, metadata });
  digitalContext.repository.createAttempt({
    orderId: order.id,
    amount,
    state: "pending",
    paymentMethod: "ideal",
  });
  if (maker) {
    const request = new Request("http://127.0.0.1/", { headers: maker });
    await claimTimeline(digitalContext, request, order.id);
  }
  return order;
}

/** All that is stored of an order: its state and paid value, attempts, payment parts, timeline. */
const storedOf = (id: string) => ({
  order: digitalContext.repository.getOrder(id),
  attempts: digitalContext.repository.listAttempts(id),
  parts: digitalContext.repository.database
    .prepare("SELECT * FROM payment_parts WHERE order_id = ?")
    .all(id),
  timeline: digitalContext.repository.timeline(id),
});

const authorised = (merchantReference: string, pspReference: string) => ({
  resultCode: "Authorised",
  merchantReference,
  pspReference,
});

test("a payment's confirmation goes only into an order its own visitor made", async () => {
  const maker = await browserOf("5d2e3f40-0000-4000-8000-00000000e001");
  const other = await browserOf("5d2e3f40-0000-4000-8000-00000000e002");
  await withMadeUpAdyen(async (adyen) => {
    for (const { route, ask } of CONFIRMATIONS) {
      const order = await waitingOrder(maker);
      const sessions = await waitingOrder(maker, undefined, "sessions-dropin");
      adyen.answer = authorised(order.reference, `PSPOWNED${route}`);
      const unknown = await (await sendAs(other, ...ask("order-unknown"))).json();
      const refused = async (id: string, moment: string) => {
        const before = storedOf(id);
        const asked = adyen.keys.length;
        const response = await sendAs(other, ...ask(id));
        assertEquals(response.status, 404, `${route} ${moment}`);
        assertEquals(await response.json(), unknown, `${route} ${moment}`);
        assertEquals(adyen.keys.length, asked, `${route} ${moment}: Adyen is not asked`);
        assertEquals(storedOf(id), before, `${route} ${moment}`);
      };
      await refused(order.id, "while the payment waits");
      await refused(sessions.id, "a Sessions order");
      // Its maker confirms it; the same request from anyone else is refused as before.
      assertEquals((await sendAs(maker, ...ask(order.id))).status, 200, route);
      assertEquals(digitalContext.repository.listAttempts(order.id)[0]?.state, "authorised");
      await refused(order.id, "once the payment is confirmed");
    }
  });
});

test("a confirmation is stored only on an order this visitor made under the same profile", async () => {
  const maker = await browserOf("5d2e3f40-0000-4000-8000-00000000e003");
  const other = await browserOf("5d2e3f40-0000-4000-8000-00000000e004");
  await withMadeUpAdyen(async (adyen) => {
    const sameProfile = { profileId: "default" };
    for (const [label, makeNamed, makeAnswered] of [
      ["another visitor's", () => waitingOrder(other), () => waitingOrder(maker)],
      [
        "another visitor's, same profile",
        () => waitingOrder(other, sameProfile),
        () => waitingOrder(maker, sameProfile),
      ],
      ["another profile's", () => waitingOrder(other), () => waitingOrder(other, sameProfile)],
      ["no recorded maker", () => waitingOrder(other), () => waitingOrder(undefined, sameProfile)],
    ] as const) {
      for (const key of ["id", "reference"] as const) {
        const moment = `${label}, named by its ${key}`;
        const named = await makeNamed();
        const answered = await makeAnswered();
        adyen.answer = authorised(answered[key], "PSPANSWERED00001");
        const before = [storedOf(named.id), storedOf(answered.id)];
        const [path, body] = CONFIRMATIONS[0].ask(named.id);
        const response = await sendAs(other, path, body);
        assertEquals(response.status, 409, moment);
        assertEquals([storedOf(named.id), storedOf(answered.id)], before, moment);
        // The call is kept once, under a key that is no order's id, whatever the answer names.
        const kept = digitalContext.repository.timeline(`unmatched:${answered[key]}`);
        assertEquals(kept.length, 1, moment);
      }
    }
  });
});

test("a confirmation asks Adyen with the key of the order's own profile, whichever is selected", async () => {
  const browser = await browserOf("5d2e3f40-0000-4000-8000-00000000e005");
  const { "x-profile-id": alias, ...unselected } = browser;
  await withMadeUpAdyen(async (adyen) => {
    for (const { route, ask } of CONFIRMATIONS) {
      for (const [profileId, key] of [
        [alias, "fake-test-api-key"],
        ["default", DEFAULT_API_KEY],
      ]) {
        // The page a redirect comes back to names no profile at all.
        for (const headers of [browser, { ...browser, "x-profile-id": "default" }, unselected]) {
          const label = `${route}, order of ${profileId}, selected ${new Headers(headers).get("x-profile-id")}`;
          const order = await waitingOrder(browser, { profileId });
          adyen.answer = authorised(order.reference, "PSPPROFILE000001");
          adyen.keys.length = 0;
          assertEquals((await sendAs(headers, ...ask(order.id))).status, 200, label);
          assertEquals(adyen.keys, [key], label);
          assertEquals(
            digitalContext.repository.listAttempts(order.id).map(({ state }) => state),
            ["authorised"],
            label,
          );
        }
      }
    }
  });
});

test("an order takes no confirmation without a recorded maker and a profile this browser opens", async () => {
  const browser = await browserOf("5d2e3f40-0000-4000-8000-00000000e006");
  const { id: elsewhere } = await saveAlias();
  await withMadeUpAdyen(async (adyen) => {
    for (const { route, ask } of CONFIRMATIONS) {
      for (const [label, order] of [
        ["no maker", await waitingOrder(undefined, { profileId: "default" })],
        ["no profile", await waitingOrder(browser, {})],
        ["another browser's profile", await waitingOrder(browser, { profileId: elsewhere })],
        ["a deleted profile", await waitingOrder(browser, { profileId: crypto.randomUUID() })],
      ] as const) {
        adyen.answer = authorised(order.reference, "PSPUNRECORDED001");
        const before = storedOf(order.id);
        assertEquals((await sendAs(browser, ...ask(order.id))).status, 404, `${route} ${label}`);
        assertEquals(storedOf(order.id), before, `${route} ${label}`);
      }
    }
    assertEquals(adyen.keys, []);
  });
});

test("two payments of one visitor under one profile: the confirmation follows the order Adyen names", async () => {
  const browser = await browserOf("5d2e3f40-0000-4000-8000-00000000e007");
  await withMadeUpAdyen(async (adyen) => {
    for (const profileId of ["default", browser["x-profile-id"]]) {
      const named = await waitingOrder(browser, { profileId });
      const answered = await waitingOrder(browser, { profileId });
      adyen.answer = authorised(answered.reference, "PSPFOLLOWED00001");
      const before = storedOf(named.id);
      const [path, body] = CONFIRMATIONS[0].ask(named.id);
      const response = await sendAs(browser, path, body);
      assertEquals(response.status, 200);
      assertEquals(
        ((await response.json()) as { correlationId: string }).correlationId,
        answered.id,
      );
      assertEquals(storedOf(named.id), before);
      assertEquals(digitalContext.repository.listAttempts(answered.id)[0]?.state, "authorised");
      assertEquals(digitalContext.repository.timeline(answered.id).length, 1);
    }
  });
});

test("an order's recorded calls are read in full only by the visitor who made it", async () => {
  const secret = digitalContext.config.signingSecret;
  const sessionCookie = async (id: string) =>
    `adyen_session=${encodeURIComponent(await signedValue(secret, `${id}:${Date.now()}`))}`;
  const maker = await sessionCookie("3c1d2e4f-0000-4000-8000-00000000a001");
  const other = await sessionCookie("3c1d2e4f-0000-4000-8000-00000000b002");
  const order = digitalContext.repository.createOrder({
    appId: "digital",
    flow: "advanced-dropin",
    amount: { value: 1000, currency: "EUR" },
  });
  await claimTimeline(
    digitalContext,
    new Request("http://127.0.0.1/", { headers: { cookie: maker } }),
    order.id,
  );
  // Made-up values in the shapes /payments and a webhook carry.
  digitalContext.repository.recordApiCall({
    appId: "digital",
    correlationId: order.id,
    name: "Checkout API /payments",
    method: "POST",
    endpoint: "https://checkout-test.adyen.com/v72/payments",
    status: 200,
    durationMs: 1,
    request: {
      shopperEmail: "someone@example.com",
      paymentMethod: { type: "sepadirectdebit", "sepa.ownerName": "Ada Example" },
    },
    response: { resultCode: "Authorised" },
  });
  digitalContext.repository.recordWebhook({
    appId: "digital",
    dedupeKey: `AUTHORISATION:OWNED${Date.now()}::true`,
    correlationId: order.id,
    eventType: "AUTHORISATION",
    hmacValid: true,
    payload: { eventCode: "AUTHORISATION", additionalData: { iban: "NL00TEST0000000000" } },
  });
  // A modification's reason reaches the Back Office's lifecycle, not only the timeline.
  digitalContext.repository.recordWebhook({
    appId: "digital",
    dedupeKey: `REFUND:OWNED${Date.now()}::true`,
    correlationId: order.id,
    eventType: "REFUND",
    hmacValid: true,
    payload: {
      eventCode: "REFUND",
      success: "false",
      pspReference: "REFUNDOWNED0001",
      reason: "Made-up reason 123456:1111:03/2030",
    },
  });

  const read = async (path: string, cookie: string) => {
    const request = new Request(`http://127.0.0.1${path}`, { headers: { cookie } });
    const response = await digitalHandle(request);
    assertEquals(response.status, 200);
    return JSON.stringify(await response.json());
  };
  for (const path of [
    `/api/digital/orders/${order.id}`,
    `/api/digital/webhooks/${order.id}`,
    `/api/timeline/${order.id}`,
  ]) {
    const own = await read(path, maker);
    const shared = await read(path, other);
    assertEquals(own.includes("NL00TEST0000000000"), true, path);
    assertEquals(shared.includes("AUTHORISATION"), true, path);
    for (const personal of ["someone@example.com", "Ada Example", "NL00TEST0000000000"]) {
      assertEquals(shared.includes(personal), false, `${path} ${personal}`);
    }
  }
  for (const path of ["/api/digital/orders", `/api/digital/orders/${order.id}`]) {
    assertEquals((await read(path, maker)).includes("Made-up reason"), true, path);
    const shared = await read(path, other);
    assertEquals(shared.includes("REFUNDOWNED0001"), true, path);
    assertEquals(shared.includes("Made-up reason"), false, path);
  }
});

// One page once started two payments: both orders then held the first payment's PSP reference,
// and the capture asked from one order was stored on the other (owner, 2026-12-06).
test("a capture's webhook goes to the order that asked for it, whoever else holds the PSP", () => {
  const repository = digitalContext.repository;
  const amount = { value: 10999, currency: "EUR" };
  const psp = `SHARED${Date.now()}`;
  const first = repository.createOrder({ appId: "digital", flow: "api-only-pci", amount });
  const second = repository.createOrder({ appId: "digital", flow: "api-only-pci", amount });
  for (const order of [first, second]) {
    repository.createAttempt({
      orderId: order.id,
      amount,
      state: "authorised",
      paymentMethod: "scheme",
      pspReference: psp,
    });
  }
  const capture: StandardWebhookItem = {
    eventCode: "CAPTURE",
    merchantAccountCode: "CrumblesTestAccount",
    merchantReference: `capture-${second.reference}`,
    originalReference: psp,
    pspReference: `CAPTURE${Date.now()}`,
    success: "true",
    amount,
  };
  assertEquals(correlateWebhook(capture)?.id, second.id);
  // A capture made in the Customer Area names no order: the payment's PSP reference finds one.
  const elsewhere = correlateWebhook({ ...capture, merchantReference: "made-in-customer-area" });
  assertEquals([first.id, second.id].includes(elsewhere?.id ?? ""), true);
  // A reference shaped like ours for an order that does not exist falls back the same way.
  const unknown = correlateWebhook({ ...capture, merchantReference: "capture-digital-0-none" });
  assertEquals([first.id, second.id].includes(unknown?.id ?? ""), true);

  applyWebhookItem(capture, true);
  assertEquals(repository.getOrder(second.id)?.state, "paid");
  assertEquals(repository.getOrder(first.id)?.state, first.state);
  const stored = (id: string) =>
    repository.timeline(id).filter((entry) => entry.kind === "webhook").length;
  assertEquals([stored(first.id), stored(second.id)], [0, 1]);
});

test("a 3D Secure answer is stored on the order Adyen names, or nowhere", () => {
  const repository = digitalContext.repository;
  const amount = { value: 10999, currency: "EUR" };
  const visitor = "shopper-of-both-orders";
  const metadata = { profileId: "default" };
  const make = (appId: "digital" | "styling", flow: string) => {
    const order = repository.createOrder({ appId, flow, amount, metadata });
    repository.claimTimeline(order.id, visitor);
    return order;
  };
  const named = make("digital", "api-only-pci");
  const other = make("digital", "api-only-pci");
  const foreign = make("styling", "sessions-dropin");
  const answer = (merchantReference?: string) => ({ resultCode: "Authorised", merchantReference });
  assertEquals(orderOfAnswer(answer(named.reference), named, visitor)?.id, named.id);
  assertEquals(orderOfAnswer(answer(other.reference), named, visitor)?.id, other.id);
  // Another 3D Secure step carries no reference yet: it stays with the order the browser named.
  assertEquals(orderOfAnswer({ action: { type: "threeDS2" } }, named, visitor)?.id, named.id);
  assertEquals(orderOfAnswer(answer("digital-0-unknown"), named, visitor), undefined);
  assertEquals(orderOfAnswer(answer(foreign.reference), named, visitor), undefined);
});

// The headers of one visitor who holds an alias's key: what a page of this browser sends.
async function browserOf(visitor: string): Promise<Record<string, string>> {
  const { id, cookie } = await saveAlias();
  const signed = await signedValue(digitalContext.config.signingSecret, `${visitor}:${Date.now()}`);
  return {
    ...CSRF,
    "content-type": "application/json",
    "x-profile-id": id,
    cookie: `${CSRF.cookie}; ${cookie}; adyen_session=${encodeURIComponent(signed)}`,
  };
}

const sendAs = (headers: Record<string, string>, path: string, body: unknown = {}) =>
  digitalHandle(
    new Request(`http://localhost${path}`, { method: "POST", headers, body: JSON.stringify(body) }),
  );

// @req REQ-005
test("a success claimed by the browser leaves the order as it was: only Adyen's answer settles it", async () => {
  const repository = digitalContext.repository;
  const amount = { value: 2500, currency: "EUR" };
  const browser = await browserOf("5d2e3f40-0000-4000-8000-00000000c003");
  const claim = {
    resultCode: "Authorised",
    sessionResult: "Authorised",
    state: "paid",
    pspReference: "PSPCLAIMED000001",
    success: true,
  };
  const make = async (flow: string) => {
    const order = repository.createOrder({
      appId: "digital",
      flow,
      amount,
      metadata: { profileId: browser["x-profile-id"] },
    });
    const attempt = repository.createAttempt({
      orderId: order.id,
      amount,
      state: "pending",
      paymentMethod: "ideal",
    });
    await claimTimeline(
      digitalContext,
      new Request("http://127.0.0.1/", { headers: browser }),
      order.id,
    );
    return { order, attempt };
  };
  const unchanged = ({ order, attempt }: Awaited<ReturnType<typeof make>>) => {
    assertEquals(repository.getOrder(order.id)?.state, order.state);
    assertEquals(
      repository.listAttempts(order.id).map(({ id, state }) => [id, state]),
      [[attempt.id, "pending"]],
    );
  };
  // Adyen, asked by the server, says the payment was refused, whatever the browser claims.
  const details = spyOn(AdyenTestClient.prototype, "paymentDetails").mockResolvedValue({
    resultCode: "Refused",
    pspReference: "PSPREFUSED000001",
  });
  try {
    const sessions = await make("sessions-dropin");
    const advanced = await make("advanced-dropin");
    for (const made of [sessions, advanced]) {
      const id = made.order.id;
      // In the return address, as the page and the API read it.
      const query = "resultCode=Authorised&sessionResult=Authorised&state=paid";
      const read = await digitalHandle(
        new Request(`http://localhost/api/digital/orders/${id}?${query}`, { headers: browser }),
      );
      assertEquals(read.status, 200);
      assertEquals(
        ((await read.json()) as { order: { state: string } }).order.state,
        made.order.state,
      );
      // In what the page reports of Adyen Web's own callbacks.
      const callback = { correlationId: id, name: "onPaymentCompleted", payload: claim };
      assertEquals((await sendAs(browser, "/api/callbacks", callback)).status, 201);
      // In a request that brings no proof from Adyen.
      const bare = await sendAs(browser, `/api/digital/orders/${id}/redirect-result`, claim);
      assertEquals([400, 409].includes(bare.status), true);
      unchanged(made);
    }
    // A Sessions return is Adyen Web's to submit: refused here even with a redirectResult.
    const redirected = { ...claim, redirectResult: "made-up-redirect-result" };
    const path = (id: string) => `/api/digital/orders/${id}/redirect-result`;
    assertEquals((await sendAs(browser, path(sessions.order.id), redirected)).status, 409);
    unchanged(sessions);
    assertEquals(details.mock.calls.length, 0);
    // With one, Adyen is asked, and its refusal wins over the claim beside it.
    assertEquals((await sendAs(browser, path(advanced.order.id), redirected)).status, 200);
    assertEquals(details.mock.calls.length, 1);
    assertEquals(details.mock.calls[0]?.[0], {
      details: { redirectResult: "made-up-redirect-result" },
    });
    assertEquals(repository.getOrder(advanced.order.id)?.state === "paid", false);
    assertEquals(
      repository.listAttempts(advanced.order.id).map(({ state }) => state),
      ["refused"],
    );
  } finally {
    details.mockRestore();
  }
});

// @req REQ-011
test("while a capture, cancellation or refund waits, the same request with another key never reaches Adyen", async () => {
  const repository = digitalContext.repository;
  const amount = { value: 4000, currency: "EUR" };
  const browser = await browserOf("5d2e3f40-0000-4000-8000-00000000d004");
  const received = { status: "received", pspReference: "PSPMODIFICATION1" };
  const spies = {
    capture: spyOn(AdyenTestClient.prototype, "capture").mockResolvedValue(received),
    cancel: spyOn(AdyenTestClient.prototype, "cancel").mockResolvedValue(received),
    refund: spyOn(AdyenTestClient.prototype, "refund").mockResolvedValue(received),
  };
  try {
    for (const action of ["capture", "cancel", "refund"] as const) {
      const order = repository.createOrder({ appId: "digital", flow: "advanced-dropin", amount });
      const pspReference = `PSPWAITING${action}`;
      repository.createAttempt({
        orderId: order.id,
        amount,
        state: "authorised",
        paymentMethod: "scheme",
        pspReference,
      });
      if (action === "refund") {
        // Only what was captured can be refunded.
        applyWebhookItem(
          {
            eventCode: "CAPTURE",
            merchantAccountCode: "CrumblesTestAccount",
            merchantReference: `capture-${order.reference}`,
            originalReference: pspReference,
            pspReference: `CAPTURED${Date.now()}`,
            success: "true",
            amount,
          },
          true,
        );
      }
      const path = `/api/digital/orders/${order.id}/actions/${action}`;
      const withKey = (key: string) => sendAs({ ...browser, "idempotency-key": key }, path);
      const actions = () =>
        repository.timeline(order.id).filter((entry) => entry.kind === "api_call").length;

      assertEquals((await withKey(`${action}-first`)).status, 202);
      assertEquals(spies[action].mock.calls.length, 1);
      const calls = actions();
      for (const key of [`${action}-second`, `${action}-third`]) {
        assertEquals((await withKey(key)).status, 409);
      }
      assertEquals(spies[action].mock.calls.length, 1);
      assertEquals(actions(), calls);
      // The first key again is answered from what is stored.
      const again = (await (await withKey(`${action}-first`)).json()) as { duplicate?: boolean };
      assertEquals(again.duplicate, true);
      assertEquals(spies[action].mock.calls.length, 1);
    }
  } finally {
    for (const spy of Object.values(spies)) spy.mockRestore();
  }
});
