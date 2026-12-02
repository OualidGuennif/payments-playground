// A guest's first name, last name and phone: required before a guest pays, kept on the checkout,
// the order and a guest record (storefront invariant 16).
// Spec: knowledge/components/adyen-agentic-commerce.md
import { beforeEach, describe, expect, test } from "bun:test";
import * as commerce from "./commerce";
import { handle } from "../api";
import { list } from "../core/db";
import {
  freshStore,
  GUEST,
  GUEST_DETAILS,
  GUEST_FORM,
  ORIGIN,
  randomIp,
  signUpCustomer,
} from "../testing/agent";
import { fake } from "../testing/fake-adyen";

const SOCKS = "velune-rib-socks-oat-one-size";
const items = [{ item: { id: SOCKS }, quantity: 1 }];
const lines = [{ variantId: SOCKS, quantity: 1 }];
const reload = (id: string) => commerce.loadCheckout(id, "browser");
const refusal = (fn: () => unknown): [number, string] | "passed" => {
  try {
    fn();
  } catch (error) {
    if (error instanceof commerce.CommerceError) return [error.status, error.msg.code];
    throw error;
  }
  return "passed";
};
const call = async (method: string, path: string, body?: unknown, cookie?: string) => {
  const response = await handle(
    new Request(`${ORIGIN}${path}`, {
      method,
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

beforeEach(() => freshStore());

describe("a guest's details", () => {
  test("names are trimmed and a phone is kept as + and digits", () => {
    const checkout = commerce.createCheckout({ line_items: items });
    const updated = commerce.setGuestContact(checkout, {
      email: " grace@example.com ",
      firstName: "  Grace  Brewster ",
      lastName: "Hopper",
      phone: "+33 (0)6 12-34.56 78",
    });
    expect(updated.buyer).toEqual({
      email: "grace@example.com",
      first_name: "Grace Brewster",
      last_name: "Hopper",
      phone_number: "+330612345678",
    });
    expect(commerce.phoneOf("06 12 34 56 78")).toBe("0612345678");
  });

  test("a missing or unreadable detail refuses the whole contact and keeps nothing", () => {
    const checkout = commerce.createCheckout({ line_items: items });
    const email = "grace@example.com";
    for (const wrong of [
      { firstName: "" },
      { lastName: "   " },
      { firstName: 42 },
      { firstName: "G".repeat(61) },
      { lastName: "<b>Hopper</b>" },
      { lastName: "Hop\u0007per" },
      { phone: undefined },
      { phone: "12345" },
      { phone: "1".repeat(16) },
      { phone: "call me" },
      { phone: "+33 6 12 34 56 78 ext. 4" },
    ])
      expect(
        refusal(() => commerce.setGuestContact(checkout, { email, ...GUEST_FORM, ...wrong })),
      ).toEqual([400, "invalid_buyer_details"]);
    expect(reload(checkout.id).buyer?.email).toBeUndefined();
    expect(list("guests")).toHaveLength(0);
  });

  test("the email is set once; the details alone complete a checkout that has its email", () => {
    const handed = commerce.createCheckout({ line_items: items, buyer: { email: GUEST.email } });
    // An agent's email stays: another one typed at the link is refused, the same one or none fits.
    expect(
      refusal(() =>
        commerce.setGuestContact(handed, { email: "other@example.com", ...GUEST_FORM }),
      ),
    ).toEqual([409, "email_set"]);
    const completed = commerce.setGuestContact(handed, GUEST_FORM);
    expect(completed.buyer).toEqual(GUEST);
    expect(refusal(() => commerce.setGuestContact(completed, GUEST_FORM))).toEqual([
      409,
      "email_set",
    ]);
    const empty = commerce.createCheckout({ line_items: items });
    expect(refusal(() => commerce.setGuestContact(empty, GUEST_FORM))).toEqual([
      400,
      "invalid_email",
    ]);
  });

  test("a guest's payment form does not open without the three; an account's does", async () => {
    const handed = commerce.createCheckout({ line_items: items, buyer: { email: GUEST.email } });
    await expect(commerce.startShopperSession(handed)).rejects.toMatchObject({
      status: 409,
      msg: { code: "missing_buyer_details" },
    });
    for (const missing of ["first_name", "last_name", "phone_number"] as const) {
      const partial = commerce.createCheckout({
        line_items: items,
        buyer: { ...GUEST, [missing]: undefined },
      });
      await expect(commerce.startShopperSession(partial)).rejects.toMatchObject({ status: 409 });
    }
    expect(fake.sessions).toHaveLength(0);
    const view = await call("GET", `/api/checkouts/${handed.id}`);
    expect(view.body.needsGuestDetails).toBe(true);

    const { cookie } = await signUpCustomer();
    const mine = await call("POST", "/api/checkouts", { lines }, cookie);
    const own = await call("GET", `/api/checkouts/${mine.body.id}`, undefined, cookie);
    expect(own.body.needsGuestDetails).toBe(false);
    const session = await call("POST", `/api/checkouts/${mine.body.id}/session`, undefined, cookie);
    expect(session.status).toBe(200);
  });

  test("the guest record is kept under the email and replaced when given again", () => {
    const first = commerce.createCheckout({ line_items: items });
    commerce.setGuestContact(first, { email: "Grace@Example.com", ...GUEST_FORM });
    const kept = commerce.guestByEmail("grace@example.com");
    expect(kept).toMatchObject({ ...GUEST_DETAILS, lastCheckoutId: first.id });
    const second = commerce.createCheckout({ line_items: items });
    commerce.setGuestContact(second, {
      email: "grace@example.com",
      firstName: "Grace",
      lastName: "Hopper",
      phone: "0611223344",
    });
    expect(list("guests")).toHaveLength(1);
    expect(commerce.guestByEmail("GRACE@example.com")).toMatchObject({
      id: kept?.id,
      first_name: "Grace",
      phone_number: "0611223344",
      lastCheckoutId: second.id,
      createdAt: kept?.createdAt,
    });
  });

  test("a typed email never reads a guest record back", async () => {
    const first = commerce.createCheckout({ line_items: items });
    commerce.setGuestContact(first, { email: GUEST.email, ...GUEST_FORM });
    const created = await call("POST", "/api/checkouts", { lines, email: GUEST.email });
    const view = await call("GET", `/api/checkouts/${created.body.id}`);
    expect(view.body.needsGuestDetails).toBe(true);
    expect(JSON.stringify(view.body)).not.toMatch(/Lovelace|612345678/);
    const alone = await call("POST", `/api/checkouts/${created.body.id}/email`, {
      email: GUEST.email,
    });
    expect([alone.status, alone.body.code]).toEqual([400, "invalid_buyer_details"]);
  });

  test("the order records the guest's details, and an agent's guest is kept at the order", async () => {
    const buyer = { ...GUEST, email: "agent.guest@example.com" };
    const checkout = commerce.createCheckout({ line_items: items, buyer });
    expect(commerce.guestByEmail(buyer.email)).toBeUndefined();
    const session = await commerce.startShopperSession(checkout);
    fake.session = {
      status: "completed",
      payments: [{ resultCode: "Authorised", pspReference: "PSPGUEST" }],
    };
    await commerce.finishShopperSession(reload(checkout.id), session.id, "r");
    const [order] = list<commerce.Order>("orders");
    expect(order?.buyer).toEqual(buyer);
    expect(commerce.guestByEmail(buyer.email)).toMatchObject(GUEST_DETAILS);
  });
});
