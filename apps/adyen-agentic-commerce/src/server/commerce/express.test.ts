// Express checkout (owner, 2026-12-02): a session for the three wallets that may start without
// the buyer's email, the contact the wallet shares, and no order without it.
// Spec: knowledge/components/adyen-agentic-commerce.md
import { beforeEach, describe, expect, test } from "bun:test";
import * as commerce from "./commerce";
import { handle } from "../api";
import { ordersPage, paymentsPage } from "../back-office/back-office";
import { list } from "../core/db";
import { recentTrace } from "../core/trace";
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
const ADDRESS = {
  name: "Ada Lovelace",
  street: "12 rue de la Roquette",
  postalCode: "75011",
  city: "Paris",
  country: "FR",
};
const record = (checkoutId: string) =>
  list<commerce.PaymentRecord>("payments").find((p) => p.checkoutId === checkoutId);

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

  test("the wallet's contact comes with the claim, for its own express session only, and checked", async () => {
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
    // A refused contact claimed nothing and saved nothing.
    expect(reload(checkout.id).buyer).toBeUndefined();
    expect(reload(checkout.id).paying).toBeUndefined();
    const set = await call(path, { ...CONTACT, sessionId: session.id });
    expect([set.status, set.body.held]).toEqual([200, true]);
    const held = reload(checkout.id);
    expect(held.paying?.reference).toBe(`${checkout.id}-s1`);
    expect(held.buyer).toEqual({
      email: "wallet@example.com",
      first_name: "Ada",
      last_name: "Lovelace",
      phone_number: "+33612345678",
    });
    // Given once: a second wallet answer never replaces it.
    await call(path, { ...CONTACT, sessionId: session.id, email: "other@example.com" });
    expect(reload(checkout.id).buyer?.email).toBe("wallet@example.com");
  });

  test("a claim the store refuses saves no contact", async () => {
    const path = (id: string) => `/api/checkouts/${id}/express-contact`;
    // A session a newer one replaced: the wallets were drawn again since.
    const replaced = commerce.createCheckout({ line_items: items() });
    const old = await commerce.startShopperSession(replaced, undefined, { express: true });
    await commerce.startShopperSession(reload(replaced.id), undefined, { express: true });
    // A bag that changed under the wallet: the session's price is no longer the bag's.
    const changed = commerce.createCheckout({ line_items: items() });
    const priced = await commerce.startShopperSession(changed, undefined, { express: true });
    commerce.updateCheckout(reload(changed.id), {
      line_items: [{ item: { id: SOCKS }, quantity: 2 }],
    });
    for (const [id, sessionId] of [
      [replaced.id, old.id],
      [changed.id, priced.id],
    ] as const) {
      const refused = await call(path(id), { ...CONTACT, sessionId });
      expect([refused.status, refused.body.code]).toEqual([409, "checkout_changed"]);
      expect(reload(id).buyer).toBeUndefined();
      expect(reload(id).paying).toBeUndefined();
    }
  });

  test("a wallet that stops before it authorises holds nothing: the checkout page starts at once", async () => {
    const checkout = commerce.createCheckout({ line_items: items(), buyer: GUEST });
    // PayPal's sheet opens on this session; the shopper closes it, or PayPal shares no phone.
    const session = await commerce.startShopperSession(checkout, undefined, { express: true });
    expect(reload(checkout.id).paying).toBeUndefined();
    expect((await call(`/api/checkouts/${checkout.id}/session`)).status).toBe(200);
    // Only an authorised wallet claims, and then the checkout waits for its payment.
    const again = await commerce.startShopperSession(reload(checkout.id), undefined, {
      express: true,
    });
    expect(session.id).not.toBe(again.id);
    const claim = await call(`/api/checkouts/${checkout.id}/express-contact`, {
      sessionId: again.id,
    });
    expect([claim.status, claim.body.held]).toEqual([200, true]);
    const blocked = await call(`/api/checkouts/${checkout.id}/session`);
    expect([blocked.status, blocked.body.code]).toEqual([409, "payment_in_progress"]);
  });

  test("an authorised express payment with the wallet's contact places the guest's order", async () => {
    const checkout = commerce.createCheckout({ line_items: items() });
    const session = await commerce.startShopperSession(checkout, undefined, { express: true });
    commerce.claimExpressPayment(checkout.id, session.id, CONTACT);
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
    // A browser that skipped the wallet's step and claimed as the full form does.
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

  test("Apple Pay's delivery address comes with the claim, checked, and ships the order it pays", async () => {
    const checkout = commerce.createCheckout({ line_items: items() });
    const path = `/api/checkouts/${checkout.id}/express-contact`;
    const session = await call(`/api/checkouts/${checkout.id}/express-session`);
    expect(session.body.needsAddress).toBe(true);
    const sessionId = session.body.id;
    for (const address of [
      "12 rue de la Roquette",
      [ADDRESS],
      { ...ADDRESS, country: "BE" },
      { ...ADDRESS, country: "fr" },
      { ...ADDRESS, postalCode: "7501" },
      { ...ADDRESS, postalCode: 75011 },
      { ...ADDRESS, street: " " },
      { ...ADDRESS, street: "<b>12 rue</b>" },
      { ...ADDRESS, street: "x".repeat(101) },
      { ...ADDRESS, city: "x".repeat(61) },
      { ...ADDRESS, name: undefined },
    ]) {
      const refused = await call(path, { ...CONTACT, sessionId, address });
      expect([refused.status, refused.body.code]).toEqual([400, "invalid_delivery_address"]);
    }
    // A refused address claimed nothing and saved nothing, the contact included.
    expect(reload(checkout.id).paying).toBeUndefined();
    expect(reload(checkout.id).buyer).toBeUndefined();
    expect(record(checkout.id)?.shipTo).toBeUndefined();
    const claim = await call(path, {
      ...CONTACT,
      sessionId,
      address: { ...ADDRESS, street: "  12  rue de la Roquette ", door: "dropped" },
    });
    expect([claim.status, claim.body.held]).toEqual([200, true]);
    // On the payment that brought it, never on the checkout another payment may still pay.
    expect(record(checkout.id)?.shipTo).toEqual(ADDRESS);
    expect(reload(checkout.id)).not.toHaveProperty("shipTo");
    authorised("PSPADDRESS");
    await commerce.finishShopperSession(reload(checkout.id), sessionId, "r");
    expect(list<commerce.Order>("orders")[0]).toMatchObject({
      pspReference: "PSPADDRESS",
      shipTo: ADDRESS,
    });
  });

  test("an address is kept for no refused claim, no pickup point and no later wallet without one", async () => {
    const path = (id: string) => `/api/checkouts/${id}/express-contact`;
    // A bag that changed under the wallet: the claim is refused, the address goes with it.
    const changed = commerce.createCheckout({ line_items: items() });
    const priced = await commerce.startShopperSession(changed, undefined, { express: true });
    commerce.updateCheckout(reload(changed.id), {
      line_items: [{ item: { id: SOCKS }, quantity: 2 }],
    });
    const refused = await call(path(changed.id), {
      ...CONTACT,
      sessionId: priced.id,
      address: ADDRESS,
    });
    expect(refused.body.code).toBe("checkout_changed");
    expect(record(changed.id)?.shipTo).toBeUndefined();
    // A pickup point is its own address: the sheet is not asked for one, and one sent is dropped.
    const pickup = commerce.setDelivery(commerce.createCheckout({ line_items: items() }), {
      method: "pickup",
      placeId: "relay-roquette",
    });
    const collect = await call(`/api/checkouts/${pickup.id}/express-session`);
    expect(collect.body).toMatchObject({ amount: 1200, needsAddress: false });
    await call(path(pickup.id), { ...CONTACT, sessionId: collect.body.id, address: ADDRESS });
    expect(reload(pickup.id).paying).toBeDefined();
    expect(record(pickup.id)?.shipTo).toBeUndefined();
    // Apple Pay gave an address and was refused by the bank; Google Pay then pays on the same
    // session and gives none: the order goes to the checkout's own place.
    const twice = commerce.createCheckout({ line_items: items() });
    const session = await commerce.startShopperSession(twice, undefined, { express: true });
    await call(path(twice.id), { ...CONTACT, sessionId: session.id, address: ADDRESS });
    expect(record(twice.id)?.shipTo).toEqual(ADDRESS);
    await call(path(twice.id), { ...CONTACT, sessionId: session.id });
    expect(record(twice.id)?.shipTo).toBeUndefined();
    authorised("PSPNOADDRESS");
    await commerce.finishShopperSession(reload(twice.id), session.id, "r");
    const order = list<commerce.Order>("orders").find((o) => o.checkoutId === twice.id);
    expect(order?.pspReference).toBe("PSPNOADDRESS");
    expect(order?.shipTo).toBeUndefined();
  });

  test("a delivery that moved between an address and a pickup point at the same price refuses the claim", async () => {
    // Nine pairs reach free standard delivery: a pickup point costs the same, so the price holds.
    const lines = [{ item: { id: SOCKS }, quantity: 9 }];
    const path = (id: string) => `/api/checkouts/${id}/express-contact`;
    const moves = [
      [
        { method: "pickup", placeId: "relay-roquette" },
        { method: "standard", placeId: "home" },
      ],
      [
        { method: "standard", placeId: "home" },
        { method: "pickup", placeId: "relay-roquette" },
      ],
    ] as const;
    for (const [before, after] of moves) {
      const checkout = commerce.setDelivery(commerce.createCheckout({ line_items: lines }), before);
      const session = await call(`/api/checkouts/${checkout.id}/express-session`);
      expect(session.body).toMatchObject({
        amount: 10800,
        needsAddress: before.method !== "pickup",
      });
      commerce.setDelivery(reload(checkout.id), after);
      // The sheet asked for the address the old delivery needed, not the new one's.
      const address = before.method === "pickup" ? undefined : ADDRESS;
      const refused = await call(path(checkout.id), {
        ...CONTACT,
        sessionId: session.body.id,
        address,
      });
      expect([refused.status, refused.body.code]).toEqual([409, "checkout_changed"]);
      expect(reload(checkout.id).paying).toBeUndefined();
      expect(reload(checkout.id).buyer).toBeUndefined();
      expect(record(checkout.id)?.shipTo).toBeUndefined();
      // The wallets drawn again get a session that asks what the new delivery needs.
      const again = await call(`/api/checkouts/${checkout.id}/express-session`);
      expect(again.body.needsAddress).toBe(after.method !== "pickup");
    }
    // Another address of the same kind at the same price still pays on the open session.
    const kept = commerce.createCheckout({ line_items: lines });
    const open = await commerce.startShopperSession(kept, undefined, { express: true });
    commerce.setDelivery(reload(kept.id), { method: "standard", placeId: "office" });
    const claim = await call(path(kept.id), { ...CONTACT, sessionId: open.id, address: ADDRESS });
    expect([claim.status, claim.body.held]).toEqual([200, true]);
    expect(record(kept.id)).toMatchObject({ delivery: { placeId: "office" }, shipTo: ADDRESS });
  });

  test("a shared screen never shows the address's street or the recipient's name", async () => {
    const checkout = commerce.createCheckout({ line_items: items() });
    const session = await commerce.startShopperSession(checkout, undefined, { express: true });
    await call(`/api/checkouts/${checkout.id}/express-contact`, {
      ...CONTACT,
      sessionId: session.id,
      address: ADDRESS,
    });
    authorised("PSPMASKED");
    await commerce.finishShopperSession(reload(checkout.id), session.id, "r");
    const masked = { ...ADDRESS, name: "A•••", street: "•••" };
    expect(ordersPage(1).items[0]?.shipTo).toEqual(masked);
    expect(paymentsPage(1).items[0]?.shipTo).toEqual(masked);
    // The trace is checked as stored, before the Back Office masks anything.
    const shown = JSON.stringify([ordersPage(1), paymentsPage(1), recentTrace()]);
    expect(shown).not.toContain("Roquette");
    expect(shown).not.toContain("Lovelace");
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
    // Whoever holds the link may pay it, signed in or not; no contact is asked or written.
    const claim = await call(`/api/checkouts/${made.body.id}/express-contact`, {
      ...CONTACT,
      sessionId: session.body.id,
    });
    expect([claim.status, claim.body.held]).toEqual([200, true]);
    expect(reload(made.body.id).buyer?.email).not.toBe(CONTACT.email);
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
