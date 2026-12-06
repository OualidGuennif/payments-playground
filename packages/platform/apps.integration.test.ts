import { afterAll, beforeAll, test } from "bun:test";
import { assertEquals } from "../../testing/assert.ts";
import { handle as digitalHandle } from "../../apps/adyen-digital/src/server/api.ts";
import { context as digitalContext } from "../../apps/adyen-digital/src/server/context.ts";
import { orderOfAnswer } from "../../apps/adyen-digital/src/server/orders.ts";
import {
  applyWebhookItem,
  correlateWebhook,
} from "../../apps/adyen-digital/src/server/webhook-items.ts";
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
  const named = repository.createOrder({ appId: "digital", flow: "api-only-pci", amount });
  const other = repository.createOrder({ appId: "digital", flow: "api-only-pci", amount });
  const foreign = repository.createOrder({ appId: "styling", flow: "sessions-dropin", amount });
  const answer = (merchantReference?: string) => ({ resultCode: "Authorised", merchantReference });
  assertEquals(orderOfAnswer(answer(named.reference), named)?.id, named.id);
  assertEquals(orderOfAnswer(answer(other.reference), named)?.id, other.id);
  // Another 3D Secure step carries no reference yet: it stays with the order the browser named.
  assertEquals(orderOfAnswer({ action: { type: "threeDS2" } }, named)?.id, named.id);
  assertEquals(orderOfAnswer(answer("digital-0-unknown"), named), undefined);
  assertEquals(orderOfAnswer(answer(foreign.reference), named), undefined);
});
