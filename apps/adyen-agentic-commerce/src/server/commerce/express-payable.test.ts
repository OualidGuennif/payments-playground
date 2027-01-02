// Who may make an express session payable, when its hold on the checkout ends, and what a session
// bound to PayPal may do, through the browser's routes.
// Spec: knowledge/components/adyen-agentic-commerce.md
import { beforeEach, describe, expect, test } from "bun:test";
import * as commerce from "./commerce";
import { handle } from "../api";
import { get, list, put } from "../core/db";
import { freshStore, GUEST_FORM, ORIGIN, randomIp } from "../testing/agent";
import { fake } from "../testing/fake-adyen";
import { sessionWebhook } from "../testing/session-webhook";

const SOCKS = "velune-rib-socks-oat-one-size"; // 1200 + 495 shipping, free from 10000
const CONTACT = { email: "wallet@example.com", ...GUEST_FORM };
const NO_PHONE = { email: "wallet@example.com", firstName: "Ada", lastName: "Lovelace" };
const ADDRESS = {
  name: "Ada Lovelace",
  street: "12 rue de la Roquette",
  postalCode: "75011",
  city: "Paris",
  country: "FR",
};
const PICKUP = { method: "pickup", placeId: "relay-roquette" } as const;

const call = async (path: string, body?: unknown) => {
  const response = await handle(
    new Request(`${ORIGIN}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": randomIp() },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
  return { status: response.status, body: await response.json() };
};
const checkoutOf = (id: string) => get<commerce.Checkout>("checkouts", id)!;
const recordOf = (id: string, attempt = 1) =>
  get<commerce.PaymentRecord>("payments", `${id}-s${attempt}`)!;
const holder = (id: string) => commerce.payingNow(checkoutOf(id))?.reference;
/** Everything stored about the checkout and its payments, byte for byte. */
const stored = (id: string) => JSON.stringify([checkoutOf(id), list("payments"), list("orders")]);

async function express(quantity = 1, delivery?: typeof PICKUP) {
  const made = commerce.createCheckout({ line_items: [{ item: { id: SOCKS }, quantity }] });
  const { id } = delivery ? commerce.setDelivery(made, delivery) : made;
  return wallets(id);
}
async function wallets(id: string) {
  const { body } = await call(`/api/checkouts/${id}/express-session`);
  const keyed = { sessionId: body.id as string, claimKey: body.claimKey as string };
  const post = (route: string, more: object) =>
    call(`/api/checkouts/${id}/${route}`, { ...keyed, ...more });
  return {
    id,
    keyed,
    claim: (more: object = {}) => post("express-contact", { ...CONTACT, ...more }),
    ask: (more: object = {}) => post("express-payable", { sessionData: "fake", ...more }),
    lightbox: (more: object = {}) => post("express-paypal", { paymentData: "pd", ...more }),
  };
}
const codeOf = ({ status, body }: { status: number; body: { code?: string } }) => [
  status,
  body.code,
];
const CHANGED = [409, "checkout_changed"];
const IN_PROGRESS = [409, "payment_in_progress"];
const PAYPAL = { wallet: "paypal" };

beforeEach(() => freshStore());

describe("the key of an express session", () => {
  test("no key, a wrong one or another session's: not found, Adyen not asked, nothing written", async () => {
    const other = await express();
    // One that could be claimed and asked for, and one whose PayPal order could take a delivery.
    const fresh = await express();
    const clicked = await express();
    expect((await clicked.ask(PAYPAL)).status).toBe(200);
    const asked = fake.payable.length;
    for (const { id, keyed } of [fresh, clicked]) {
      const before = stored(id);
      for (const claimKey of [undefined, "", "wrong", 7, other.keyed.claimKey])
        for (const [route, more] of [
          ["express-contact", CONTACT],
          ["express-contact", { ...CONTACT, ...PAYPAL }],
          ["express-payable", { sessionData: "fake" }],
          ["express-payable", { sessionData: "fake", ...PAYPAL }],
          ["express-paypal", { paymentData: "pd", method: "express" }],
          // The regular form's claim asks no key, so it names no express session.
          ["pay-intent", {}],
        ] as const) {
          const body = { ...more, sessionId: keyed.sessionId, claimKey };
          const refused = await call(`/api/checkouts/${id}/${route}`, body);
          expect([route, ...codeOf(refused)]).toEqual([route, 404, "not_found"]);
        }
      expect(stored(id)).toBe(before);
    }
    expect(fake.payable).toHaveLength(asked);
    expect(fake.paypalOrders).toHaveLength(0);
  });
});

describe("an update that gave the browser nothing", () => {
  const failures = [
    ["refused", () => Object.assign(fake, { payableFails: true })],
    ["lost before it took effect", () => Object.assign(fake, { lost: "before" })],
    ["lost after it took effect", () => Object.assign(fake, { lost: "after" })],
  ] as const;

  test.each(failures)(
    "%s: the checkout is free at once, for the form and the wallets",
    async (_n, fail) => {
      for (const next of ["session", "express-session"]) {
        const stopped = await express();
        await stopped.claim();
        expect(holder(stopped.id)).toBe(`${stopped.id}-s1`);
        fail();
        expect(codeOf(await stopped.ask())).toEqual([502, "session_failed"]);
        fake.payableFails = false;
        expect(holder(stopped.id)).toBeUndefined();
        expect(recordOf(stopped.id).payable).toEqual({ state: "failed", wallet: "sheet" });
        expect((await call(`/api/checkouts/${stopped.id}/${next}`)).status).toBe(200);
      }
    },
  );

  test.each(failures)("%s: its session claims nothing and asks nothing more", async (_n, fail) => {
    for (const asPayPal of [false, true]) {
      const stopped = await express();
      const wallet = asPayPal ? PAYPAL : {};
      if (!asPayPal) await stopped.claim();
      fail();
      expect((await stopped.ask(wallet)).status).toBe(502);
      fake.payableFails = false;
      const before = stored(stopped.id);
      const asked = fake.payable.length;
      for (const word of [{}, PAYPAL]) {
        expect(codeOf(await stopped.claim(word))).toEqual(CHANGED);
        expect(codeOf(await stopped.ask(word))).toEqual(CHANGED);
      }
      expect(codeOf(await stopped.lightbox())).toEqual(CHANGED);
      expect(stored(stopped.id)).toBe(before);
      expect(fake.payable).toHaveLength(asked);
    }
  });
});

describe("the checkout read again once Adyen has answered", () => {
  const expire = (id: string) => {
    const checkout = checkoutOf(id);
    const until = new Date(Date.now() - 1).toISOString();
    put("checkouts", id, { ...checkout, paying: { ...checkout.paying!, until } });
  };

  test("the hold ended and another payment took it: no data, and its hold stays", async () => {
    const stopped = await express();
    await stopped.claim();
    fake.settle = async () => {
      expire(stopped.id);
      const form = await call(`/api/checkouts/${stopped.id}/session`);
      const claimed = await call(`/api/checkouts/${stopped.id}/pay-intent`, {
        sessionId: form.body.id,
      });
      expect(claimed.status).toBe(200);
    };
    const kept = await stopped.ask();
    expect(codeOf(kept)).toEqual(IN_PROGRESS);
    expect(JSON.stringify(kept.body)).not.toContain("fake-payable");
    expect(holder(stopped.id)).toBe(`${stopped.id}-s2`);
    expect(recordOf(stopped.id).payable?.state).toBe("failed");
  });

  test("the hold ended and nothing took it, or a newer session began: no data either", async () => {
    const ended = await express();
    await ended.claim();
    fake.settle = async () => expire(ended.id);
    expect(codeOf(await ended.ask())).toEqual(CHANGED);
    const replaced = await express();
    fake.settle = () => wallets(replaced.id);
    expect(codeOf(await replaced.ask(PAYPAL))).toEqual(CHANGED);
    for (const { id } of [ended, replaced])
      expect(recordOf(id)).toMatchObject({ payable: { state: "failed" } });
  });

  test("asked again while Adyen has not answered: refused, and Adyen is asked once", async () => {
    const twice = await express();
    await twice.claim();
    let second: Awaited<ReturnType<typeof twice.ask>> | undefined;
    fake.settle = async () => {
      second = await twice.ask();
    };
    expect((await twice.ask()).body).toEqual({ sessionData: "fake-payable" });
    expect(codeOf(second!)).toEqual(IN_PROGRESS);
    expect(fake.payable).toHaveLength(1);
    expect(holder(twice.id)).toBe(`${twice.id}-s1`);
  });

  test("a PayPal order takes no delivery before its session is payable", async () => {
    const early = await express();
    let order: Awaited<ReturnType<typeof early.lightbox>> | undefined;
    fake.settle = async () => {
      order = await early.lightbox();
    };
    expect((await early.ask(PAYPAL)).status).toBe(200);
    expect(codeOf(order!)).toEqual(CHANGED);
    expect(fake.paypalOrders).toHaveLength(0);
    expect((await early.lightbox()).status).toBe(200);
  });

  test("a restart during the call: nothing more is asked, and the hold ends by itself", async () => {
    const cut = await express();
    await cut.claim();
    put("payments", `${cut.id}-s1`, {
      ...recordOf(cut.id),
      finalAmount: 1695,
      payable: { state: "asking", wallet: "sheet" },
    });
    expect(codeOf(await cut.ask())).toEqual(IN_PROGRESS);
    expect(fake.payable).toHaveLength(0);
    expect(holder(cut.id)).toBe(`${cut.id}-s1`);
    expire(cut.id);
    expect((await call(`/api/checkouts/${cut.id}/express-session`)).status).toBe(200);
  });
});

describe("Apple Pay and Google Pay ask while they hold the checkout", () => {
  test("without a claim Adyen is not asked, whatever wallet but PayPal the browser names", async () => {
    const { id, ask } = await express();
    const before = stored(id);
    for (const wallet of [undefined, "googlepay", "applepay", "PayPal", ["paypal"]])
      expect(codeOf(await ask({ wallet }))).toEqual(CHANGED);
    expect(stored(id)).toBe(before);
    expect(fake.payable).toHaveLength(0);
  });
});

describe("a session bound to PayPal", () => {
  const pays = (sessionId: string, method: string, amount: number) =>
    sessionWebhook(sessionId, "PSP", { amount, method });

  test.each([
    ["at a pickup point", 1, PICKUP, 1200],
    ["with a free delivery", 9, undefined, 10800],
    ["with a paid delivery", 1, undefined, 1695],
  ] as const)(
    "its order is placed %s, for a webhook that names PayPal",
    async (_n, quantity, delivery, total) => {
      const paid = await express(quantity, delivery);
      expect((await paid.ask(PAYPAL)).status).toBe(200);
      if (!delivery) expect((await paid.lightbox()).status).toBe(200);
      const claim = await paid.claim({ ...PAYPAL, address: ADDRESS, phone: "" });
      expect(claim.status).toBe(200);
      expect(pays(paid.keyed.sessionId, "paypal", total)).toBe("order placed from webhook");
      expect(list<commerce.Order>("orders")).toEqual([
        expect.objectContaining({ checkoutId: paid.id, total, pspReference: "PSP" }),
      ]);
    },
  );

  test("paid by another method it places no order, and waits for a person with its own reason", async () => {
    for (const method of ["visa", "googlepay", "paypal_other", undefined]) {
      freshStore();
      const bound = await express(1, PICKUP);
      await bound.ask(PAYPAL);
      await bound.claim(PAYPAL);
      const { sessionId } = bound.keyed;
      const reference = `${bound.id}-s1`;
      commerce.applyNotification({
        eventCode: "AUTHORISATION",
        success: "true",
        merchantReference: reference,
        pspReference: "PSP",
        paymentMethod: method,
        amount: { value: 1200, currency: "EUR" },
      });
      expect(list("orders")).toHaveLength(0);
      const held = checkoutOf(bound.id);
      expect(held.phase).toBe("complete_in_progress");
      expect(held.lastMessage?.code).toBe("amount_mismatch");
      expect(held.lastMessage?.content).toContain("prepared for PayPal and made by another method");
      // Nothing turns it into an order by itself.
      pays(sessionId, "paypal", 1200);
      expect(list("orders")).toHaveLength(0);
    }
  });

  test("another wallet's claim, or PayPal's on a session it never asked for, writes nothing", async () => {
    const bound = await express(1, PICKUP);
    await bound.ask(PAYPAL);
    const unbound = await express(1, PICKUP);
    for (const [{ id, claim }, wallet] of [
      [bound, {}],
      [bound, { wallet: "googlepay" }],
      [unbound, PAYPAL],
    ] as const) {
      const before = stored(id);
      expect(codeOf(await claim(wallet))).toEqual(CHANGED);
      expect(stored(id)).toBe(before);
    }
    // Apple Pay's and Google Pay's own sessions take any method's webhook, as before.
    await unbound.claim();
    await unbound.ask();
    pays(unbound.keyed.sessionId, "visa", 1200);
    expect(list("orders")).toHaveLength(1);
  });
});

describe("a payment recorded before its wallet was kept", () => {
  const asBefore = (id: string, more: Partial<commerce.PaymentRecord> = {}) => {
    const { payable: _, ...record } = recordOf(id);
    put("payments", record.id, { ...record, ...more });
  };

  test("with a final amount it counts as payable: it goes on, whichever wallet says so", async () => {
    for (const wallet of [{}, PAYPAL]) {
      const old = await express(1, PICKUP);
      asBefore(old.id, { finalAmount: 1200 });
      const phone = wallet === PAYPAL ? NO_PHONE : CONTACT;
      expect((await old.claim({ ...phone, ...wallet })).status).toBe(200);
      expect((await old.ask({ ...wallet, sessionData: "had" })).body).toEqual({
        sessionData: "had",
      });
      // Nothing releases its hold, and no wallet is compared with the webhook's.
      expect(holder(old.id)).toBe(`${old.id}-s1`);
      sessionWebhook(old.keyed.sessionId, `PSP-${old.id}`, { amount: 1200, method: "visa" });
      expect(checkoutOf(old.id).orderId).toBeDefined();
    }
    expect(fake.payable).toHaveLength(0);
  });

  test("without one it was never asked for: it asks as any session does", async () => {
    const old = await express();
    asBefore(old.id);
    await old.claim();
    expect((await old.ask()).body).toEqual({ sessionData: "fake-payable" });
    expect(recordOf(old.id).payable).toEqual({ state: "given", wallet: "sheet" });
  });
});
