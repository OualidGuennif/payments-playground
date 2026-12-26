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
import { sessionWebhook } from "../testing/session-webhook";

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
    const { claimKey } = session;
    const elsewhere = commerce.createCheckout({ line_items: items() });
    const another = await commerce.startShopperSession(elsewhere, undefined, { express: true });
    expect(claimKey).toBeString();
    // Nothing stored or traced carries the key itself, only its hash.
    expect(JSON.stringify(list("payments"))).not.toContain(claimKey!);
    expect(JSON.stringify(recentTrace(1000))).not.toContain(claimKey!);
    for (const [body, status, code] of [
      [{ ...CONTACT }, 404, "not_found"],
      // The session's id alone, which a link holder can learn, claims nothing (F22).
      [{ ...CONTACT, sessionId: session.id }, 404, "not_found"],
      [{ ...CONTACT, sessionId: session.id, claimKey: "x" }, 404, "not_found"],
      [{ ...CONTACT, sessionId: session.id, claimKey: another.claimKey }, 404, "not_found"],
      [{ ...CONTACT, sessionId: session.id, claimKey: 7 }, 404, "not_found"],
      [{ ...CONTACT, sessionId: "CS_unknown" }, 404, "not_found"],
      // A session of the full form, or of another checkout, shares no contact here.
      [{ ...CONTACT, sessionId: other.id }, 404, "not_found"],
      [
        { ...CONTACT, sessionId: session.id, claimKey, email: "not an email" },
        400,
        "invalid_email",
      ],
      [{ ...CONTACT, sessionId: session.id, claimKey, phone: "" }, 400, "invalid_buyer_details"],
      [
        { ...CONTACT, sessionId: session.id, claimKey, lastName: undefined },
        400,
        "invalid_buyer_details",
      ],
    ] as const) {
      const refused = await call(path, body);
      expect([refused.status, refused.body.code]).toEqual([status, code]);
    }
    // A refused contact claimed nothing and saved nothing.
    expect(reload(checkout.id).buyer).toBeUndefined();
    expect(reload(checkout.id).paying).toBeUndefined();
    const set = await call(path, { ...CONTACT, sessionId: session.id, claimKey: session.claimKey });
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
    await call(path, {
      ...CONTACT,
      sessionId: session.id,
      claimKey: session.claimKey,
      email: "other@example.com",
    });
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
    for (const [id, { id: sessionId, claimKey }] of [
      [replaced.id, old],
      [changed.id, priced],
    ] as const) {
      const refused = await call(path(id), { ...CONTACT, sessionId, claimKey });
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
      claimKey: again.claimKey,
    });
    expect([claim.status, claim.body.held]).toEqual([200, true]);
    const blocked = await call(`/api/checkouts/${checkout.id}/session`);
    expect([blocked.status, blocked.body.code]).toEqual([409, "payment_in_progress"]);
  });

  test("an authorised express payment with the wallet's contact places the guest's order", async () => {
    const checkout = commerce.createCheckout({ line_items: items() });
    const session = await commerce.startShopperSession(checkout, undefined, { express: true });
    commerce.claimExpressPayment(checkout.id, session.id, {
      ...CONTACT,
      claimKey: session.claimKey,
    });
    sessionWebhook(session.id, "PSPEXPRESS");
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
    sessionWebhook(session.id, "PSPNOCONTACT");
    expect(list("orders")).toHaveLength(0);
    const held = reload(checkout.id);
    expect(held.phase).toBe("complete_in_progress");
    expect(held.lastMessage?.code).toBe("amount_mismatch");
    expect(held.lastMessage?.content).toContain("without the buyer's email, name and phone");
    // The contact arriving late does not turn the held payment into an order by itself.
    const late = await call(`/api/checkouts/${checkout.id}/express-contact`, {
      ...CONTACT,
      sessionId: session.id,
      claimKey: session.claimKey,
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
    const claimKey = session.body.claimKey;
    for (const address of [
      "12 rue de la Roquette",
      [ADDRESS],
      { ...ADDRESS, country: "US" },
      { ...ADDRESS, country: "fr" },
      { ...ADDRESS, country: "DE", postalCode: "8" },
      { ...ADDRESS, country: "GB", postalCode: "N1C<4AG" },
      { ...ADDRESS, postalCode: "7501" },
      { ...ADDRESS, postalCode: 75011 },
      { ...ADDRESS, street: " " },
      { ...ADDRESS, street: "<b>12 rue</b>" },
      { ...ADDRESS, street: "x".repeat(101) },
      { ...ADDRESS, city: "x".repeat(61) },
      { ...ADDRESS, name: undefined },
    ]) {
      const refused = await call(path, { ...CONTACT, sessionId, claimKey, address });
      expect([refused.status, refused.body.code]).toEqual([400, "invalid_delivery_address"]);
    }
    // A refused address claimed nothing and saved nothing, the contact included.
    expect(reload(checkout.id).paying).toBeUndefined();
    expect(reload(checkout.id).buyer).toBeUndefined();
    expect(record(checkout.id)?.shipTo).toBeUndefined();
    const claim = await call(path, {
      ...CONTACT,
      sessionId,
      claimKey,
      address: { ...ADDRESS, street: "  12  rue de la Roquette ", door: "dropped" },
    });
    expect([claim.status, claim.body.held]).toEqual([200, true]);
    // On the payment that brought it, never on the checkout another payment may still pay.
    expect(record(checkout.id)?.shipTo).toEqual(ADDRESS);
    expect(reload(checkout.id)).not.toHaveProperty("shipTo");
    sessionWebhook(sessionId, "PSPADDRESS");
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
      claimKey: priced.claimKey,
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
    await call(path(pickup.id), {
      ...CONTACT,
      sessionId: collect.body.id,
      claimKey: collect.body.claimKey,
      address: ADDRESS,
    });
    expect(reload(pickup.id).paying).toBeDefined();
    expect(record(pickup.id)?.shipTo).toBeUndefined();
    // Apple Pay gave an address and was refused by the bank; Google Pay then pays on the same
    // session and gives none: the order goes to the checkout's own place.
    const twice = commerce.createCheckout({ line_items: items() });
    const session = await commerce.startShopperSession(twice, undefined, { express: true });
    await call(path(twice.id), {
      ...CONTACT,
      sessionId: session.id,
      claimKey: session.claimKey,
      address: ADDRESS,
    });
    expect(record(twice.id)?.shipTo).toEqual(ADDRESS);
    await call(path(twice.id), { ...CONTACT, sessionId: session.id, claimKey: session.claimKey });
    expect(record(twice.id)?.shipTo).toBeUndefined();
    sessionWebhook(session.id, "PSPNOADDRESS");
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
        claimKey: session.body.claimKey,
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
    const claim = await call(path(kept.id), {
      ...CONTACT,
      sessionId: open.id,
      claimKey: open.claimKey,
      address: ADDRESS,
    });
    expect([claim.status, claim.body.held]).toEqual([200, true]);
    expect(record(kept.id)).toMatchObject({ delivery: { placeId: "office" }, shipTo: ADDRESS });
  });

  test("a shared screen never shows the address's street or the recipient's name", async () => {
    const checkout = commerce.createCheckout({ line_items: items() });
    const session = await commerce.startShopperSession(checkout, undefined, { express: true });
    await call(`/api/checkouts/${checkout.id}/express-contact`, {
      ...CONTACT,
      sessionId: session.id,
      claimKey: session.claimKey,
      address: ADDRESS,
    });
    sessionWebhook(session.id, "PSPMASKED");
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
      claimKey: session.body.claimKey,
    });
    expect([claim.status, claim.body.held]).toEqual([200, true]);
    expect(reload(made.body.id).buyer?.email).not.toBe(CONTACT.email);
    sessionWebhook(session.body.id, "PSPACCOUNT");
    expect(list<commerce.Order>("orders")).toEqual([
      expect.objectContaining({
        pspReference: "PSPACCOUNT",
        buyer: expect.objectContaining({ email }),
      }),
    ]);
  });
});

// Google Pay's sheet (owner, 2026-12-03): the shopper chooses standard or express in it, so the
// session starts not payable and the store gives it its final amount once.
describe("express checkout: the delivery chosen in the wallet's sheet", () => {
  const contact = (id: string) => `/api/checkouts/${id}/express-contact`;
  const payable = (id: string) => `/api/checkouts/${id}/express-payable`;
  const express = async (checkout = commerce.createCheckout({ line_items: items() })) => ({
    checkout,
    session: await commerce.startShopperSession(checkout, undefined, { express: true }),
  });

  test("the session answer offers standard and express at the store's prices, when the order ships", async () => {
    const checkout = commerce.createCheckout({ line_items: items() });
    const session = await call(`/api/checkouts/${checkout.id}/express-session`);
    expect(session.body.delivery).toEqual({
      method: "standard",
      subtotal: 1200,
      discount: 0,
      options: [
        { id: "standard", fee: 495, total: 1695 },
        { id: "express", fee: 995, total: 2195 },
      ],
    });
    // A pickup point asks no address and offers no choice; the full form's session neither.
    commerce.setDelivery(reload(checkout.id), { method: "pickup", placeId: "relay-daumesnil" });
    const pickup = await call(`/api/checkouts/${checkout.id}/express-session`);
    expect([pickup.body.needsAddress, pickup.body.delivery]).toEqual([false, undefined]);
    const full = commerce.createCheckout({ line_items: items(), buyer: GUEST });
    expect((await call(`/api/checkouts/${full.id}/session`)).body.delivery).toBeUndefined();
  });

  test("the choice becomes the checkout's method and the payment's amount, and the order ships by it", async () => {
    const { checkout, session } = await express();
    const claim = await call(contact(checkout.id), {
      ...CONTACT,
      sessionId: session.id,
      claimKey: session.claimKey,
      address: ADDRESS,
      delivery: "express",
    });
    expect([claim.status, claim.body.held]).toEqual([200, true]);
    expect(reload(checkout.id).delivery).toMatchObject({ method: "express" });
    expect(record(checkout.id)).toMatchObject({ amount: 2195, delivery: { method: "express" } });
    // The session becomes payable at that amount, whatever the browser adds to its request.
    const made = await call(payable(checkout.id), {
      sessionId: session.id,
      sessionData: "fake",
      amount: 1,
    });
    expect([made.status, made.body]).toEqual([200, { sessionData: "fake-payable" }]);
    expect(fake.payable).toEqual([{ sessionId: session.id, amount: 2195 }]);
    sessionWebhook(session.id, "PSPEXPRESS", { amount: 2195 });
    expect(list<commerce.Order>("orders")).toEqual([
      expect.objectContaining({
        pspReference: "PSPEXPRESS",
        delivery: expect.objectContaining({ method: "express" }),
        shipTo: ADDRESS,
      }),
    ]);
    // The session data is no part of the trace.
    expect(JSON.stringify(recentTrace())).not.toContain("fake-payable");
  });

  test("an address elsewhere in Europe ships the order, read in its own country's form", async () => {
    for (const address of [
      {
        ...ADDRESS,
        street: "Erika-Mann-Straße 33",
        postalCode: "80636",
        city: "Munich",
        country: "DE",
      },
      {
        ...ADDRESS,
        street: "6 Pancras Square",
        postalCode: "N1C 4AG",
        city: "London",
        country: "GB",
      },
      {
        ...ADDRESS,
        street: "Emilii Plater 53",
        postalCode: "00-113",
        city: "Warsaw",
        country: "PL",
      },
    ]) {
      const { checkout, session } = await express();
      const claim = await call(contact(checkout.id), {
        ...CONTACT,
        sessionId: session.id,
        claimKey: session.claimKey,
        address,
      });
      expect([claim.status, claim.body.held]).toEqual([200, true]);
      expect(record(checkout.id)?.shipTo).toEqual(address);
    }
  });

  test("a refused claim leaves the delivery and the amount as they were", async () => {
    // A method the sheet never offers claims nothing.
    const { checkout, session } = await express();
    for (const delivery of ["pickup", "drone", 1, { method: "express" }]) {
      const refused = await call(contact(checkout.id), {
        ...CONTACT,
        sessionId: session.id,
        claimKey: session.claimKey,
        delivery,
      });
      expect([refused.status, refused.body.code]).toEqual([400, "invalid_delivery"]);
    }
    expect(reload(checkout.id).paying).toBeUndefined();
    // A bag that changed under the wallet: its session is stale, so nothing moves.
    commerce.updateCheckout(reload(checkout.id), {
      line_items: [{ item: { id: SOCKS }, quantity: 2 }],
    });
    const stale = await call(contact(checkout.id), {
      ...CONTACT,
      sessionId: session.id,
      claimKey: session.claimKey,
      delivery: "express",
    });
    expect([stale.status, stale.body.code]).toEqual([409, "checkout_changed"]);
    expect(reload(checkout.id).delivery?.method ?? "standard").toBe("standard");
    expect(record(checkout.id)).toMatchObject({ amount: 1695 });
    expect(reload(checkout.id).buyer).toBeUndefined();
    // The same method as the checkout's moves nothing and claims as before.
    const same = await express();
    const kept = await call(contact(same.checkout.id), {
      ...CONTACT,
      sessionId: same.session.id,
      claimKey: same.session.claimKey,
      delivery: "standard",
    });
    expect([kept.status, kept.body.held]).toEqual([200, true]);
    expect(record(same.checkout.id)).toMatchObject({ amount: 1695 });
  });

  test("a session becomes payable once: again at the same amount, never at another", async () => {
    // PayPal asks before its sheet opens, so before any claim: the checkout's own price.
    const { checkout, session } = await express();
    const body = { sessionId: session.id, sessionData: "fake" };
    expect((await call(payable(checkout.id), body)).body).toEqual({ sessionData: "fake-payable" });
    expect(fake.payable).toEqual([{ sessionId: session.id, amount: 1695 }]);
    expect(reload(checkout.id).paying).toBeUndefined();
    // Asked again (a retry in the same sheet): Adyen is not asked twice, the data goes on.
    const again = await call(payable(checkout.id), { ...body, sessionData: "newer" });
    expect([again.status, again.body]).toEqual([200, { sessionData: "newer" }]);
    expect(fake.payable).toHaveLength(1);
    // A delivery that would change the amount of a payable session is refused, nothing moved.
    const moved = await call(contact(checkout.id), {
      ...CONTACT,
      sessionId: session.id,
      claimKey: session.claimKey,
      delivery: "express",
    });
    expect([moved.status, moved.body.code]).toEqual([409, "checkout_changed"]);
    expect(reload(checkout.id).delivery?.method ?? "standard").toBe("standard");
    const claim = await call(contact(checkout.id), {
      ...CONTACT,
      sessionId: session.id,
      claimKey: session.claimKey,
    });
    expect([claim.status, claim.body.held]).toEqual([200, true]);
  });

  test("only the checkout's newest express session, still priced as the checkout, becomes payable", async () => {
    const { checkout, session } = await express();
    const full = commerce.createCheckout({ line_items: items(), buyer: GUEST });
    const other = await commerce.startShopperSession(full);
    for (const [body, status, code] of [
      [{ sessionId: session.id }, 400, "invalid_request"],
      [{ sessionData: "fake" }, 400, "invalid_request"],
      [{ sessionId: session.id, sessionData: "x".repeat(20001) }, 400, "invalid_request"],
      [{ sessionId: "CS_unknown", sessionData: "fake" }, 404, "not_found"],
      // The full form's session is always payable: it is no express session.
      [{ sessionId: other.id, sessionData: "fake" }, 404, "not_found"],
    ] as const) {
      const refused = await call(payable(checkout.id), body);
      expect([refused.status, refused.body.code]).toEqual([status, code]);
    }
    // Adyen fails: nothing is kept, and the same session may ask again.
    fake.payableFails = true;
    const failed = await call(payable(checkout.id), { sessionId: session.id, sessionData: "fake" });
    expect([failed.status, failed.body.code]).toEqual([502, "session_failed"]);
    expect(record(checkout.id)?.finalAmount).toBeUndefined();
    fake.payableFails = false;
    // A bag that changed since the session was priced.
    commerce.updateCheckout(reload(checkout.id), {
      line_items: [{ item: { id: SOCKS }, quantity: 2 }],
    });
    const changed = await call(payable(checkout.id), {
      sessionId: session.id,
      sessionData: "fake",
    });
    expect([changed.status, changed.body.code]).toEqual([409, "checkout_changed"]);
    // A session a newer one replaced.
    const newer = await commerce.startShopperSession(reload(checkout.id), undefined, {
      express: true,
    });
    const replaced = await call(payable(checkout.id), {
      sessionId: session.id,
      sessionData: "fake",
    });
    expect([replaced.status, replaced.body.code]).toEqual([409, "checkout_changed"]);
    expect(fake.payable).toHaveLength(1);
    const made = await call(payable(checkout.id), { sessionId: newer.id, sessionData: "fake" });
    expect(made.status).toBe(200);
    expect(fake.payable.at(-1)).toEqual({ sessionId: newer.id, amount: 2895 });
  });

  test("a claim that arrives while Adyen is asked cannot move the amount under the call", async () => {
    const { checkout, session } = await express();
    let racing: Promise<{ status: number; body: { code?: string } }> | undefined;
    fake.settle = async () => {
      racing = call(contact(checkout.id), {
        ...CONTACT,
        sessionId: session.id,
        claimKey: session.claimKey,
        delivery: "express",
      });
      await racing;
    };
    const made = await call(payable(checkout.id), { sessionId: session.id, sessionData: "fake" });
    expect(made.status).toBe(200);
    const raced = await racing;
    expect([raced?.status, raced?.body.code]).toEqual([409, "checkout_changed"]);
    expect(record(checkout.id)).toMatchObject({ amount: 1695, finalAmount: 1695 });
    expect(reload(checkout.id).delivery?.method ?? "standard").toBe("standard");
  });
});

describe("express checkout: a payment stopped before it was sent", () => {
  const express = async () => {
    const checkout = commerce.createCheckout({ line_items: items() });
    const session = await commerce.startShopperSession(checkout, undefined, { express: true });
    return { id: checkout.id, session };
  };
  type Express = Awaited<ReturnType<typeof express>>;
  const claim = ({ id, session }: Express) =>
    call(`/api/checkouts/${id}/express-contact`, {
      ...CONTACT,
      sessionId: session.id,
      claimKey: session.claimKey,
      address: ADDRESS,
    });
  const payable = ({ id, session }: Express) =>
    call(`/api/checkouts/${id}/express-payable`, { sessionId: session.id, sessionData: "fake" });
  const holder = (id: string) => reload(id).paying?.reference;
  const start = (id: string, options = {}) =>
    commerce.startShopperSession(reload(id), undefined, options);

  test.each([
    ["the regular form", {}],
    ["the wallets", { express: true }],
  ])("an update Adyen refused frees the checkout at once, for %s", async (_name, options) => {
    const stopped = await express();
    expect((await claim(stopped)).status).toBe(200);
    expect(holder(stopped.id)).toBe(`${stopped.id}-s1`);
    fake.payableFails = "refused";
    const failed = await payable(stopped);
    expect([failed.status, failed.body.code]).toEqual([502, "session_failed"]);
    expect(holder(stopped.id)).toBeUndefined();
    const next = await start(stopped.id, options);
    expect(next.id).toBe(`CS_${stopped.id}-s2`);
  });

  test("the same session may claim and ask again after a refused update", async () => {
    const stopped = await express();
    await claim(stopped);
    fake.payableFails = "refused";
    await payable(stopped);
    fake.payableFails = false;
    expect((await claim(stopped)).status).toBe(200);
    expect((await payable(stopped)).status).toBe(200);
    expect(holder(stopped.id)).toBe(`${stopped.id}-s1`);
  });

  test("an update Adyen never answered keeps the hold, and the same session may try again", async () => {
    const stopped = await express();
    await claim(stopped);
    fake.payableFails = "unknown";
    expect((await payable(stopped)).status).toBe(502);
    expect(holder(stopped.id)).toBe(`${stopped.id}-s1`);
    await expect(start(stopped.id)).rejects.toThrow("already in progress");
    fake.payableFails = false;
    expect((await claim(stopped)).status).toBe(200);
    expect((await payable(stopped)).status).toBe(200);
  });

  test("a refusal after an unanswered update proves nothing: the hold stays", async () => {
    // The first update may have worked, and Adyen refuses every update after one that did.
    const stopped = await express();
    await claim(stopped);
    fake.payableFails = "unknown";
    await payable(stopped);
    fake.payableFails = "refused";
    for (let tries = 0; tries < 2; tries++) {
      await claim(stopped);
      expect((await payable(stopped)).status).toBe(502);
      expect(holder(stopped.id)).toBe(`${stopped.id}-s1`);
    }
    await expect(start(stopped.id)).rejects.toThrow("already in progress");
  });

  test("a refused update leaves another payment's hold alone", async () => {
    const stopped = await express();
    await claim(stopped);
    // While Adyen is asked, this hold ends and the regular form of a newer session takes over.
    fake.settle = async () => {
      commerce.releasePayment(stopped.id, `${stopped.id}-s1`);
      const next = await start(stopped.id);
      commerce.claimWebPayment(stopped.id, next.id);
    };
    fake.payableFails = "refused";
    expect((await payable(stopped)).status).toBe(502);
    expect(holder(stopped.id)).toBe(`${stopped.id}-s2`);
  });

  test("an ask answered while the first is in flight gets no payable session when that one is refused", async () => {
    const stopped = await express();
    await claim(stopped);
    let second: Awaited<ReturnType<typeof payable>> | undefined;
    fake.settle = async () => {
      second = await payable(stopped);
    };
    fake.payableFails = "refused";
    expect((await payable(stopped)).status).toBe(502);
    // Its own data back, never Adyen's payable one: Adyen takes no payment with it.
    expect([second?.status, second?.body]).toEqual([200, { sessionData: "fake" }]);
    expect(fake.payable).toHaveLength(1);
    expect(holder(stopped.id)).toBeUndefined();
  });

  test("a session already payable keeps its hold", async () => {
    const stopped = await express();
    await claim(stopped);
    expect((await payable(stopped)).status).toBe(200);
    fake.payableFails = "refused";
    // Answered from the record: Adyen is not asked, so nothing can fail and release.
    expect((await payable(stopped)).status).toBe(200);
    expect(fake.payable).toHaveLength(1);
    expect(holder(stopped.id)).toBe(`${stopped.id}-s1`);
  });

  test("a second claim whose hold a refused update released asks for nothing until it claims again", async () => {
    const stopped = await express();
    await claim(stopped);
    fake.settle = async () => {
      expect((await claim(stopped)).status).toBe(200);
    };
    fake.payableFails = "refused";
    await payable(stopped);
    fake.payableFails = false;
    expect(holder(stopped.id)).toBeUndefined();
    const second = await payable(stopped);
    expect([second.status, second.body.code]).toEqual([409, "checkout_changed"]);
    expect(fake.payable).toHaveLength(1);
  });
});

describe("express checkout: PayPal's lightbox", () => {
  const contact = (id: string) => `/api/checkouts/${id}/express-contact`;
  const payable = (id: string) => `/api/checkouts/${id}/express-payable`;
  const paypal = (id: string) => `/api/checkouts/${id}/express-paypal`;
  const express = async (checkout = commerce.createCheckout({ line_items: items() })) => ({
    checkout,
    session: await commerce.startShopperSession(checkout, undefined, { express: true }),
  });
  // PayPal shares a phone only when the merchant's PayPal account asks for one.
  const NO_PHONE = { email: "wallet@example.com", firstName: "Ada", lastName: "Lovelace" };

  test("PayPal's claim alone may come without a phone, and its order is placed", async () => {
    const { checkout, session } = await express();
    const body = {
      ...NO_PHONE,
      phone: "",
      sessionId: session.id,
      claimKey: session.claimKey,
      address: ADDRESS,
    };
    // Any other wallet still owes the phone, and PayPal still owes the name.
    for (const refusedBody of [body, { ...body, wallet: "googlepay" }]) {
      const refused = await call(contact(checkout.id), refusedBody);
      expect([refused.status, refused.body.code]).toEqual([400, "invalid_buyer_details"]);
    }
    const nameless = await call(contact(checkout.id), { ...body, lastName: "", wallet: "paypal" });
    expect([nameless.status, nameless.body.code]).toEqual([400, "invalid_buyer_details"]);
    expect(reload(checkout.id).buyer).toBeUndefined();
    expect(reload(checkout.id).paying).toBeUndefined();
    const claim = await call(contact(checkout.id), { ...body, wallet: "paypal" });
    expect([claim.status, claim.body.held]).toEqual([200, true]);
    expect(reload(checkout.id).buyer).toEqual({
      email: "wallet@example.com",
      first_name: "Ada",
      last_name: "Lovelace",
    });
    expect(record(checkout.id)?.phoneWaived).toBe(true);
    sessionWebhook(session.id, "PSPPAYPAL");
    expect(list<commerce.Order>("orders")).toEqual([
      expect.objectContaining({
        pspReference: "PSPPAYPAL",
        total: 1695,
        shipTo: ADDRESS,
        buyer: expect.objectContaining({ email: "wallet@example.com", last_name: "Lovelace" }),
      }),
    ]);
  });

  test("a phone PayPal does share is kept, and nothing is waived", async () => {
    const { checkout, session } = await express();
    const claim = await call(contact(checkout.id), {
      ...CONTACT,
      sessionId: session.id,
      claimKey: session.claimKey,
      address: ADDRESS,
      wallet: "paypal",
    });
    expect([claim.status, claim.body.held]).toEqual([200, true]);
    expect(reload(checkout.id).buyer?.phone_number).toBe("+33612345678");
    expect(record(checkout.id)?.phoneWaived).toBeUndefined();
  });

  test("a waiver is that payment's alone: the same checkout paid another way still owes the phone", async () => {
    const { checkout, session } = await express();
    await call(contact(checkout.id), {
      ...NO_PHONE,
      sessionId: session.id,
      claimKey: session.claimKey,
      address: ADDRESS,
      wallet: "paypal",
    });
    // PayPal's payment is refused; the checkout is open again, its buyer without a phone.
    sessionWebhook(session.id, "P1", { refused: true });
    expect(reload(checkout.id).phase).toBe("open");
    const full = await call(`/api/checkouts/${checkout.id}/session`);
    expect(full.status).toBe(409);
    // A browser that claims the next session as the full form does places no order without it.
    const next = await commerce.startShopperSession(reload(checkout.id), undefined, {
      express: true,
    });
    commerce.claimWebPayment(checkout.id, next.id);
    sessionWebhook(next.id, "PSPNOPHONE");
    expect(list("orders")).toHaveLength(0);
    expect(reload(checkout.id).lastMessage?.code).toBe("amount_mismatch");
  });

  // PayPal's click: its session becomes payable before the lightbox opens, at the price
  // without delivery, which the lightbox then adds.
  const clicked = async () => {
    const started = await express();
    const made = await call(payable(started.checkout.id), {
      sessionId: started.session.id,
      sessionData: "fake",
      wallet: "paypal",
    });
    expect(made.status).toBe(200);
    return started;
  };

  test("PayPal's order starts at the price without delivery, for an order that ships", async () => {
    const { checkout, session } = await clicked();
    expect(fake.payable).toEqual([{ sessionId: session.id, amount: 1200 }]);
    expect(record(checkout.id)).toMatchObject({
      amount: 1695,
      finalAmount: 1200,
      paypal: { base: 1200 },
    });
    // PayPal clicked again asks again at that amount; Adyen is not asked twice.
    const body = { sessionId: session.id, sessionData: "newer", wallet: "paypal" };
    expect((await call(payable(checkout.id), body)).body).toEqual({ sessionData: "newer" });
    expect(fake.payable).toHaveLength(1);
    // Another wallet cannot pay that session: it is refused before it claims anything, and
    // its wallets are drawn again on a new session.
    const other = await call(payable(checkout.id), { sessionId: session.id, sessionData: "x" });
    expect([other.status, other.body.code]).toEqual([409, "checkout_changed"]);
    const claim = await call(contact(checkout.id), {
      ...CONTACT,
      sessionId: session.id,
      claimKey: session.claimKey,
      address: ADDRESS,
    });
    expect([claim.status, claim.body.code]).toEqual([409, "checkout_changed"]);
    expect(reload(checkout.id).paying).toBeUndefined();
    expect(reload(checkout.id).buyer).toBeUndefined();
    // A pickup point has no delivery to add: PayPal's order is the whole price at once.
    const pickup = commerce.createCheckout({ line_items: items() });
    commerce.setDelivery(reload(pickup.id), { method: "pickup", placeId: "relay-daumesnil" });
    const atPickup = await commerce.startShopperSession(reload(pickup.id), undefined, {
      express: true,
    });
    await call(payable(pickup.id), { sessionId: atPickup.id, sessionData: "f", wallet: "paypal" });
    expect(fake.payable.at(-1)).toEqual({ sessionId: atPickup.id, amount: atPickup.amount });
    expect(record(pickup.id)).toMatchObject({
      amount: atPickup.amount,
      finalAmount: atPickup.amount,
    });
    expect(record(pickup.id)?.paypal).toBeUndefined();
    // Adyen fails: nothing is kept of the attempt.
    const failing = await express();
    fake.payableFails = true;
    const failed = await call(payable(failing.checkout.id), {
      sessionId: failing.session.id,
      sessionData: "fake",
      wallet: "paypal",
    });
    expect([failed.status, failed.body.code]).toEqual([502, "session_failed"]);
    expect(record(failing.checkout.id)).toMatchObject({ amount: 1695 });
    expect(record(failing.checkout.id)?.finalAmount).toBeUndefined();
    expect(record(failing.checkout.id)?.paypal).toBeUndefined();
  });

  test("the lightbox's delivery is priced by the store and sent to Adyen, never an amount from the browser", async () => {
    const { checkout, session } = await clicked();
    const opened = await call(paypal(checkout.id), {
      sessionId: session.id,
      paymentData: "pd-opened",
      amount: 1,
    });
    expect([opened.status, opened.body]).toEqual([
      200,
      { paymentData: "paypal-1", method: "standard" },
    ]);
    // Adyen takes the order's first amount plus the delivery selected: 1200 + 495.
    expect(fake.paypalOrders).toEqual([
      {
        sessionId: session.id,
        paymentData: "sent",
        amount: 1695,
        methods: [
          { id: "standard", description: "Standard", fee: 495, selected: true },
          { id: "express", description: "Express", fee: 995, selected: false },
        ],
      },
    ]);
    const chose = await call(paypal(checkout.id), {
      sessionId: session.id,
      paymentData: "paypal-1",
      method: "express",
    });
    expect(chose.body).toEqual({ paymentData: "paypal-2", method: "express" });
    expect(fake.paypalOrders.at(-1)).toMatchObject({ amount: 2195 });
    expect(fake.paypalOrders.at(-1)?.methods.map((m) => m.selected)).toEqual([false, true]);
    // Another address in the lightbox names no method: the delivery last chosen stands.
    const moved = await call(paypal(checkout.id), {
      sessionId: session.id,
      paymentData: "paypal-2",
    });
    expect(moved.body).toEqual({ paymentData: "paypal-3", method: "express" });
    expect(fake.paypalOrders.at(-1)).toMatchObject({ amount: 2195 });
    // Until PayPal's claim, the checkout and the payment are as they were, and nothing is held.
    expect(record(checkout.id)).toMatchObject({
      amount: 1695,
      paypal: { base: 1200, method: "express", amount: 2195 },
    });
    expect(reload(checkout.id).delivery?.method ?? "standard").toBe("standard");
    expect(reload(checkout.id).paying).toBeUndefined();
    // PayPal's payment data is no part of the trace.
    const traced = JSON.stringify(recentTrace());
    expect(traced).toContain("/paypal/updateOrder");
    expect(traced).not.toContain("pd-opened");
    expect(traced).not.toContain("paypal-1");
  });

  test("only PayPal's own session of an open checkout that ships updates a PayPal order", async () => {
    const { checkout, session } = await clicked();
    const full = commerce.createCheckout({ line_items: items(), buyer: GUEST });
    const other = await commerce.startShopperSession(full);
    for (const [body, status, code] of [
      [{ sessionId: session.id }, 400, "invalid_request"],
      [{ paymentData: "pd" }, 400, "invalid_request"],
      [{ sessionId: session.id, paymentData: "x".repeat(20001) }, 400, "invalid_request"],
      [{ sessionId: "CS_unknown", paymentData: "pd" }, 404, "not_found"],
      [{ sessionId: other.id, paymentData: "pd" }, 404, "not_found"],
      // The lightbox offers the two methods that ship, nothing else.
      [{ sessionId: session.id, paymentData: "pd", method: "pickup" }, 400, "invalid_delivery"],
      [{ sessionId: session.id, paymentData: "pd", method: "drone" }, 400, "invalid_delivery"],
    ] as const) {
      const refused = await call(paypal(checkout.id), body);
      expect([refused.status, refused.body.code]).toEqual([status, code]);
    }
    // A session PayPal did not click, or one another wallet made payable at the whole price:
    // Adyen would refuse the sum, so it is not asked.
    const unclicked = await express();
    const whole = await express();
    await call(payable(whole.checkout.id), { sessionId: whole.session.id, sessionData: "fake" });
    for (const { checkout: c, session: s } of [unclicked, whole]) {
      const refused = await call(paypal(c.id), { sessionId: s.id, paymentData: "pd" });
      expect([refused.status, refused.body.code]).toEqual([409, "checkout_changed"]);
    }
    expect(fake.paypalOrders).toHaveLength(0);
    // Adyen fails: the delivery last sent stays the one on record.
    await call(paypal(checkout.id), { sessionId: session.id, paymentData: "pd" });
    fake.payableFails = true;
    const failed = await call(paypal(checkout.id), {
      sessionId: session.id,
      paymentData: "pd",
      method: "express",
    });
    expect([failed.status, failed.body.code]).toEqual([502, "session_failed"]);
    expect(record(checkout.id)?.paypal).toEqual({ base: 1200, method: "standard", amount: 1695 });
    fake.payableFails = false;
    const sent = fake.paypalOrders.length;
    // A bag that changed since the session was priced, then a session a newer one replaced.
    commerce.updateCheckout(reload(checkout.id), {
      line_items: [{ item: { id: SOCKS }, quantity: 2 }],
    });
    const stale = { sessionId: session.id, paymentData: "pd" };
    const changedBag = await call(paypal(checkout.id), stale);
    expect([changedBag.status, changedBag.body.code]).toEqual([409, "checkout_changed"]);
    await commerce.startShopperSession(reload(checkout.id), undefined, { express: true });
    const replaced = await call(paypal(checkout.id), stale);
    expect([replaced.status, replaced.body.code]).toEqual([409, "checkout_changed"]);
    expect(fake.paypalOrders).toHaveLength(sent);
  });

  test("PayPal's claim ships by the delivery the store last sent, at that amount", async () => {
    const { checkout, session } = await clicked();
    await call(paypal(checkout.id), {
      sessionId: session.id,
      paymentData: "pd",
      method: "express",
    });
    // The claim repeats no delivery; one the browser adds is not read.
    const claim = await call(contact(checkout.id), {
      ...NO_PHONE,
      sessionId: session.id,
      claimKey: session.claimKey,
      address: ADDRESS,
      delivery: "standard",
      wallet: "paypal",
    });
    expect([claim.status, claim.body.held]).toEqual([200, true]);
    expect(reload(checkout.id).delivery).toMatchObject({ method: "express" });
    expect(record(checkout.id)).toMatchObject({ amount: 2195, delivery: { method: "express" } });
    sessionWebhook(session.id, "PSPPAYPAL", { amount: 2195 });
    expect(list<commerce.Order>("orders")).toEqual([
      expect.objectContaining({
        pspReference: "PSPPAYPAL",
        total: 2195,
        delivery: expect.objectContaining({ method: "express" }),
        shipTo: ADDRESS,
      }),
    ]);
  });

  test("the delivery the checkout already had is paid at the checkout's own price", async () => {
    const { checkout, session } = await clicked();
    await call(paypal(checkout.id), { sessionId: session.id, paymentData: "pd" });
    const claim = await call(contact(checkout.id), {
      ...NO_PHONE,
      sessionId: session.id,
      claimKey: session.claimKey,
      address: ADDRESS,
      wallet: "paypal",
    });
    expect([claim.status, claim.body.held]).toEqual([200, true]);
    expect(record(checkout.id)).toMatchObject({ amount: 1695, finalAmount: 1200 });
    sessionWebhook(session.id, "PSPSTD", { amount: 1695 });
    expect(list<commerce.Order>("orders")).toEqual([
      expect.objectContaining({ pspReference: "PSPSTD", total: 1695 }),
    ]);
  });

  test("a PayPal claim before the lightbox took its delivery from the store claims nothing", async () => {
    // The order still stands at the price without delivery: nothing may be paid for it.
    const { checkout, session } = await clicked();
    const claim = await call(contact(checkout.id), {
      ...NO_PHONE,
      sessionId: session.id,
      claimKey: session.claimKey,
      address: ADDRESS,
      wallet: "paypal",
    });
    expect([claim.status, claim.body.code]).toEqual([409, "checkout_changed"]);
    expect(reload(checkout.id).paying).toBeUndefined();
    expect(reload(checkout.id).buyer).toBeUndefined();
  });

  test("an amount Adyen authorised that is not the PayPal order's places no order", async () => {
    const { checkout, session } = await clicked();
    await call(paypal(checkout.id), {
      sessionId: session.id,
      paymentData: "pd",
      method: "express",
    });
    await call(contact(checkout.id), {
      ...NO_PHONE,
      sessionId: session.id,
      claimKey: session.claimKey,
      address: ADDRESS,
      wallet: "paypal",
    });
    // The price without delivery, or the standard price, is not what this payment was sent for.
    sessionWebhook(session.id, "PSPOLD", { amount: 1200 });
    expect(list("orders")).toHaveLength(0);
    expect(reload(checkout.id).lastMessage?.code).toBe("amount_mismatch");
  });

  test("a claim that only says PayPal moves nothing the lightbox did not choose", async () => {
    // No PayPal order was priced: the claim pays the session's own delivery and amount.
    const { checkout, session } = await express();
    const claim = await call(contact(checkout.id), {
      ...CONTACT,
      sessionId: session.id,
      claimKey: session.claimKey,
      address: ADDRESS,
      delivery: "express",
      wallet: "paypal",
    });
    expect([claim.status, claim.body.held]).toEqual([200, true]);
    expect(reload(checkout.id).delivery?.method ?? "standard").toBe("standard");
    expect(record(checkout.id)).toMatchObject({ amount: 1695 });
    // Another wallet's claim never rides a PayPal order, whatever delivery it names.
    const other = await clicked();
    await call(paypal(other.checkout.id), {
      sessionId: other.session.id,
      paymentData: "pd",
      method: "express",
    });
    for (const delivery of ["express", "standard", undefined]) {
      const refused = await call(contact(other.checkout.id), {
        ...CONTACT,
        sessionId: other.session.id,
        claimKey: other.session.claimKey,
        address: ADDRESS,
        delivery,
      });
      expect([refused.status, refused.body.code]).toEqual([409, "checkout_changed"]);
    }
    expect(record(other.checkout.id)).toMatchObject({ amount: 1695 });
    expect(reload(other.checkout.id).paying).toBeUndefined();
  });
});
