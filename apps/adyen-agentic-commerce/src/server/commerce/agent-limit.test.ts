// What an agent's payment counts on its grant's limit while Adyen's answer is unknown, against the
// Adyen double: held until the webhook or a retry under the same key answers, and counted once.
// Spec: knowledge/components/adyen-agentic-commerce.md
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { HttpClientException } from "@adyen/api-library";
import { list, put, removeAbandonedCheckouts } from "../core/db";
import { grants } from "../oauth/oauth";
import { MCP_TOOLS } from "../mcp/mcp-tools";
import { freshStore, randomIp, TestAgent } from "../testing/agent";
import { fake } from "../testing/fake-adyen";
import { applyNotification, cardAlias, type Checkout, type Order } from "./commerce";

const SHIRT = "velune-oxford-shirt-white-s";
const BEANIE = "velune-wool-beanie-oat-one-size";
const SOCKS = "velune-rib-socks-oat-one-size"; // 1200 + 495 shipping
// 9295 with shipping: one fits the default 15000 limit, two do not.
const BAG = [SHIRT, BEANIE];
const BAG_TOTAL = 9295;
const VISA = "TEST_STORED_VISA_1111";
const OTHER_CARD = "TEST_STORED_MC_4444";

let agent: TestAgent;
beforeAll(async () => {
  agent = await TestAgent.start("Limit agent");
});
afterAll(() => agent.stop());
beforeEach(async () => {
  freshStore();
  agent.ip = randomIp();
  await agent.signIn();
});

const lineItems = (ids: string[]) => ids.map((id) => ({ item: { id }, quantity: 1 }));
const meta = () => ({ "idempotency-key": crypto.randomUUID() });
const open = async (ids = BAG) =>
  (
    await agent.tool("create_checkout", {
      meta: meta(),
      checkout: { line_items: lineItems(ids) },
    })
  ).content;
const pay = async (id: string, card = VISA, sent = meta()) =>
  (
    await agent.tool("complete_checkout", {
      meta: sent,
      id,
      checkout: {
        payment: { instruments: [{ id: cardAlias(card), handler_id: "saved_card" }] },
      },
    })
  ).content;
const read = async (id: string) => (await agent.tool("get_checkout", { id })).content;
const spent = () => grants()[0]!.spent;
const keys = () => fake.payments.map((p) => p.idempotencyKey);
const codes = (content: Record<string, any>): string[] =>
  content.messages.map((m: { code: string }) => m.code);

const webhook = (reference: string, success: boolean, value = BAG_TOTAL) =>
  applyNotification({
    eventCode: "AUTHORISATION",
    success: String(success),
    merchantReference: reference,
    pspReference: "PSPWEBHOOK",
    amount: { value, currency: "EUR" },
  });

const httpError = (statusCode: number, errorCode?: string, transient?: boolean) =>
  new HttpClientException({
    message: `HTTP Exception: ${statusCode}`,
    statusCode,
    errorCode,
    responseHeaders: transient ? { "transient-error": "true" } : {},
  });

/** Adyen's answers that say nothing about whether the payment was made. */
const UNKNOWN: Record<string, () => Error> = {
  "a cut connection": () => new Error("socket hang up"),
  "a time-out": () => new Error("timeout"),
  "a 500": () => httpError(500),
  "a 503": () => httpError(503, "703", true),
  "a 408": () => httpError(408),
  "a 429": () => httpError(429),
  "a request still in progress (422, 704)": () => httpError(422, "704"),
  "a request still in progress (409, 704)": () => httpError(409, "704"),
  "a transient 422": () => httpError(422, undefined, true),
};

describe("a payment without an answer stays counted in the agent's limit", () => {
  for (const [name, error] of Object.entries(UNKNOWN)) {
    test(`${name}: another checkout over what is left sends nothing`, async () => {
      const first = await open();
      const second = await open();
      fake.answers.push(error());
      expect(codes(await pay(first.id))).toContain("payment_unavailable");
      expect(spent()).toBe(BAG_TOTAL);
      const refused = await pay(second.id);
      expect(refused.status).toBe("requires_escalation");
      expect(codes(refused)).toContain("spend_limit_exceeded");
      expect(keys()).toEqual([`agent-pay-${first.id}-a1`]);
      expect(spent()).toBe(BAG_TOTAL);
    });
  }

  test("the retry is the same payment: it fits, keeps its key and counts once", async () => {
    const created = await open();
    fake.answers.push(new Error("timeout"));
    // The amount it holds is its own: the checkout is still ready to be completed again.
    expect((await pay(created.id)).status).toBe("ready_for_complete");
    expect((await read(created.id)).agent_budget.spent.amount).toBe(BAG_TOTAL);
    fake.answers.push(new Error("timeout"));
    await pay(created.id);
    expect(spent()).toBe(BAG_TOTAL);
    expect((await pay(created.id)).status).toBe("completed");
    expect(keys()).toEqual(Array(3).fill(`agent-pay-${created.id}-a1`));
    expect(spent()).toBe(BAG_TOTAL);
    webhook(`${created.id}-a1`, true);
    expect(spent()).toBe(BAG_TOTAL);
    expect(list<Order>("orders")).toHaveLength(1);
  });

  test("a retry Adyen refuses gives the amount back once, whatever its webhook adds", async () => {
    const paid = await open([SOCKS]);
    await pay(paid.id);
    const created = await open();
    fake.answers.push(new Error("timeout"), { resultCode: "Refused" });
    await pay(created.id);
    expect(spent()).toBe(1695 + BAG_TOTAL);
    expect(codes(await pay(created.id))).toContain("payment_refused");
    expect(spent()).toBe(1695);
    webhook(`${created.id}-a1`, false);
    expect(spent()).toBe(1695);
  });

  // A key the store already answered gets that answer again: nothing is sent under it.
  for (const [name, error] of [
    ["no answer", () => new Error("timeout")],
    ["a request turned away", () => httpError(422)],
  ] as const) {
    test(`after ${name} the store asks for a new idempotency-key, which the retry needs`, async () => {
      const created = await open();
      fake.answers.push(error());
      const first = meta();
      const failed = await pay(created.id, VISA, first);
      expect(failed.messages[0].content).toEndWith(
        "retry complete with the same body and a new idempotency-key.",
      );
      expect(await pay(created.id, VISA, first)).toEqual(failed);
      expect(fake.payments).toHaveLength(1);
      expect((await pay(created.id)).status).toBe("completed");
      expect(spent()).toBe(BAG_TOTAL);
    });
  }

  test("the tool says when a key is new and when it is the same", () => {
    const tool = MCP_TOOLS.find((t) => t.name === "complete_checkout");
    expect(JSON.stringify(tool?.inputSchema)).toContain(
      "a fresh UUID for each attempt, a retry after an answer included; the same one again only when no answer came",
    );
  });

  for (const success of [true, false]) {
    test(`a ${success ? "success" : "refusal"} webhook days later still finds the checkout`, async () => {
      const created = await open();
      fake.answers.push(new Error("timeout"));
      await pay(created.id);
      const kept = list<Checkout>("checkouts").find((c) => c.id === created.id)!;
      const longAgo = new Date(Date.now() - 48 * 3600_000).toISOString();
      put("checkouts", created.id, { ...kept, expiresAt: longAgo });
      removeAbandonedCheckouts(new Date(Date.now() - 24 * 3600_000).toISOString());
      webhook(`${created.id}-a1`, success);
      expect(spent()).toBe(success ? BAG_TOTAL : 0);
      expect(list<Order>("orders")).toHaveLength(success ? 1 : 0);
    });
  }

  test("the success webhook places the order and counts it once", async () => {
    const created = await open();
    fake.answers.push(new Error("timeout"));
    await pay(created.id);
    expect(webhook(`${created.id}-a1`, true)).toBe("order placed from webhook");
    webhook(`${created.id}-a1`, true);
    expect(spent()).toBe(BAG_TOTAL);
    expect(list<Order>("orders")).toHaveLength(1);
  });

  test("the refusal webhook gives the amount back, and another checkout then fits", async () => {
    const first = await open();
    const second = await open();
    fake.answers.push(new Error("timeout"));
    await pay(first.id);
    webhook(`${first.id}-a1`, false);
    expect(spent()).toBe(0);
    expect((await pay(second.id)).status).toBe("completed");
    expect(spent()).toBe(BAG_TOTAL);
  });

  test("a retry that Adyen turns away leaves the first sending's outcome unknown", async () => {
    const created = await open();
    fake.answers.push(new Error("timeout"), httpError(401));
    await pay(created.id);
    await pay(created.id);
    expect(spent()).toBe(BAG_TOTAL);
    expect((await pay(created.id)).status).toBe("completed");
    expect(keys()).toEqual(Array(3).fill(`agent-pay-${created.id}-a1`));
    expect(spent()).toBe(BAG_TOTAL);
  });

  test("another card is a new payment, which needs its own room under the limit", async () => {
    fake.cards.push({ ...fake.cards[0]!, storedPaymentMethodId: OTHER_CARD, lastFour: "4444" });
    const created = await open();
    fake.answers.push(new Error("timeout"));
    await pay(created.id);
    expect(codes(await pay(created.id, OTHER_CARD))).toContain("spend_limit_exceeded");
    expect(fake.payments).toHaveLength(1);
    expect(spent()).toBe(BAG_TOTAL);
    // Nothing changed for the first card: its retry still goes out under its own key.
    expect((await pay(created.id)).status).toBe("completed");
    expect(keys()).toEqual(Array(2).fill(`agent-pay-${created.id}-a1`));
  });

  test("a limit lowered meanwhile below the amount stops the retry", async () => {
    const created = await open();
    fake.answers.push(new Error("timeout"));
    await pay(created.id);
    put("grants", grants()[0]!.id, { ...grants()[0]!, spendLimit: 5000 });
    expect(codes(await pay(created.id))).toContain("spend_limit_exceeded");
    expect(fake.payments).toHaveLength(1);
    expect(spent()).toBe(BAG_TOTAL);
  });

  test("a limit approved again meanwhile counts the retry once", async () => {
    const created = await open();
    fake.answers.push(new Error("timeout"));
    await pay(created.id);
    await Bun.sleep(5);
    await agent.signIn();
    expect(spent()).toBe(0);
    fake.answers.push(new Error("timeout"));
    await pay(created.id);
    expect(spent()).toBe(BAG_TOTAL);
    webhook(`${created.id}-a1`, false);
    expect(spent()).toBe(0);
  });
});

describe("a clear refusal gives the amount back", () => {
  for (const status of [400, 401, 403, 422]) {
    test(`a request Adyen turns away with ${status}: the next complete is a new attempt`, async () => {
      const created = await open();
      fake.answers.push(httpError(status));
      const failed = await pay(created.id);
      expect([failed.status, codes(failed)]).toEqual([
        "ready_for_complete",
        ["payment_unavailable"],
      ]);
      expect(spent()).toBe(0);
      expect((await pay(created.id)).status).toBe("completed");
      expect(keys()).toEqual([`agent-pay-${created.id}-a1`, `agent-pay-${created.id}-a2`]);
      expect(spent()).toBe(BAG_TOTAL);
    });
  }

  for (const resultCode of ["Refused", "Cancelled", "Error"]) {
    test(`the result ${resultCode}`, async () => {
      const created = await open();
      fake.answers.push({ resultCode });
      expect(codes(await pay(created.id))).toContain("payment_refused");
      expect(spent()).toBe(0);
    });
  }

  // The store shows no redirect or challenge for an agent's payment, so nobody can finish it.
  for (const resultCode of ["RedirectShopper", "ChallengeShopper", "IdentifyShopper"]) {
    test(`${resultCode} ends the payment; a success webhook after it counts it again`, async () => {
      const created = await open();
      fake.answers.push({ resultCode });
      await pay(created.id);
      expect(spent()).toBe(0);
      webhook(`${created.id}-a1`, true);
      webhook(`${created.id}-a1`, true);
      expect(spent()).toBe(BAG_TOTAL);
      expect(list<Order>("orders")).toHaveLength(1);
    });
  }

  test("a result that is neither paid nor refused gives nothing back", async () => {
    const created = await open();
    fake.answers.push({ resultCode: "PartiallyAuthorised" });
    await pay(created.id);
    expect(spent()).toBe(BAG_TOTAL);
  });
});
