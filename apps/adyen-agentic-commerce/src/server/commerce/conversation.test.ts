// The conversational checkout, through its two doors: the remote MCP (a bearer token or none) and
// the page's route (the session cookie or none). One set of steps, one answer, one status.
// Spec: knowledge/components/conversational-checkout.md
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { saveCheckout } from "./checkouts";
import * as commerce from "./commerce";
import { handle } from "../api";
import { database, get, list } from "../core/db";
import { DEFAULT_DELIVERY } from "../../lib/delivery";
import { freshStore, MCP, ORIGIN, randomIp, signUpCustomer, TestAgent } from "../testing/agent";
import { fake } from "../testing/fake-adyen";
import type { Checkout, Order, PaymentRecord } from "./model";

const SOCKS = "velune-rib-socks-oat-one-size"; // 1200; standard 495, express 995, pickup free
const items = [{ item: { id: SOCKS }, quantity: 1 }];
const lines = [{ variantId: SOCKS, quantity: 1 }];
const CONTACT = {
  first_name: "Ada",
  last_name: "Lovelace",
  email: "ada.lovelace@example.com",
  phone: "+33 6 12 34 56 78",
};
const ADDRESS = {
  name: "Ada Lovelace",
  street: "12 rue de la Paix",
  postal_code: "75002",
  city: "Paris",
  country: "FR",
};
const PAID = (amount: number) => ({
  status: "completed",
  payments: [{ resultCode: "Authorised", pspReference: "PSPHOSTED", amount }],
});

// biome-ignore lint/suspicious/noExplicitAny: test answers are read loosely.
type Body = Record<string, any>;
type Answer = { status: number; body: Body; isError?: boolean; raw: Body; headers: Headers };

// The remote MCP: a guest with no token, or a connection's token. `host` plays ChatGPT's keys.
async function mcp(
  name: string,
  args: Record<string, unknown>,
  token?: string,
  host = false,
): Promise<Answer> {
  const response = await handle(
    new Request(MCP, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": randomIp(),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name, arguments: args, ...(host ? { _meta: { "openai/locale": "en" } } : {}) },
      }),
    }),
  );
  const raw = (await response.json()) as Body;
  return {
    status: response.status,
    body: raw.result?.structuredContent ?? raw,
    isError: raw.result?.isError,
    raw,
    headers: response.headers,
  };
}

// The page's route: the store's session cookie or none.
async function page(
  name: string,
  input: Record<string, unknown>,
  cookie?: string,
  headers: Record<string, string> = {},
): Promise<Answer> {
  const response = await handle(
    new Request(`${ORIGIN}/api/conversation/${name}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": randomIp(),
        ...(cookie ? { cookie } : {}),
        ...headers,
      },
      body: JSON.stringify(input),
    }),
  );
  const raw = (await response.json()) as Body;
  return { status: response.status, body: raw, raw, headers: response.headers };
}

const back = (id: string, query: string) =>
  handle(
    new Request(`${ORIGIN}/api/checkouts/${id}/paid${query}`, {
      headers: { "x-forwarded-for": randomIp() },
    }),
  );
const stored = (id: string) => get<Checkout>("checkouts", id)!;
const traces = () =>
  JSON.stringify(database().query("select path, detail from trace").all() as unknown[]);

beforeEach(() => freshStore());

// A guest's checkout brought to the review step through one door.
async function toReview(call: (name: string, input: Record<string, unknown>) => Promise<Answer>) {
  const begun = await call("begin_checkout", { mode: "guest" });
  const id = begun.body.checkout.checkout_id as string;
  const contact = await call("set_checkout_contact", {
    checkout_id: id,
    revision: begun.body.checkout.revision,
    ...CONTACT,
  });
  const chosen = await call("select_delivery_option", {
    checkout_id: id,
    revision: contact.body.checkout.revision,
    option_id: "standard",
  });
  const placed = await call("set_checkout_destination", {
    checkout_id: id,
    revision: chosen.body.checkout.revision,
    address: ADDRESS,
  });
  return { id, begun, contact, chosen, placed, view: placed.body.checkout as Body };
}
const guestMcp = (name: string, input: Record<string, unknown>) =>
  mcp(name, name === "begin_checkout" ? { ...input, line_items: items } : input);
const guestPage = (name: string, input: Record<string, unknown>) =>
  page(name, name === "begin_checkout" ? { ...input, lines } : input);

describe("the mode is the shopper's word, asked once", () => {
  test("with no mode from a signed-out caller nothing is made, in either channel", async () => {
    for (const answer of [
      await mcp("begin_checkout", { line_items: items }),
      await page("begin_checkout", { lines }),
    ]) {
      expect(answer.status === 200 || answer.status === 409).toBe(true);
      expect(answer.body.error.code).toBe("checkout_mode_required");
      expect(answer.body.error.choices).toEqual(["sign_in", "sign_up", "guest"]);
      expect(answer.body.checkout).toBeUndefined();
    }
    expect(list<Checkout>("checkouts")).toHaveLength(0);
    expect(fake.sessions).toHaveLength(0);
  });

  test("guest is always open, and the mode is not asked again on that checkout", async () => {
    const begun = await mcp("begin_checkout", { mode: "guest", line_items: items });
    expect(begun.body.checkout.mode).toBe("guest");
    expect(begun.body.checkout.step).toBe("contact");
    expect(begun.body.checkout.next_action.type).toBe("collect_contact");
    const again = await mcp("begin_checkout", { checkout_id: begun.body.checkout.checkout_id });
    expect(again.body.checkout.checkout_id).toBe(begun.body.checkout.checkout_id);
    expect(list<Checkout>("checkouts")).toHaveLength(1);
  });

  test("an email or a phone never chooses an account", async () => {
    const { email } = await signUpCustomer();
    const begun = await mcp("begin_checkout", { mode: "guest", line_items: items });
    const answer = await mcp("set_checkout_contact", {
      checkout_id: begun.body.checkout.checkout_id,
      revision: begun.body.checkout.revision,
      email,
    });
    expect(answer.body.checkout.mode).toBe("guest");
    expect(answer.body.checkout.signed_in).toBe(false);
    expect(stored(begun.body.checkout.checkout_id).customerId).toBeUndefined();
  });

  test("an empty bag begins nothing", async () => {
    const answer = await page("begin_checkout", { mode: "guest", lines: [] });
    expect(answer.body.error.code).toBe("empty_checkout");
    expect(list<Checkout>("checkouts")).toHaveLength(0);
  });
});

describe("a guest, from the bag to a paid order", () => {
  test("through the remote MCP: contact, delivery, address, the total, the page, the order", async () => {
    const { id, begun, contact, chosen, view } = await toReview(guestMcp);
    expect(begun.body.checkout.missing).toContain("contact.email");
    expect(contact.body.checkout.step).toBe("delivery");
    expect(chosen.body.checkout.step).toBe("destination");
    expect(view.step).toBe("review");
    expect(view.next_action.type).toBe("confirm_total");
    expect(view.totals).toEqual({
      currency: "EUR",
      subtotal: 1200,
      discount: 0,
      delivery: 495,
      total: 1695,
    });
    const prepared = await mcp("prepare_payment", {
      checkout_id: id,
      revision: view.revision,
      confirmed_total: 1695,
    });
    expect(prepared.body.checkout.status).toBe("action_required");
    const next = prepared.body.checkout.next_action;
    expect(next.type).toBe("open_payment_page");
    expect(next.url.startsWith("https://")).toBe(true);
    expect(Date.parse(next.expires_at)).toBeGreaterThan(Date.now());
    // Preparing charged nothing and placed nothing.
    expect(fake.payments).toHaveLength(0);
    expect(list<Order>("orders")).toHaveLength(0);
    // The link is opened in another browser: no cookie, no token. Adyen then answers.
    fake.session = PAID(1695);
    expect((await back(id, `?sessionId=CS_${id}-s1&sessionResult=r`)).status).toBe(303);
    const status = await mcp("get_checkout_status", { checkout_id: id });
    expect(status.body.checkout.status).toBe("payment_confirmed");
    expect(status.body.checkout.step).toBe("done");
    expect(status.body.checkout.order.status).toBe("authorised");
    expect(get<Order>("orders", status.body.checkout.order.id)!.total).toBe(1695);
  });

  test("through the page's route, the same steps answer the same way", async () => {
    const viaMcp = await toReview(guestMcp);
    const viaPage = await toReview(guestPage);
    const shape = (view: Body) => ({
      ...view,
      checkout_id: "",
      revision: "",
      expires_at: "",
    });
    expect(shape(viaPage.view)).toEqual(shape(viaMcp.view));
    const prepared = await page("prepare_payment", {
      checkout_id: viaPage.id,
      revision: viaPage.view.revision,
      confirmed_total: 1695,
    });
    expect(prepared.body.checkout.next_action.type).toBe("open_payment_page");
    expect(stored(viaPage.id).channel).toBe("web");
    expect(stored(viaMcp.id).channel).toBe("agent");
  });

  // Seen in a browser, 2026-12-04: the checkout page named the demo's home for an order that
  // ships to the address given in the conversation.
  test("the checkout page says where the conversation's address ships, and its own form ships there too", async () => {
    const { id } = await toReview(guestPage);
    const read = async () =>
      (await (
        await handle(
          new Request(`${ORIGIN}/api/checkouts/${id}`, {
            headers: { "x-forwarded-for": randomIp() },
          }),
        )
      ).json()) as Body;
    const view = await read();
    // The town alone: the page is reached by the checkout's link, which is no proof of who reads.
    expect(view.shipsTo).toBe("75002 Paris");
    expect(JSON.stringify(view)).not.toContain(ADDRESS.street);
    // Paid in the page's form instead of on Adyen's page: the order ships where the shopper said.
    const session = await handle(
      new Request(`${ORIGIN}/api/checkouts/${id}/session`, {
        method: "POST",
        headers: { "x-forwarded-for": randomIp() },
      }),
    );
    expect(session.status).toBe(200);
    const record = list<PaymentRecord>("payments").find((p) => p.checkoutId === id)!;
    expect(record.shipTo).toEqual({
      name: ADDRESS.name,
      street: ADDRESS.street,
      postalCode: ADDRESS.postal_code,
      city: ADDRESS.city,
      country: ADDRESS.country,
    });
    // A delivery chosen on the page replaces the conversation's address, as the page then shows.
    await handle(
      new Request(`${ORIGIN}/api/checkouts/${id}/delivery`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": randomIp() },
        body: JSON.stringify({ method: "pickup", placeId: "relay-daumesnil" }),
      }),
    );
    expect((await read()).shipsTo).toBeUndefined();
  });

  test("a pickup point needs no address", async () => {
    const begun = await mcp("begin_checkout", { mode: "guest", line_items: items });
    const id = begun.body.checkout.checkout_id;
    const contact = await mcp("set_checkout_contact", {
      checkout_id: id,
      revision: begun.body.checkout.revision,
      ...CONTACT,
    });
    const listed = await mcp("list_delivery_options", { checkout_id: id });
    const pickup = listed.body.options.find((o: Body) => o.id.startsWith("pickup:"));
    expect(pickup.requires_address).toBe(false);
    expect(pickup.amount).toBe(0);
    const chosen = await mcp("select_delivery_option", {
      checkout_id: id,
      revision: contact.body.checkout.revision,
      option_id: pickup.id,
    });
    expect(chosen.body.checkout.step).toBe("review");
    expect(chosen.body.checkout.totals.total).toBe(1200);
    expect(chosen.body.checkout.destination).toBeUndefined();
  });

  test("the options are the store's own: ids, minor units, currency, estimate, validity", async () => {
    const begun = await mcp("begin_checkout", { mode: "guest", line_items: items });
    const listed = await mcp("list_delivery_options", {
      checkout_id: begun.body.checkout.checkout_id,
    });
    const options = listed.body.options as Body[];
    expect(
      options.slice(0, 2).map((o) => [o.id, o.amount, o.requires_address, o.estimate]),
    ).toEqual([
      ["standard", 495, true, "3 to 5 working days"],
      ["express", 995, true, "Next working day"],
    ]);
    expect(options.filter((o) => o.id.startsWith("pickup:")).length).toBeGreaterThan(0);
    // What the options share is said once, and the list names the revision to choose with.
    expect(listed.body.currency).toBe("EUR");
    expect(Date.parse(listed.body.valid_until)).toBeGreaterThan(Date.now());
    expect(listed.body.revision).toBe(begun.body.checkout.revision);
    expect(listed.body.selected).toBeUndefined();
    // Short enough for a browser agent's output budget (1.5K characters).
    expect(JSON.stringify(listed.body).length).toBeLessThanOrEqual(1500);
    const chosen = await mcp("select_delivery_option", {
      checkout_id: listed.body.checkout_id,
      revision: listed.body.revision,
      option_id: "express",
    });
    expect(chosen.body.checkout.totals.total).toBe(2195);
    const again = await mcp("list_delivery_options", { checkout_id: listed.body.checkout_id });
    expect(again.body.selected).toBe("express");
  });
});

describe("what a step refuses", () => {
  test("a refused contact names the field and the problem, never the value", async () => {
    const begun = await mcp("begin_checkout", { mode: "guest", line_items: items });
    const answer = await mcp("set_checkout_contact", {
      checkout_id: begun.body.checkout.checkout_id,
      revision: begun.body.checkout.revision,
      first_name: "Ada",
      email: "not-an-email-4821",
      phone: "phone-4821",
    });
    expect(answer.isError).toBe(true);
    expect(answer.body.error.code).toBe("invalid_contact");
    expect(answer.body.error.fields).toEqual([
      { field: "email", problem: "invalid" },
      { field: "phone", problem: "invalid" },
    ]);
    expect(JSON.stringify(answer.raw)).not.toContain("4821");
    // Nothing of a refused call is kept, the valid field included.
    expect(stored(begun.body.checkout.checkout_id).buyer).toBeUndefined();
  });

  test("the view and the traces never carry a contact or a street whole", async () => {
    const { id, view } = await toReview(guestMcp);
    const status = await mcp("get_checkout_status", { checkout_id: id });
    const said = JSON.stringify([view, status.raw]);
    const kept = traces();
    for (const secret of [
      CONTACT.email,
      "Lovelace",
      "12 34 56 78",
      "33612345678",
      ADDRESS.street,
    ]) {
      expect(said).not.toContain(secret);
      expect(kept).not.toContain(secret);
    }
    expect(view.contact.email).toContain("@");
    expect(view.destination).toEqual({ postal_code: "75002", city: "Paris", country: "FR" });
  });

  test("a stale revision changes nothing; the same call sent again is already so", async () => {
    const begun = await mcp("begin_checkout", { mode: "guest", line_items: items });
    const id = begun.body.checkout.checkout_id;
    const first = await mcp("set_checkout_contact", {
      checkout_id: id,
      revision: begun.body.checkout.revision,
      ...CONTACT,
    });
    // A retry of the same call after a lost answer, under the old revision.
    const retry = await mcp("set_checkout_contact", {
      checkout_id: id,
      revision: begun.body.checkout.revision,
      ...CONTACT,
    });
    expect(retry.body.checkout.revision).toBe(first.body.checkout.revision);
    const stale = await mcp("select_delivery_option", {
      checkout_id: id,
      revision: begun.body.checkout.revision,
      option_id: "express",
    });
    expect(stale.body.error.code).toBe("stale_revision");
    expect(stale.body.checkout.revision).toBe(first.body.checkout.revision);
    expect(stored(id).delivery).toBeUndefined();
  });

  test("an option the store does not offer, a country it does not deliver to", async () => {
    const begun = await mcp("begin_checkout", { mode: "guest", line_items: items });
    const id = begun.body.checkout.checkout_id;
    const { revision } = begun.body.checkout;
    for (const option_id of ["free", "pickup:nowhere", ""]) {
      const answer = await mcp("select_delivery_option", { checkout_id: id, revision, option_id });
      expect(answer.body.error.code).toBe("delivery_option_unavailable");
    }
    const far = await mcp("set_checkout_destination", {
      checkout_id: id,
      revision,
      address: { ...ADDRESS, country: "US", postal_code: "10001" },
    });
    expect(far.body.error.code).toBe("unsupported_country");
    const partial = await mcp("set_checkout_destination", {
      checkout_id: id,
      revision,
      address: { street: "12 rue de la Paix" },
    });
    expect(partial.body.error.code).toBe("invalid_destination");
    expect(partial.body.error.fields.map((f: Body) => f.field)).toContain("address.city");
    expect(stored(id).shipTo).toBeUndefined();
  });

  test("a total the shopper did not confirm prepares nothing", async () => {
    const { id, view } = await toReview(guestMcp);
    const answer = await mcp("prepare_payment", {
      checkout_id: id,
      revision: view.revision,
      confirmed_total: 1200,
    });
    expect(answer.body.error.code).toBe("total_changed");
    expect(answer.body.checkout.totals.total).toBe(1695);
    expect(fake.sessions).toHaveLength(0);
    expect(stored(id).paying).toBeUndefined();
  });

  test("a checkout that lacks something prepares nothing and says what", async () => {
    const begun = await mcp("begin_checkout", { mode: "guest", line_items: items });
    const answer = await mcp("prepare_payment", {
      checkout_id: begun.body.checkout.checkout_id,
      revision: begun.body.checkout.revision,
      confirmed_total: 1695,
    });
    expect(answer.body.error.code).toBe("missing_contact");
    expect(answer.body.error.fields.map((f: Body) => f.field)).toEqual([
      "first_name",
      "last_name",
      "email",
      "phone",
    ]);
    expect(fake.sessions).toHaveLength(0);
  });

  test("an expired checkout takes no step", async () => {
    const { id, view } = await toReview(guestMcp);
    saveCheckout({ ...stored(id), expiresAt: new Date(Date.now() - 1000).toISOString() });
    const status = await mcp("get_checkout_status", { checkout_id: id });
    expect(status.body.checkout.status).toBe("expired");
    const answer = await mcp("prepare_payment", {
      checkout_id: id,
      revision: status.body.checkout.revision,
      confirmed_total: view.totals.total,
    });
    expect(answer.body.error.code).toBe("checkout_expired");
    expect(fake.sessions).toHaveLength(0);
  });

  test("no step takes a credential or card data: an unknown field is refused whole", async () => {
    const begun = await mcp("begin_checkout", { mode: "guest", line_items: items });
    const id = begun.body.checkout.checkout_id;
    const { revision } = begun.body.checkout;
    for (const extra of [{ password: "x" }, { otp: "123456" }, { card_number: "4111" }]) {
      const answer = await mcp("set_checkout_contact", {
        checkout_id: id,
        revision,
        first_name: "Ada",
        ...extra,
      });
      expect(answer.body.error.code).toBe("invalid_request");
    }
    expect(stored(id).buyer).toBeUndefined();
  });
});

describe("one payable page at a time", () => {
  test("asked again, or from the other tab, the same page comes back and Adyen is asked once", async () => {
    const { id, view } = await toReview(guestMcp);
    const input = { checkout_id: id, revision: view.revision, confirmed_total: 1695 };
    const [first, second] = await Promise.all([
      mcp("prepare_payment", input),
      mcp("prepare_payment", input),
    ]);
    const urls = [first, second]
      .map((a) => a.body.checkout?.next_action?.url)
      .filter((u) => typeof u === "string");
    expect(urls.length).toBeGreaterThan(0);
    expect(new Set(urls).size).toBe(1);
    const again = await mcp("prepare_payment", input);
    expect(again.body.checkout.next_action.url).toBe(urls[0]);
    expect(fake.sessions).toHaveLength(1);
    expect(list<PaymentRecord>("payments")).toHaveLength(1);
  });

  test("while the page waits, nothing of the checkout changes", async () => {
    const { id, view } = await toReview(guestMcp);
    const prepared = await mcp("prepare_payment", {
      checkout_id: id,
      revision: view.revision,
      confirmed_total: 1695,
    });
    const { revision } = prepared.body.checkout;
    const edits = [
      await mcp("select_delivery_option", { checkout_id: id, revision, option_id: "express" }),
      await mcp("set_checkout_contact", { checkout_id: id, revision, first_name: "Grace" }),
      await mcp("set_checkout_destination", {
        checkout_id: id,
        revision,
        address: { ...ADDRESS, city: "Lyon", postal_code: "69001" },
      }),
    ];
    for (const edit of edits) expect(edit.body.error.code).toBe("payment_pending");
    expect(stored(id).delivery).toEqual(DEFAULT_DELIVERY);
  });

  test("a return that Adyen does not confirm is no proof of payment", async () => {
    const { id, view } = await toReview(guestMcp);
    await mcp("prepare_payment", {
      checkout_id: id,
      revision: view.revision,
      confirmed_total: 1695,
    });
    fake.session = { status: "active", payments: [] };
    await back(id, `?sessionId=CS_${id}-s1&sessionResult=r`);
    const status = await mcp("get_checkout_status", { checkout_id: id });
    expect(status.body.checkout.status).toBe("action_required");
    expect(status.body.checkout.order).toBeUndefined();
  });
});

describe("an account's checkout answers that account's proof only", () => {
  let agent: TestAgent;
  beforeAll(async () => {
    agent = await TestAgent.start("Conversation agent");
  });
  afterAll(() => agent.stop());

  test("on the page: signed in is the account without the question; signed out it is asked to sign in", async () => {
    const { cookie } = await signUpCustomer();
    const begun = await page("begin_checkout", { lines }, cookie);
    expect(begun.body.checkout.mode).toBe("account");
    expect(begun.body.checkout.signed_in).toBe(true);
    // The account's own contact is the account's: nothing is missing but the delivery.
    expect(begun.body.checkout.missing).toEqual(["delivery_option"]);
    const id = begun.body.checkout.checkout_id;
    // The id alone opens nothing: signed out, another account, a remote guest.
    const signedOut = await page("get_checkout_status", { checkout_id: id });
    expect(signedOut.status).toBe(401);
    expect(signedOut.body.error.code).toBe("sign_in_required");
    expect(signedOut.body.checkout).toBeUndefined();
    const other = await signUpCustomer();
    const foreign = await page("get_checkout_status", { checkout_id: id }, other.cookie);
    expect(foreign.body.error.code).toBe("not_found");
    const remote = await mcp("get_checkout_status", { checkout_id: id });
    expect(remote.body.checkout).toBeUndefined();
    const asked = await page("begin_checkout", { mode: "account", lines });
    expect(asked.status).toBe(401);
    expect(asked.body.error.code).toBe("sign_in_required");
    expect(list<Checkout>("checkouts")).toHaveLength(1);
  });

  test("a bearer token proves nothing on the page's route, and a cookie nothing on the remote MCP", async () => {
    agent.ip = randomIp();
    await agent.signIn();
    const { cookie } = await signUpCustomer();
    const viaPage = await page("begin_checkout", { lines }, undefined, {
      authorization: `Bearer ${agent.accessToken}`,
    });
    expect(viaPage.body.error.code).toBe("checkout_mode_required");
    const response = await handle(
      new Request(MCP, {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": randomIp(), cookie },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: "begin_checkout", arguments: { line_items: items } },
        }),
      }),
    );
    const raw = (await response.json()) as Body;
    expect(raw.result.structuredContent.error.code).toBe("checkout_mode_required");
  });

  test("on the remote MCP: start_sign_in is the host's sign-in step signed out, and says so signed in", async () => {
    const plain = await mcp("start_sign_in", {});
    expect(plain.status).toBe(401);
    expect(plain.headers.get("www-authenticate")).toContain("Bearer");
    const hosted = await mcp("start_sign_in", {}, undefined, true);
    expect(hosted.status).toBe(200);
    expect(hosted.raw.result.isError).toBe(true);
    expect(hosted.raw.result._meta["mcp/www_authenticate"][0]).toContain("Bearer");
    agent.ip = randomIp();
    await agent.signIn();
    const signedIn = await mcp("start_sign_in", {}, agent.accessToken);
    expect(signedIn.body.signed_in).toBe(true);
    const begun = await mcp("begin_checkout", { line_items: items }, agent.accessToken);
    expect(begun.body.checkout.mode).toBe("account");
    expect(begun.body.checkout.signed_in).toBe(true);
    const id = begun.body.checkout.checkout_id;
    // Without the token the same id opens nothing: a checkout made through a connection is
    // that connection's, and is not even said to exist.
    const guest = await mcp("get_checkout_status", { checkout_id: id });
    expect(guest.body.error.code).toBe("not_found");
    expect(guest.body.checkout).toBeUndefined();
    const asked = await mcp("begin_checkout", { mode: "account", line_items: items });
    expect(asked.status).toBe(401);
  });

  test("sign-up: the link carries the guest's checkout and nothing personal; the account then goes on with it", async () => {
    const { id, view } = await toReview(guestMcp);
    const link = await mcp("start_sign_up", { checkout_id: id });
    expect(link.body.signed_in).toBe(false);
    expect(link.body.next_action).toEqual({
      type: "open_sign_up_page",
      url: `${ORIGIN}/sign-up?next=${encodeURIComponent(`/checkout/${id}`)}`,
    });
    expect(link.body.next_action.url).not.toContain("example.com");
    // With no checkout, or one that is not a guest's own draft, the link returns to the bag.
    const bare = await mcp("start_sign_up", { checkout_id: "chk_unknown" });
    expect(bare.body.resumes).toBe("/cart");
    // The shopper creates the account on the page and signs the agent in: the draft is theirs.
    agent.ip = randomIp();
    await agent.signIn();
    const resumed = await mcp(
      "begin_checkout",
      { mode: "account", checkout_id: id },
      agent.accessToken,
    );
    expect(resumed.body.checkout.checkout_id).toBe(id);
    expect(resumed.body.checkout.mode).toBe("account");
    expect(resumed.body.checkout.totals.total).toBe(view.totals.total);
    // From then on a caller with no token is asked to sign in: the id alone opens nothing.
    expect((await mcp("get_checkout_status", { checkout_id: id })).status).toBe(401);
  });

  // Review 39: an account that took a guest's checkout read the guest's name and street.
  test("an account that takes a guest's checkout gets the guest's address only with the guest's own email", async () => {
    const pageView = async (id: string, cookie: string) =>
      (await (
        await handle(
          new Request(`${ORIGIN}/api/checkouts/${id}`, {
            headers: { cookie, "x-forwarded-for": randomIp() },
          }),
        )
      ).json()) as Body;
    // Someone else signs in on the browser that holds the guest's checkout, and takes it.
    const taken = await toReview(guestPage);
    const other = await signUpCustomer();
    const begun = await page(
      "begin_checkout",
      { mode: "account", checkout_id: taken.id },
      other.cookie,
    );
    expect(begun.body.checkout.mode).toBe("account");
    expect(begun.body.checkout.missing).toContain("destination");
    expect(begun.body.checkout.destination).toBeUndefined();
    expect(stored(taken.id).shipTo).toBeUndefined();
    const seen = await pageView(taken.id, other.cookie);
    expect(seen.shipsTo).toBeUndefined();
    expect(JSON.stringify(seen)).not.toContain(ADDRESS.street);
    expect(JSON.stringify(seen)).not.toContain(ADDRESS.name);

    // The same through the checkout page's own payment form.
    const paid = await toReview(guestPage);
    const session = await handle(
      new Request(`${ORIGIN}/api/checkouts/${paid.id}/session`, {
        method: "POST",
        headers: { cookie: other.cookie, "x-forwarded-for": randomIp() },
      }),
    );
    expect(session.status).toBe(200);
    expect(stored(paid.id).customerId).toBeDefined();
    expect(stored(paid.id).shipTo).toBeUndefined();
    expect(list<PaymentRecord>("payments").find((p) => p.checkoutId === paid.id)!.shipTo).toBe(
      undefined,
    );

    // Review 40: an address typed before any email, then an account's email put on the checkout
    // by its page: the address was not typed under that email, and does not become the account's.
    const early = await page("begin_checkout", { mode: "guest", lines });
    const bare = early.body.checkout.checkout_id as string;
    const shipped = await page("select_delivery_option", {
      checkout_id: bare,
      revision: early.body.checkout.revision,
      option_id: "standard",
    });
    await page("set_checkout_destination", {
      checkout_id: bare,
      revision: shipped.body.checkout.revision,
      address: ADDRESS,
    });
    expect(stored(bare).shipTo).toBeDefined();
    const emailed = await handle(
      new Request(`${ORIGIN}/api/checkouts/${bare}/email`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: other.cookie,
          "x-forwarded-for": randomIp(),
        },
        body: JSON.stringify({ email: other.email }),
      }),
    );
    expect(emailed.status).toBe(200);
    const claimed = await handle(
      new Request(`${ORIGIN}/api/checkouts/${bare}/session`, {
        method: "POST",
        headers: { cookie: other.cookie, "x-forwarded-for": randomIp() },
      }),
    );
    expect(claimed.status).toBe(200);
    expect(stored(bare).customerId).toBeDefined();
    expect(stored(bare).shipTo).toBeUndefined();
    expect(JSON.stringify(await pageView(bare, other.cookie))).not.toContain(ADDRESS.street);

    // The guest who then signs in with the email they gave keeps what they typed.
    const kept = await toReview(guestPage);
    const same = await signUpCustomer(CONTACT.email);
    const mine = await page(
      "begin_checkout",
      { mode: "account", checkout_id: kept.id },
      same.cookie,
    );
    expect(mine.body.checkout.missing).not.toContain("destination");
    expect((await pageView(kept.id, same.cookie)).shipsTo).toContain(ADDRESS.street);
  });

  test("a guest's draft made on one channel is not reached from the other", async () => {
    const viaPage = await page("begin_checkout", { mode: "guest", lines });
    const remote = await mcp("get_checkout_status", {
      checkout_id: viaPage.body.checkout.checkout_id,
    });
    expect(remote.body.error.code).toBe("not_found");
  });
});

describe("retries", () => {
  test("a step sent again under its idempotency-key gets the first answer, and its hash holds no contact", async () => {
    const begun = await mcp("begin_checkout", { mode: "guest", line_items: items });
    const key = crypto.randomUUID();
    const input = {
      checkout_id: begun.body.checkout.checkout_id,
      revision: begun.body.checkout.revision,
      ...CONTACT,
      meta: { "idempotency-key": key },
    };
    const first = await mcp("set_checkout_contact", input);
    const second = await mcp("set_checkout_contact", input);
    expect(second.body).toEqual(first.body);
    const other = await mcp("set_checkout_contact", { ...input, first_name: "Grace" });
    expect(JSON.stringify(other.raw)).toContain("idempotency_key_reused");
    const rows = JSON.stringify(database().query("select * from idempotency").all());
    expect(rows).not.toContain(CONTACT.email);
    expect(rows).not.toContain("Lovelace");
  });
});
