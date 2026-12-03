// The hosted payment page of the conversational checkout: one payable page per checkout at a
// time, made without charging, and an order only from what Adyen answers.
// Spec: knowledge/components/conversational-checkout.md
import { beforeEach, describe, expect, test } from "bun:test";
import { saveCheckout } from "./checkouts";
import * as commerce from "./commerce";
import { handle } from "../api";
import { get, list } from "../core/db";
import { DEFAULT_DELIVERY } from "../../lib/delivery";
import { customerOf } from "../accounts/account-api";
import { freshStore, GUEST, ORIGIN, randomIp, signUpCustomer } from "../testing/agent";
import { fake } from "../testing/fake-adyen";
import { billingOf, GRACE_MS, hostedLink, LINK_MS, prepareHostedPayment } from "./hosted";
import type { Checkout, Order, PaymentRecord } from "./model";

const SOCKS = "velune-rib-socks-oat-one-size"; // 1200 + 495 standard delivery
const TOTAL = 1695;
const items = [{ item: { id: SOCKS }, quantity: 1 }];
const SHIP_TO = {
  name: "Ada Lovelace",
  street: "12 rue de la Paix",
  postalCode: "75002",
  city: "Paris",
  country: "FR",
};

beforeEach(() => freshStore());

// A guest's checkout that lacks nothing: contact, a delivery that ships, its address.
function ready(): Checkout {
  const made = commerce.createCheckout({ line_items: items, buyer: GUEST });
  return saveCheckout({ ...made, delivery: DEFAULT_DELIVERY, shipTo: SHIP_TO });
}
const reload = (id: string) => get<Checkout>("checkouts", id)!;
const records = () => list<PaymentRecord>("payments");
const back = (id: string, query: string) =>
  handle(
    new Request(`${ORIGIN}/api/checkouts/${id}/paid${query}`, {
      headers: { "x-forwarded-for": randomIp() },
      redirect: "manual",
    }),
  );
const authorised = (reference: string, amount = TOTAL) =>
  ({
    eventCode: "AUTHORISATION",
    success: "true",
    merchantReference: reference,
    pspReference: "PSPHOSTED",
    amount: { currency: "EUR", value: amount },
  }) as never;
const refused = (reference: string) =>
  ({
    eventCode: "AUTHORISATION",
    success: "false",
    merchantReference: reference,
    pspReference: "PSPREFUSED",
  }) as never;

describe("the hosted payment page", () => {
  test("it is an Adyen session in hosted mode that names no account, and charges nothing", async () => {
    const checkout = ready();
    const held = await prepareHostedPayment(checkout);
    expect(fake.sessions).toHaveLength(1);
    const sent = fake.sessions[0]!;
    expect(sent.hosted?.expiresAt).toBeInstanceOf(Date);
    expect(sent.shopperReference).toBeUndefined();
    expect(sent.amount).toBe(TOTAL);
    expect(sent.reference).toBe(`${checkout.id}-s1`);
    // Adyen sends the shopper back to the store's own route, with nothing personal in it.
    expect(sent.returnUrl).toBe(`${ORIGIN}/api/checkouts/${checkout.id}/paid`);
    expect(fake.payments).toHaveLength(0);
    expect(list<Order>("orders")).toHaveLength(0);
    const link = hostedLink(held);
    expect(link?.url.startsWith("https://")).toBe(true);
    expect(Date.parse(link!.expiresAt)).toBeGreaterThan(Date.now());
  });

  // Owner, 2026-12-04: Adyen's page asks for no address, so the request carries the one the
  // order goes to: the shopper's, or the pickup point's.
  test("the session carries the address the order goes to, the house number apart", async () => {
    await prepareHostedPayment(ready());
    expect(fake.sessions[0]!.billingAddress).toEqual({
      street: "rue de la Paix",
      houseNumberOrName: "12",
      postalCode: "75002",
      city: "Paris",
      country: "FR",
    });
    const made = commerce.createCheckout({ line_items: items, buyer: GUEST });
    const pickup = saveCheckout({
      ...made,
      delivery: { method: "pickup", placeId: "relay-daumesnil" },
      shipTo: undefined,
    });
    await prepareHostedPayment(pickup);
    expect(fake.sessions[1]!.billingAddress).toEqual({
      street: "avenue Daumesnil",
      houseNumberOrName: "40",
      postalCode: "75012",
      city: "Paris",
      country: "FR",
    });
    expect(billingOf({ ...SHIP_TO, street: "Hauptstraße 5a" })).toMatchObject({
      street: "Hauptstraße",
      houseNumberOrName: "5a",
    });
    expect(billingOf({ ...SHIP_TO, street: "Lieu-dit Les Granges" })).toMatchObject({
      street: "Lieu-dit Les Granges",
      houseNumberOrName: "N/A",
    });
  });

  // Owner, 2026-12-04: a signed-in shopper may save the card on Adyen's page.
  test("an account's checkout names that account, so its page offers to save the card", async () => {
    const { cookie } = await signUpCustomer();
    const customer = customerOf(new Request(ORIGIN, { headers: { cookie } }))!;
    const owned = saveCheckout({ ...ready(), customerId: customer.id });
    await prepareHostedPayment(owned);
    expect(fake.sessions[0]!.shopperReference).toBe(customer.id);
  });

  test("the payment's record keeps what was priced: lines, delivery and the typed address", async () => {
    const checkout = ready();
    await prepareHostedPayment(checkout);
    const record = get<PaymentRecord>("payments", `${checkout.id}-s1`)!;
    expect(record.amount).toBe(TOTAL);
    expect(record.shipTo).toEqual(SHIP_TO);
    expect(record.delivery).toEqual(DEFAULT_DELIVERY);
    expect(record.lines?.map((l) => l.variantId)).toEqual([SOCKS]);
  });

  test("a pickup point's payment carries no address", async () => {
    const checkout = saveCheckout({
      ...ready(),
      delivery: { method: "pickup", placeId: "relay-daumesnil" },
    });
    await prepareHostedPayment(checkout);
    expect(get<PaymentRecord>("payments", `${checkout.id}-s1`)!.shipTo).toBeUndefined();
  });

  test("the checkout is held from before Adyen is asked until the page can no longer pay", async () => {
    const checkout = ready();
    const at = Date.now();
    let during: Checkout | undefined;
    fake.onSession = () => {
      during = reload(checkout.id);
    };
    const held = await prepareHostedPayment(checkout, at);
    expect(during?.paying?.reference).toBe(`${checkout.id}-s1`);
    expect(Date.parse(held.paying!.until)).toBe(at + LINK_MS + GRACE_MS);
    // No second page, no edit, no cancel, no Drop-in session while that page may pay.
    await expect(prepareHostedPayment(reload(checkout.id), at + 1000)).rejects.toThrow(
      "already in progress",
    );
    expect(() => commerce.updateCheckout(reload(checkout.id), { line_items: items })).toThrow(
      "already in progress",
    );
    expect(() => commerce.cancelCheckout(reload(checkout.id))).toThrow("already in progress");
    await expect(commerce.startShopperSession(reload(checkout.id))).rejects.toThrow(
      "already in progress",
    );
    expect(fake.sessions).toHaveLength(1);
  });

  test("a page Adyen did not make frees the checkout and leaves no record", async () => {
    const checkout = ready();
    fake.sessionFails = true;
    await expect(prepareHostedPayment(checkout)).rejects.toThrow("could not be prepared");
    expect(reload(checkout.id).paying).toBeUndefined();
    expect(records()).toHaveLength(0);
    fake.sessionFails = false;
    // The next try is a new attempt under a new reference.
    await prepareHostedPayment(reload(checkout.id));
    expect(reload(checkout.id).paying?.reference).toBe(`${checkout.id}-s2`);
  });

  test("a checkout that lacks a guest's contact gets no page", async () => {
    const made = commerce.createCheckout({ line_items: items });
    await expect(prepareHostedPayment(made)).rejects.toThrow();
    expect(fake.sessions).toHaveLength(0);
    expect(reload(made.id).paying).toBeUndefined();
  });

  test("once the page and its grace are over, the next page is a new attempt", async () => {
    const checkout = ready();
    const at = Date.now();
    await prepareHostedPayment(checkout, at);
    const later = at + LINK_MS + GRACE_MS + 1000;
    expect(hostedLink(reload(checkout.id), later)).toBeUndefined();
    const again = await prepareHostedPayment(reload(checkout.id), later);
    expect(again.paying?.reference).toBe(`${checkout.id}-s2`);
    expect(fake.sessions).toHaveLength(2);
  });

  test("the page's session is not a form's: the checkout page cannot claim it", async () => {
    const checkout = ready();
    await prepareHostedPayment(checkout);
    const record = get<PaymentRecord>("payments", `${checkout.id}-s1`)!;
    expect(() => commerce.claimWebPayment(checkout.id, record.sessionId!)).toThrow();
    expect(Date.parse(reload(checkout.id).paying!.until)).toBeGreaterThan(Date.now() + LINK_MS);
  });
});

describe("the result of a hosted payment", () => {
  test("the return asks Adyen: an authorised payment places the order, shipped to the typed address", async () => {
    const checkout = ready();
    await prepareHostedPayment(checkout);
    fake.session = {
      status: "completed",
      payments: [{ resultCode: "Authorised", pspReference: "PSPHOSTED", amount: TOTAL }],
    };
    const response = await back(checkout.id, `?sessionId=CS_${checkout.id}-s1&sessionResult=abc`);
    expect(response.status).toBe(303);
    // The parameters are dropped: the page that follows shows what the store knows.
    expect(response.headers.get("location")).toBe(`${ORIGIN}/checkout/${checkout.id}`);
    const after = reload(checkout.id);
    expect(after.phase).toBe("completed");
    const order = get<Order>("orders", after.orderId!)!;
    expect(order.total).toBe(TOTAL);
    expect(order.shipTo).toEqual(SHIP_TO);
    expect(order.status).toBe("authorised");
  });

  test("a return Adyen does not confirm places nothing and keeps the hold", async () => {
    const checkout = ready();
    await prepareHostedPayment(checkout);
    fake.session = { status: "active", payments: [] };
    const response = await back(checkout.id, `?sessionId=CS_${checkout.id}-s1&sessionResult=abc`);
    expect(response.status).toBe(303);
    expect(list<Order>("orders")).toHaveLength(0);
    expect(reload(checkout.id).paying?.reference).toBe(`${checkout.id}-s1`);
  });

  test("a return with no parameters, another session or a forged id changes nothing", async () => {
    const checkout = ready();
    await prepareHostedPayment(checkout);
    fake.session = {
      status: "completed",
      payments: [{ resultCode: "Authorised", pspReference: "PSPHOSTED", amount: TOTAL }],
    };
    for (const query of ["", "?sessionId=CS_other&sessionResult=abc", "?sessionId=CS_x"]) {
      expect((await back(checkout.id, query)).status).toBe(303);
    }
    expect((await back("not-a-checkout", "?sessionId=a&sessionResult=b")).status).toBe(400);
    expect(list<Order>("orders")).toHaveLength(0);
    expect(reload(checkout.id).phase).toBe("open");
  });

  test("the webhook places the order when it comes first, and a replay places no second one", async () => {
    const checkout = ready();
    await prepareHostedPayment(checkout);
    expect(commerce.applyNotification(authorised(`${checkout.id}-s1`))).toBe(
      "order placed from webhook",
    );
    expect(commerce.applyNotification(authorised(`${checkout.id}-s1`))).toBe("order confirmed");
    expect(list<Order>("orders")).toHaveLength(1);
    expect(reload(checkout.id).paying).toBeUndefined();
  });

  test("an authorised amount other than the record's is held, never ordered", async () => {
    const checkout = ready();
    await prepareHostedPayment(checkout);
    expect(commerce.applyNotification(authorised(`${checkout.id}-s1`, TOTAL - 1))).toBe(
      "amount mismatch, no order",
    );
    expect(list<Order>("orders")).toHaveLength(0);
  });

  test("a refused card on the page keeps the page's hold: the shopper may try again there", async () => {
    const checkout = ready();
    await prepareHostedPayment(checkout);
    commerce.applyNotification(refused(`${checkout.id}-s1`));
    expect(reload(checkout.id).paying?.reference).toBe(`${checkout.id}-s1`);
    await expect(prepareHostedPayment(reload(checkout.id))).rejects.toThrow("already in progress");
    // The same page then pays: the later authorisation places the order.
    expect(commerce.applyNotification(authorised(`${checkout.id}-s1`))).toBe(
      "order placed from webhook",
    );
  });

  test("a webhook for a reference the store never made matches nothing", () => {
    expect(commerce.applyNotification(authorised("chk_unknown-s1"))).toBe("no matching payment");
    expect(list<Order>("orders")).toHaveLength(0);
  });
});
