// The account's bag after an order (ADR-033): the order's own lines leave the account's copy when
// the order is written, once, with no browser; what was added since stays; and the outcome route
// tells a bag what became of its checkout, to the session that may read that checkout only.
// Spec: knowledge/components/account-bag.md
import { beforeEach, describe, expect, test } from "bun:test";
import { handle } from "../api";
import { customerOf } from "../accounts/account-api";
import { PRODUCTS, variantsOf } from "../catalog/catalog";
import { database, get, list, put } from "../core/db";
import { freshStore, GUEST, MCP, ORIGIN, randomIp, signUpCustomer } from "../testing/agent";
import { fake } from "../testing/fake-adyen";
import { saveCheckout } from "./checkouts";
import * as commerce from "./commerce";
import { prepareHostedPayment } from "./hosted";
import type { Cart, Checkout, Order } from "./model";

const PIECES = PRODUCTS.flatMap((p) => variantsOf(p).slice(0, 1)).map((v) => v.id);
const [SOCKS, TRENCH] = [PIECES[0] as string, PIECES[1] as string];
const CONTACT = {
  first_name: "Ada",
  last_name: "Lovelace",
  email: "ada.lovelace@example.com",
  phone: "+33 6 12 34 56 78",
};

// biome-ignore lint/suspicious/noExplicitAny: test answers are read loosely.
type Body = Record<string, any>;
type Line = { variantId: string; quantity: number };

async function request(method: string, path: string, cookie?: string, body?: unknown) {
  const response = await handle(
    new Request(`${ORIGIN}${path}`, {
      method,
      headers: {
        "x-forwarded-for": randomIp(),
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
        ...(cookie ? { cookie } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      redirect: "manual",
    }),
  );
  const text = await response.text();
  return { status: response.status, body: (text ? JSON.parse(text) : {}) as Body };
}
const step = (name: string, input: Record<string, unknown>, cookie?: string) =>
  request("POST", `/api/conversation/${name}`, cookie, input);
const bag = (cookie?: string) => request("GET", "/api/account/bag", cookie);
const save = (cookie: string, lines: Line[], settled?: string[]) =>
  request("PUT", "/api/account/bag", cookie, { lines, ...(settled ? { settled } : {}) });
const outcome = (id: string, cookie?: string) =>
  request("GET", `/api/checkouts/${id}/outcome`, cookie);
const stored = (id: string) => get<Checkout>("checkouts", id)!;

// A checkout begun from these bag lines on the page's route, brought to its payment page: a
// pickup point, so no address is needed.
async function toPayment(lines: Line[], cookie?: string) {
  const begun = await step(
    "begin_checkout",
    { lines, ...(cookie ? {} : { mode: "guest" }) },
    cookie,
  );
  const id = begun.body.checkout.checkout_id as string;
  let revision = begun.body.checkout.revision as string;
  if (!cookie)
    revision = (await step("set_checkout_contact", { checkout_id: id, revision, ...CONTACT })).body
      .checkout.revision;
  const options = (await step("list_delivery_options", { checkout_id: id }, cookie)).body.options;
  const pickup = options.find((o: { requires_address: boolean }) => !o.requires_address);
  const chosen = await step(
    "select_delivery_option",
    { checkout_id: id, revision, option_id: pickup.id },
    cookie,
  );
  const total = chosen.body.checkout.totals.total as number;
  const prepared = await step(
    "prepare_payment",
    { checkout_id: id, revision: chosen.body.checkout.revision, confirmed_total: total },
    cookie,
  );
  expect(prepared.body.checkout.status).toBe("action_required");
  return { id, total };
}

// Adyen's answer for the hosted page, read when the shopper comes back: from any browser, with no
// session of the store's.
async function payByReturn(id: string, total: number) {
  fake.session = {
    status: "completed",
    payments: [{ resultCode: "Authorised", pspReference: "PSPHOSTED", amount: total }],
  };
  expect(
    (await request("GET", `/api/checkouts/${id}/paid?sessionId=CS_${id}-s1&sessionResult=r`))
      .status,
  ).toBe(303);
}
const webhook = (id: string, total: number) =>
  commerce.applyNotification({
    eventCode: "AUTHORISATION",
    success: "true",
    merchantReference: `${id}-s1`,
    pspReference: "PSPHOSTED",
    amount: { currency: "EUR", value: total },
  } as never);

beforeEach(() => freshStore());

describe("an account's order takes its own lines out of the account's bag", () => {
  test("paid on another device, with no browser of the store's: the bought lines are gone", async () => {
    const ada = await signUpCustomer();
    const lines = [
      { variantId: SOCKS, quantity: 2 },
      { variantId: TRENCH, quantity: 1 },
    ];
    await save(ada.cookie, lines, []);
    const { id, total } = await toPayment(lines, ada.cookie);
    // Nothing leaves for a link made, or a payment page that only waits.
    expect((await bag(ada.cookie)).body.lines).toEqual(lines);
    await payByReturn(id, total);
    const after = await bag(ada.cookie);
    expect(after.body.lines).toEqual([]);
    expect(after.body.settled).toEqual([id]);
    const order = get<Order>("orders", stored(id).orderId!)!;
    expect([order.status, order.bagSettled]).toEqual(["authorised", true]);
    // The order itself stays whole and readable.
    expect(order.lines.map((l) => [l.variantId, l.quantity])).toEqual([
      [SOCKS, 2],
      [TRENCH, 1],
    ]);
  });

  test("a piece or units added to the bag after the checkout stay", async () => {
    const ada = await signUpCustomer();
    await save(ada.cookie, [{ variantId: SOCKS, quantity: 1 }], []);
    const { id, total } = await toPayment([{ variantId: SOCKS, quantity: 1 }], ada.cookie);
    await save(
      ada.cookie,
      [
        { variantId: SOCKS, quantity: 3 },
        { variantId: TRENCH, quantity: 1 },
      ],
      [],
    );
    await payByReturn(id, total);
    expect((await bag(ada.cookie)).body.lines).toEqual([
      { variantId: SOCKS, quantity: 2 },
      { variantId: TRENCH, quantity: 1 },
    ]);
  });

  test("a piece removed, then added again, is a new piece: the order does not take it", async () => {
    const ada = await signUpCustomer();
    const lines = [
      { variantId: SOCKS, quantity: 1 },
      { variantId: TRENCH, quantity: 1 },
    ];
    await save(ada.cookie, lines, []);
    const { id, total } = await toPayment(lines, ada.cookie);
    await save(ada.cookie, [{ variantId: TRENCH, quantity: 1 }], []);
    expect(stored(id).bagUnits).toEqual([{ variantId: TRENCH, quantity: 1 }]);
    await save(ada.cookie, lines, []);
    // The ledger never rises: the socks put back are not the checkout's.
    expect(stored(id).bagUnits).toEqual([{ variantId: TRENCH, quantity: 1 }]);
    await payByReturn(id, total);
    expect((await bag(ada.cookie)).body.lines).toEqual([{ variantId: SOCKS, quantity: 1 }]);
  });

  test("the bag sent to the checkout again is the checkout's whole bag again", async () => {
    const ada = await signUpCustomer();
    const lines = [{ variantId: SOCKS, quantity: 2 }];
    await save(ada.cookie, lines, []);
    const begun = await step("begin_checkout", { lines }, ada.cookie);
    const id = begun.body.checkout.checkout_id as string;
    await save(ada.cookie, [{ variantId: SOCKS, quantity: 1 }], []);
    expect(stored(id).bagUnits).toEqual([{ variantId: SOCKS, quantity: 1 }]);
    const again = await step(
      "begin_checkout",
      { checkout_id: id, lines: [{ variantId: SOCKS, quantity: 1 }] },
      ada.cookie,
    );
    expect(again.body.checkout.items[0].quantity).toBe(1);
    expect(stored(id).bagUnits).toBeUndefined();
  });

  test("a webhook, its replay and the shopper's return settle once", async () => {
    const ada = await signUpCustomer();
    await save(ada.cookie, [{ variantId: SOCKS, quantity: 3 }], []);
    const { id, total } = await toPayment([{ variantId: SOCKS, quantity: 1 }], ada.cookie);
    // The bag kept three pairs; the checkout was sent one, and its ledger says one.
    await save(ada.cookie, [{ variantId: SOCKS, quantity: 3 }], []);
    expect(webhook(id, total)).toBe("order placed from webhook");
    expect(webhook(id, total)).toBe("order confirmed");
    await payByReturn(id, total);
    await step("get_checkout_status", { checkout_id: id }, ada.cookie);
    expect(list<Order>("orders")).toHaveLength(1);
    const after = await bag(ada.cookie);
    expect(after.body.lines).toEqual([{ variantId: SOCKS, quantity: 2 }]);
    expect(after.body.settled).toEqual([id]);
  });

  test("an order written whose settlement did not finish is settled at the next read of the bag", async () => {
    const ada = await signUpCustomer();
    const lines = [{ variantId: SOCKS, quantity: 1 }];
    await save(ada.cookie, lines, []);
    const { id, total } = await toPayment(lines, ada.cookie);
    await payByReturn(id, total);
    // As a crash between the two writes would leave it: the order there, the bag untouched.
    const customer = customerOf(new Request(ORIGIN, { headers: { cookie: ada.cookie } }))!;
    const order = get<Order>("orders", stored(id).orderId!)!;
    put("bags", customer.id, { lines, updatedAt: new Date().toISOString() });
    put<Order>("orders", order.id, { ...order, bagSettled: false });
    const read = await bag(ada.cookie);
    expect([read.body.lines, read.body.settled]).toEqual([[], [id]]);
    expect(get<Order>("orders", order.id)!.bagSettled).toBe(true);
  });

  test("a browser that saves an older copy loses the settled pieces; a bag that joins the account loses none", async () => {
    const ada = await signUpCustomer();
    const lines = [{ variantId: SOCKS, quantity: 1 }];
    await save(ada.cookie, lines, []);
    const { id, total } = await toPayment(lines, ada.cookie);
    await payByReturn(id, total);
    // A second browser, signed in to the account, never saw the order: its copy still has them.
    const stale = await save(ada.cookie, [...lines, { variantId: TRENCH, quantity: 1 }], []);
    expect(stale.body.lines).toEqual([{ variantId: TRENCH, quantity: 1 }]);
    expect(stale.body.settled).toEqual([id]);
    // That browser now names the settlement: its later saves are kept as they are.
    const later = await save(ada.cookie, lines, [id]);
    expect(later.body.lines).toEqual(lines);
    // A guest's bag joining the account names none: the same piece, chosen again, is kept.
    const joined = await save(ada.cookie, lines);
    expect(joined.body.lines).toEqual(lines);
  });

  test("an agent's own checkout, or a guest's, moves no account's bag", async () => {
    const ada = await signUpCustomer();
    const lines = [{ variantId: SOCKS, quantity: 1 }];
    await save(ada.cookie, lines, []);
    const guest = await toPayment(lines);
    await payByReturn(guest.id, guest.total);
    expect(get<Order>("orders", stored(guest.id).orderId!)!.bagSettled).toBeUndefined();
    // The account's agent pays lines it named itself, through its own channel.
    const customer = customerOf(new Request(ORIGIN, { headers: { cookie: ada.cookie } }))!;
    const agents = commerce.createCheckout({ line_items: [{ item: { id: SOCKS }, quantity: 1 }] });
    const owned = saveCheckout({ ...agents, customerId: customer.id });
    expect(commerce.fromBag(owned)).toBe(false);
    expect((await bag(ada.cookie)).body).toMatchObject({ lines, settled: [] });
  });

  test("the settlement's trace counts pieces and names no one", async () => {
    const ada = await signUpCustomer();
    const lines = [{ variantId: SOCKS, quantity: 2 }];
    await save(ada.cookie, lines, []);
    const { id, total } = await toPayment(lines, ada.cookie);
    await payByReturn(id, total);
    const rows = database()
      .query("select path, detail from trace where method = 'SETTLE'")
      .all() as { path: string; detail: string }[];
    expect(rows).toHaveLength(1);
    expect(JSON.parse(rows[0]!.detail)).toEqual({ pieces: 2 });
    expect(JSON.stringify(rows)).not.toContain(ada.email);
  });
});

describe("what a bag may learn of its checkout", () => {
  test("a guest's checkout: open while it waits, then paid with the order's own lines", async () => {
    const lines = [{ variantId: SOCKS, quantity: 2 }];
    const { id, total } = await toPayment(lines);
    expect((await outcome(id)).body).toEqual({ state: "open" });
    await payByReturn(id, total);
    const paid = await outcome(id);
    expect(paid.body).toEqual({ state: "paid", lines });
    // Nothing of the buyer rides along.
    expect(JSON.stringify(paid.body)).not.toMatch(/ada|lovelace|\+33/i);
  });

  test("a canceled or expired checkout is gone: nothing leaves a bag for it", async () => {
    const begun = await step("begin_checkout", {
      mode: "guest",
      lines: [{ variantId: SOCKS, quantity: 1 }],
    });
    const id = begun.body.checkout.checkout_id as string;
    saveCheckout({ ...stored(id), expiresAt: new Date(Date.now() - 1000).toISOString() });
    expect((await outcome(id)).body).toEqual({ state: "gone" });
    const other = await step("begin_checkout", {
      mode: "guest",
      lines: [{ variantId: SOCKS, quantity: 1 }],
    });
    saveCheckout({ ...stored(other.body.checkout.checkout_id), phase: "canceled" });
    expect((await outcome(other.body.checkout.checkout_id)).body).toEqual({ state: "gone" });
  });

  test("an account's checkout answers that account's session only; an id opens nothing", async () => {
    const ada = await signUpCustomer();
    const grace = await signUpCustomer();
    const lines = [{ variantId: SOCKS, quantity: 1 }];
    const { id, total } = await toPayment(lines, ada.cookie);
    await payByReturn(id, total);
    expect((await outcome(id, ada.cookie)).body).toEqual({ state: "paid", lines });
    // Signed out: unknown, so the bag's ledger waits for the sign-in and nothing leaves.
    const signedOut = await outcome(id);
    expect([signedOut.status, signedOut.body]).toEqual([401, { state: "unknown" }]);
    expect((await outcome(id, grace.cookie)).body).toEqual({ state: "gone" });
    expect((await outcome("chk_never_made")).body).toEqual({ state: "gone" });
    expect((await request("GET", "/api/checkouts/not%20an%20id/outcome")).status).toBe(400);
  });
});

// The remote MCP's basket is a UCP cart: the same rule, for the cart its checkout was made from.
describe("an agent's cart after its order", () => {
  async function mcp(name: string, args: Record<string, unknown>): Promise<Body> {
    const response = await handle(
      new Request(MCP, {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": randomIp() },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name, arguments: args },
        }),
      }),
    );
    const raw = (await response.json()) as Body;
    return raw.result?.structuredContent ?? raw;
  }
  const items = (...lines: [string, number][]) =>
    lines.map(([id, quantity]) => ({ item: { id }, quantity }));
  const held = (cart: Body) =>
    cart.line_items.map((l: Body) => [l.item.id, l.quantity]) as [string, number][];

  // A guest's cart taken to its payment page through the conversation's steps.
  async function cartToPayment(...lines: [string, number][]) {
    const cart = await mcp("create_cart", { cart: { line_items: items(...lines) } });
    const begun = await mcp("begin_checkout", { mode: "guest", cart_id: cart.id });
    const id = begun.checkout.checkout_id as string;
    const contact = await mcp("set_checkout_contact", {
      checkout_id: id,
      revision: begun.checkout.revision,
      ...CONTACT,
    });
    const options = (await mcp("list_delivery_options", { checkout_id: id })).options;
    const pickup = options.find((o: { requires_address: boolean }) => !o.requires_address);
    const chosen = await mcp("select_delivery_option", {
      checkout_id: id,
      revision: contact.checkout.revision,
      option_id: pickup.id,
    });
    const total = chosen.checkout.totals.total as number;
    await mcp("prepare_payment", {
      checkout_id: id,
      revision: chosen.checkout.revision,
      confirmed_total: total,
    });
    return { cartId: cart.id as string, id, total };
  }

  test("the paid lines are out of the cart the agent reads next; a piece added since stays", async () => {
    const { cartId, id, total } = await cartToPayment([SOCKS, 2]);
    expect(stored(id).cartId).toBe(cartId);
    // A page that only waits takes nothing.
    expect(held(await mcp("get_cart", { id: cartId }))).toEqual([[SOCKS, 2]]);
    await mcp("update_cart", { id: cartId, cart: { line_items: items([SOCKS, 3], [TRENCH, 1]) } });
    await payByReturn(id, total);
    expect(held(await mcp("get_cart", { id: cartId }))).toEqual([
      [SOCKS, 1],
      [TRENCH, 1],
    ]);
    expect((await mcp("get_checkout_status", { checkout_id: id })).checkout.status).toBe(
      "payment_confirmed",
    );
  });

  test("a line removed from the cart, then added again, is a new one", async () => {
    const { cartId, id, total } = await cartToPayment([SOCKS, 1], [TRENCH, 1]);
    await mcp("update_cart", { id: cartId, cart: { line_items: items([TRENCH, 1]) } });
    await mcp("update_cart", { id: cartId, cart: { line_items: items([TRENCH, 1], [SOCKS, 1]) } });
    await payByReturn(id, total);
    expect(held(await mcp("get_cart", { id: cartId }))).toEqual([[SOCKS, 1]]);
  });

  test("a webhook, its replay and the return settle the cart once, and no second order is made", async () => {
    const { cartId, id, total } = await cartToPayment([SOCKS, 1]);
    await mcp("update_cart", { id: cartId, cart: { line_items: items([SOCKS, 3]) } });
    expect(webhook(id, total)).toBe("order placed from webhook");
    expect(webhook(id, total)).toBe("order confirmed");
    await payByReturn(id, total);
    expect(held(await mcp("get_cart", { id: cartId }))).toEqual([[SOCKS, 2]]);
    expect(get<Cart>("carts", cartId)!.settled).toEqual([id]);
    expect(list<Order>("orders")).toHaveLength(1);
  });

  test("a checkout made from the cart by UCP's own create_checkout settles it the same way", async () => {
    const cart = commerce.createCart({ line_items: items([SOCKS, 2], [TRENCH, 1]) });
    const made = commerce.createCheckout({ cart_id: cart.id, buyer: GUEST });
    const ready = saveCheckout({
      ...made,
      delivery: { method: "pickup", placeId: "relay-daumesnil" },
    });
    const heldCheckout = await prepareHostedPayment(ready);
    const total = get<{ amount: number }>("payments", `${heldCheckout.id}-s1`)!.amount;
    expect(webhook(heldCheckout.id, total)).toBe("order placed from webhook");
    expect(get<Cart>("carts", cart.id)!.lines).toEqual([]);
    // An order written whose settlement did not finish is settled when the cart is read.
    const order = get<Order>("orders", stored(heldCheckout.id).orderId!)!;
    put<Cart>("carts", cart.id, { ...cart, settled: undefined });
    put<Order>("orders", order.id, { ...order, bagSettled: false });
    expect(commerce.loadCart(cart.id).lines).toEqual([]);
    expect(get<Order>("orders", order.id)!.bagSettled).toBe(true);
  });

  test("a checkout made from lines the agent named has no cart, and settles none", async () => {
    const cart = await mcp("create_cart", { cart: { line_items: items([SOCKS, 1]) } });
    const { id, total } = await toPayment([{ variantId: SOCKS, quantity: 1 }]);
    await payByReturn(id, total);
    expect(held(await mcp("get_cart", { id: cart.id }))).toEqual([[SOCKS, 1]]);
  });
});
