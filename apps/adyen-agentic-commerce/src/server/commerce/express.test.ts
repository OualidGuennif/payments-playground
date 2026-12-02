// Express checkout (owner, 2026-12-02): a session for the three wallets that may start without
// the buyer's email, the contact the wallet shares, and no order without it.
// Spec: knowledge/components/adyen-agentic-commerce.md
import { beforeEach, describe, expect, test } from "bun:test";
import * as commerce from "./commerce";
import { handle } from "../api";
import { list, put } from "../core/db";
import { freshStore, GUEST, GUEST_FORM, ORIGIN, randomIp, signUpCustomer } from "../testing/agent";
import { fake } from "../testing/fake-adyen";

const SOCKS = "velune-rib-socks-oat-one-size"; // 1200 + 495 shipping
const SOLD_OUT = "velune-weekender-navy-one-size";
const items = (id = SOCKS) => [{ item: { id }, quantity: 1 }];
const reload = (id: string) => commerce.loadCheckout(id, "browser");
const call = async (path: string, body?: unknown, cookie?: string) => {
  const response = await handle(
    new Request(`${ORIGIN}${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": randomIp(),
        ...(cookie ? { cookie } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
  return { status: response.status, body: await response.json() };
};
const authorised = (pspReference: string) => {
  fake.session = { status: "completed", payments: [{ resultCode: "Authorised", pspReference }] };
};
const CONTACT = { email: "wallet@example.com", ...GUEST_FORM };

beforeEach(() => freshStore());

describe("express checkout", () => {
  test("a session starts without an email, for the three wallets alone", async () => {
    const checkout = commerce.createCheckout({ line_items: items() });
    // The full form still waits for the email; the express one does not.
    expect((await call(`/api/checkouts/${checkout.id}/session`)).status).toBe(409);
    const session = await call(`/api/checkouts/${checkout.id}/express-session`);
    expect(session.status).toBe(200);
    expect(session.body).toMatchObject({ amount: 1695, needsContact: true });
    expect(fake.sessions.at(-1)).toMatchObject({ express: true, shopperEmail: undefined });
    expect(list<commerce.PaymentRecord>("payments").at(-1)?.express).toBe(true);
  });

  test("anything else missing still refuses an express session", async () => {
    const empty = commerce.createCheckout({ line_items: items(SOLD_OUT) });
    const refused = await call(`/api/checkouts/${empty.id}/express-session`);
    expect([refused.status, refused.body.code]).toEqual([409, "checkout_not_payable"]);
    expect(fake.sessions).toHaveLength(0);
  });

  test("the wallet's contact is taken for its own express session only, and checked", async () => {
    const checkout = commerce.createCheckout({ line_items: items() });
    const path = `/api/checkouts/${checkout.id}/express-contact`;
    const session = await commerce.startShopperSession(checkout, undefined, { express: true });
    const full = commerce.createCheckout({ line_items: items(), buyer: GUEST });
    const other = await commerce.startShopperSession(full);
    for (const [body, status, code] of [
      [{ ...CONTACT }, 404, "not_found"],
      [{ ...CONTACT, sessionId: "CS_unknown" }, 404, "not_found"],
      // A session of the full form, or of another checkout, shares no contact here.
      [{ ...CONTACT, sessionId: other.id }, 404, "not_found"],
      [{ ...CONTACT, sessionId: session.id, email: "not an email" }, 400, "invalid_email"],
      [{ ...CONTACT, sessionId: session.id, phone: "" }, 400, "invalid_buyer_details"],
      [{ ...CONTACT, sessionId: session.id, lastName: undefined }, 400, "invalid_buyer_details"],
    ] as const) {
      const refused = await call(path, body);
      expect([refused.status, refused.body.code]).toEqual([status, code]);
    }
    expect(reload(checkout.id).buyer).toBeUndefined();
    // The wallet shares it while its payment holds the checkout: the hold does not refuse it.
    commerce.claimWebPayment(checkout.id, session.id);
    const set = await call(path, { ...CONTACT, sessionId: session.id });
    expect(set).toEqual({ status: 200, body: { ok: true } });
    expect(reload(checkout.id).buyer).toEqual({
      email: "wallet@example.com",
      first_name: "Ada",
      last_name: "Lovelace",
      phone_number: "+33612345678",
    });
    // Given once: a second wallet answer never replaces it.
    await call(path, { ...CONTACT, sessionId: session.id, email: "other@example.com" });
    expect(reload(checkout.id).buyer?.email).toBe("wallet@example.com");
  });

  test("a session a newer one replaced shares no contact", async () => {
    const checkout = commerce.createCheckout({ line_items: items() });
    const old = await commerce.startShopperSession(checkout, undefined, { express: true });
    // The bag was priced again: the wallets were drawn on a new session.
    await commerce.startShopperSession(reload(checkout.id), undefined, { express: true });
    const stale = await call(`/api/checkouts/${checkout.id}/express-contact`, {
      ...CONTACT,
      sessionId: old.id,
    });
    expect([stale.status, stale.body.code]).toEqual([409, "checkout_changed"]);
    expect(reload(checkout.id).buyer).toBeUndefined();
  });

  test("a wallet that stopped before paying frees the checkout it claimed", async () => {
    const checkout = commerce.createCheckout({ line_items: items(), buyer: GUEST });
    const path = `/api/checkouts/${checkout.id}/express-release`;
    const session = await commerce.startShopperSession(checkout, undefined, { express: true });
    const other = commerce.createCheckout({ line_items: items(), buyer: GUEST });
    const form = await commerce.startShopperSession(other);
    // Nothing is held yet: the answer is the same, and nothing changes.
    expect(await call(path, { sessionId: session.id })).toEqual({
      status: 200,
      body: { ok: true },
    });
    commerce.claimWebPayment(checkout.id, session.id);
    // PayPal claims before its sheet opens: until it lets go, the checkout page is refused.
    const blocked = await call(`/api/checkouts/${checkout.id}/session`);
    expect([blocked.status, blocked.body.code]).toEqual([409, "payment_in_progress"]);
    // Only an express session of this checkout lets go.
    for (const body of [{}, { sessionId: "CS_unknown" }, { sessionId: form.id }]) {
      const refused = await call(path, body);
      expect([refused.status, refused.body.code]).toEqual([404, "not_found"]);
    }
    expect(reload(checkout.id).paying).toBeDefined();
    expect(await call(path, { sessionId: session.id })).toEqual({
      status: 200,
      body: { ok: true },
    });
    expect(reload(checkout.id).paying).toBeUndefined();
    expect((await call(`/api/checkouts/${checkout.id}/session`)).status).toBe(200);
  });

  test("a payment Adyen answered as paid or pending keeps its hold, whatever the browser says", async () => {
    for (const resultCode of ["paymentPending", "Authorised"]) {
      const checkout = commerce.createCheckout({ line_items: items(), buyer: GUEST });
      const session = await commerce.startShopperSession(checkout, undefined, { express: true });
      commerce.claimWebPayment(checkout.id, session.id);
      const record = list<commerce.PaymentRecord>("payments").find(
        (p) => p.sessionId === session.id,
      );
      if (!record) throw new Error("no payment record");
      put("payments", record.id, { ...record, resultCode });
      const answer = await call(`/api/checkouts/${checkout.id}/express-release`, {
        sessionId: session.id,
      });
      expect(answer.status).toBe(200);
      expect(reload(checkout.id).paying?.reference).toBe(record.reference);
    }
  });

  test("an authorised express payment with the wallet's contact places the guest's order", async () => {
    const checkout = commerce.createCheckout({ line_items: items() });
    const session = await commerce.startShopperSession(checkout, undefined, { express: true });
    commerce.claimWebPayment(checkout.id, session.id);
    commerce.setExpressContact(reload(checkout.id), session.id, CONTACT);
    authorised("PSPEXPRESS");
    await commerce.finishShopperSession(reload(checkout.id), session.id, "r");
    const [order] = list<commerce.Order>("orders");
    expect(order).toMatchObject({
      pspReference: "PSPEXPRESS",
      paidBy: "shopper",
      total: 1695,
      buyer: { email: "wallet@example.com", first_name: "Ada", phone_number: "+33612345678" },
    });
    expect(commerce.guestByEmail("wallet@example.com")).toMatchObject({ last_name: "Lovelace" });
  });

  test("an authorised express payment that came without contact places no order and is held", async () => {
    const checkout = commerce.createCheckout({ line_items: items() });
    const session = await commerce.startShopperSession(checkout, undefined, { express: true });
    commerce.claimWebPayment(checkout.id, session.id);
    authorised("PSPNOCONTACT");
    await commerce.finishShopperSession(reload(checkout.id), session.id, "r");
    expect(list("orders")).toHaveLength(0);
    const held = reload(checkout.id);
    expect(held.phase).toBe("complete_in_progress");
    expect(held.lastMessage?.code).toBe("amount_mismatch");
    expect(held.lastMessage?.content).toContain("without the buyer's email, name and phone");
    // The contact arriving late does not turn the held payment into an order by itself.
    const late = await call(`/api/checkouts/${checkout.id}/express-contact`, {
      ...CONTACT,
      sessionId: session.id,
    });
    expect([late.status, late.body.code]).toEqual([409, "checkout_not_payable"]);
    expect(list("orders")).toHaveLength(0);
  });

  test("an account's express payment needs no contact from the wallet", async () => {
    const { cookie, email } = await signUpCustomer();
    const made = await call(
      "/api/checkouts",
      { lines: [{ variantId: SOCKS, quantity: 1 }] },
      cookie,
    );
    const session = await call(`/api/checkouts/${made.body.id}/express-session`, undefined, cookie);
    expect(session.body.needsContact).toBe(false);
    expect(fake.sessions.at(-1)?.shopperEmail).toBe(email);
    commerce.claimWebPayment(made.body.id, session.body.id);
    authorised("PSPACCOUNT");
    await commerce.finishShopperSession(reload(made.body.id), session.body.id, "r");
    expect(list<commerce.Order>("orders")).toEqual([
      expect.objectContaining({
        pspReference: "PSPACCOUNT",
        buyer: expect.objectContaining({ email }),
      }),
    ]);
  });
});
