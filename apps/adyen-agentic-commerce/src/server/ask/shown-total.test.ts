// Spec: knowledge/components/ask-agent.md
// A saved card pays only the amount the chat last showed (spec invariant 2), driven through the
// panel's own routes and the pipeline, with the model and Adyen as doubles.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-ai/providers/faux";
import { ADDRESSES } from "../../lib/delivery";
import { bagView, payCall } from "../../widgets/logic";
import {
  cardAlias,
  type Checkout,
  checkoutPrice,
  type Delivery,
  forgetCardCache,
  setDelivery,
} from "../commerce/commerce";
import { get } from "../core/db";
import { grants } from "../oauth/oauth";
import { freshStore, TestAgent } from "../testing/agent";
import {
  ANSWER_MODEL,
  Browser,
  faux,
  fauxModels,
  GUARD_MODEL,
  startFauxRuntime,
  streamed,
} from "../testing/ask";
import { fake } from "../testing/fake-adyen";
import { readAskConfig, resetAskConfig } from "./config";
import { forgetHouseConnections } from "./house";
import { forgetAskLimits } from "./limits";
import { useAskModels } from "./runtime";
import { type AskSession, MAX_CHECKOUTS, recentSessions, save, shownWith } from "./sessions";

const SOCKS = "velune-rib-socks-oat-one-size";
const EXPRESS: Delivery = { method: "express", placeId: ADDRESSES[0]!.id };

type Reply = Parameters<typeof faux.setResponses>[0][number];
const toolUse = (name: string, args: Parameters<typeof fauxToolCall>[1]) =>
  fauxAssistantMessage(fauxToolCall(name, args), { stopReason: "toolUse" });
const store = (name: string, args: Parameters<typeof fauxToolCall>[1]) =>
  toolUse(`mcp__store__${name}`, args);
const says = (text: string) => fauxAssistantMessage(fauxText(text));

const paying = (id: string, key: string = crypto.randomUUID()) => ({
  meta: { "idempotency-key": key },
  id,
  checkout: {
    payment: {
      instruments: [
        {
          id: cardAlias("TEST_STORED_VISA_1111"),
          handler_id: "saved_card",
          type: "card",
          selected: true,
        },
      ],
    },
  },
});

// One typed message, answered by these model replies; its final event.
async function say(browser: Browser, text: string, ...replies: Reply[]) {
  faux.setResponses([toolUse("verdict", { decision: "allow", reason: "test" }), ...replies]);
  const events = await streamed(await browser.call("POST", "/api/ask/messages", { text }));
  const final = events.at(-1);
  if (final?.type !== "final") throw new Error(`no final: ${JSON.stringify(events)}`);
  return final.data;
}

type Bag = {
  id: string;
  status: string;
  totals: { type: string; amount: number }[];
  messages: { code: string }[];
};
const bagOf = (final: Record<string, any>) => final.widgets.at(-1)?.structuredContent as Bag;
const totalOf = (bag: Bag) => bag.totals.find((t) => t.type === "total")?.amount;
const codes = (bag: Bag) => bag.messages.map((m) => m.code);
const stored = (id: string) => get<Checkout>("checkouts", id)!;
const priceOf = (id: string) => checkoutPrice(stored(id)).total;

const session = () => recentSessions(1)[0] as AskSession;
// The delivery chosen on the checkout page, or in another tab: nothing passes through the chat.
const changedElsewhere = (id: string) => setDelivery(stored(id), EXPRESS);

const pay = (browser: Browser, id: string, key?: string) =>
  say(browser, "Yes, pay it with my card", store("complete_checkout", paying(id, key)), says("Ok"));

function nothingPaid(id: string) {
  expect(fake.payments).toHaveLength(0);
  expect(grants()[0]?.spent).toBe(0);
  expect(stored(id).phase).toBe("open");
}

// A signed-in shopper whose assistant may pay, and the checkout its first answer showed.
async function shownCheckout() {
  const browser = new Browser();
  await browser.call("POST", "/api/ask/session");
  await browser.signUp();
  await browser.call("POST", "/api/ask/connect/inline", { spendLimit: 15000 });
  const final = await say(
    browser,
    "Start my checkout with the socks",
    store("create_checkout", { checkout: { line_items: [{ item: { id: SOCKS }, quantity: 1 }] } }),
    says("Here is your bag."),
  );
  const { id } = bagOf(final);
  expect(totalOf(bagOf(final))).toBe(priceOf(id));
  return { browser, id };
}

// An answer that chooses a delivery, then fails: no bag is shown.
async function failedChange(browser: Browser, id: string, delivery = EXPRESS) {
  const failed = await say(
    browser,
    "Send it express",
    toolUse("choose_delivery", {
      checkout_id: id,
      method: delivery.method,
      place_id: delivery.placeId,
    }),
    fauxAssistantMessage([], { stopReason: "error", errorMessage: "model down" }),
  );
  expect(failed.widgets).toEqual([]);
  expect(stored(id).delivery).toEqual(delivery);
}

// A tap on Pay in the bag the panel shows.
async function tap(browser: Browser, id: string) {
  const response = await browser.call("POST", "/api/ask/widget", {
    name: "complete_checkout",
    arguments: paying(id),
  });
  expect(response.status).toBe(200);
  return ((await response.json()) as { result: { structuredContent: Bag } }).result
    .structuredContent;
}

beforeAll(async () => {
  await startFauxRuntime();
  useAskModels(fauxModels);
});
afterAll(() => {
  resetAskConfig();
  useAskModels(undefined);
});
beforeEach(() => {
  freshStore();
  forgetAskLimits();
  forgetHouseConnections();
  faux.setResponses([]);
  resetAskConfig({
    ...readAskConfig({}),
    keys: { openai: true, anthropic: false, mistral: false, deepseek: false },
    answer: { model: ANSWER_MODEL, effort: "low" },
    guard: { model: GUARD_MODEL, effort: "minimal" },
  });
});

describe("the assistant pays only the total the chat showed", () => {
  test("a total changed by an answer that then failed is refused, shown, and paid at the next message", async () => {
    const { browser, id } = await shownCheckout();
    const before = priceOf(id);
    await failedChange(browser, id);
    expect(priceOf(id)).toBeGreaterThan(before);
    // The model may send one key again: the refusal it got is not replayed at the next message.
    const key = crypto.randomUUID();
    const refused = await pay(browser, id, key);
    nothingPaid(id);
    expect(codes(bagOf(refused))).toContain("total_changed");
    const agreed = priceOf(id);
    expect(totalOf(bagOf(refused))).toBe(agreed);

    const paid = await pay(browser, id, key);
    expect(bagOf(paid).status).toBe("completed");
    expect(codes(bagOf(paid))).not.toContain("total_changed");
    expect(fake.payments.map((p) => p.amount)).toEqual([agreed]);
    expect(grants()[0]?.spent).toBe(agreed);
  });

  test("a bag changed by a failed answer is refused though its total is the same", async () => {
    const { browser, id } = await shownCheckout();
    const before = priceOf(id);
    await failedChange(browser, id, { method: "standard", placeId: ADDRESSES[1]!.id });
    expect(priceOf(id)).toBe(before);
    expect(codes(bagOf(await pay(browser, id)))).toContain("total_changed");
    nothingPaid(id);
    // The same for its lines, whatever the store answered.
    await say(
      browser,
      "Make it two pairs",
      store("update_checkout", {
        id,
        checkout: { line_items: [{ item: { id: SOCKS }, quantity: 1 }] },
      }),
      fauxAssistantMessage([], { stopReason: "error", errorMessage: "model down" }),
    );
    expect(codes(bagOf(await pay(browser, id)))).toContain("total_changed");
    nothingPaid(id);
  });

  test("a total changed outside the chat is refused, then paid once shown", async () => {
    const { browser, id } = await shownCheckout();
    changedElsewhere(id);
    const agreed = priceOf(id);
    const refused = await pay(browser, id);
    nothingPaid(id);
    expect(codes(bagOf(refused))).toContain("total_changed");
    expect(totalOf(bagOf(refused))).toBe(agreed);
    // The message is the answer's own: the checkout keeps nothing of it.
    expect(stored(id).lastMessage).toBeUndefined();
    expect(bagOf(await pay(browser, id)).status).toBe("completed");
    expect(fake.payments.map((p) => p.amount)).toEqual([agreed]);
  });

  test("a total changed while the store looks up the cards is refused", async () => {
    const { browser, id } = await shownCheckout();
    let changed = false;
    const refused = await say(
      browser,
      "Yes, pay it with my card",
      () => {
        forgetCardCache();
        fake.onLookup = () => {
          changed = true;
          changedElsewhere(id);
        };
        return store("complete_checkout", paying(id));
      },
      says("Ok"),
    );
    expect(changed).toBe(true);
    nothingPaid(id);
    expect(codes(bagOf(refused))).toContain("total_changed");
  });

  test("a total shown while the message is answered was not agreed to by that message", async () => {
    const { browser, id } = await shownCheckout();
    const refused = await say(
      browser,
      "Yes, pay it with my card",
      async () => {
        changedElsewhere(id);
        const read = { name: "get_checkout", arguments: { id } };
        expect((await browser.call("POST", "/api/ask/widget", read)).status).toBe(200);
        return store("complete_checkout", paying(id));
      },
      says("Ok"),
    );
    nothingPaid(id);
    expect(codes(bagOf(refused))).toContain("total_changed");
  });

  test("a checkout whose shown total is not known is refused, a session from before included", async () => {
    const { browser, id } = await shownCheckout();
    const { shownTotals: _none, ...before } = session();
    save(before);
    expect(session().checkouts).toContain(id);
    expect(codes(bagOf(await pay(browser, id)))).toContain("total_changed");
    nothingPaid(id);
    save(before);
    expect(codes(await tap(browser, id))).toContain("total_changed");
    nothingPaid(id);
  });

  test("an unchanged checkout is paid once", async () => {
    const { browser, id } = await shownCheckout();
    const agreed = priceOf(id);
    expect(bagOf(await pay(browser, id)).status).toBe("completed");
    expect(bagOf(await pay(browser, id)).status).toBe("completed");
    expect(fake.payments.map((p) => p.amount)).toEqual([agreed]);
    expect(grants()[0]?.spent).toBe(agreed);
  });

  test("an outside agent on /mcp pays as before, and names no shown total of its own", async () => {
    const agent = await TestAgent.start("Outside agent");
    try {
      await agent.signIn();
      const { content } = await agent.tool("create_checkout", {
        checkout: { line_items: [{ item: { id: SOCKS }, quantity: 1 }] },
      });
      changedElsewhere(content.id);
      const agreed = { total: 1, currency: "EUR" };
      const body = paying(content.id);
      const paid = await agent.tool("complete_checkout", {
        ...body,
        agreed,
        chat: { agreed },
        meta: { ...body.meta, agreed, chat: { agreed } },
      });
      expect(paid.content.status).toBe("completed");
      expect(fake.payments.map((p) => p.amount)).toEqual([priceOf(content.id)]);
    } finally {
      agent.stop();
    }
  });
});

describe("a tap on Pay in the bag pays only the total the bag shows", () => {
  test("the old bag after a failed answer is refused and shows the new total, which the next tap pays", async () => {
    const { browser, id } = await shownCheckout();
    await failedChange(browser, id);
    const refused = await tap(browser, id);
    nothingPaid(id);
    // The widget's own reading: one sentence for the shopper, the new total, and Pay still there.
    const bag = bagView(refused);
    expect(bag?.problems).toEqual(["Nothing was paid. Check the total shown here, then pay."]);
    const agreed = priceOf(id);
    expect(bag?.total).toBe(agreed);
    expect(bag && payCall(bag, bag.instruments[0]!.id, "key")).toBeDefined();
    const paid = await tap(browser, id);
    expect(paid.status).toBe("completed");
    expect(codes(paid)).not.toContain("total_changed");
    expect(fake.payments.map((p) => p.amount)).toEqual([agreed]);
  });

  test("the bag the claim answers with counts as shown: its welcome offer is paid at the first tap", async () => {
    const { browser, id } = await shownCheckout();
    const before = priceOf(id);
    const claimed = await browser.call("POST", "/api/ask/checkout-claim", {
      checkoutId: id,
      applyWelcomeOffer: true,
    });
    expect(claimed.status).toBe(200);
    const agreed = priceOf(id);
    expect(agreed).toBeLessThan(before);
    expect((await tap(browser, id)).status).toBe("completed");
    expect(fake.payments.map((p) => p.amount)).toEqual([agreed]);
  });
});

test("the shown totals follow the checkout ids, their cap included, and an unreadable one is unknown", () => {
  const bag = (id: string, amount: unknown = 1695) => ({
    id,
    currency: "EUR",
    totals: [
      { type: "subtotal", amount: 1200 },
      { type: "total", amount },
    ],
  });
  const empty = {} as AskSession;
  const ids = Array.from({ length: MAX_CHECKOUTS + 1 }, (_, i) => `chk_${i}`);
  const full = shownWith(
    empty,
    ids.map((id) => bag(id)),
  );
  expect(Object.keys(full.shownTotals ?? {}).sort()).toEqual([...(full.checkouts ?? [])].sort());
  expect(full.shownTotals?.chk_0).toBeUndefined();
  expect(full.shownTotals?.chk_1).toEqual({ total: 1695, currency: "EUR" });
  const again = shownWith({ ...empty, ...full }, [bag("chk_1", "1695"), bag("cart_1")]);
  expect(again.checkouts?.[0]).toBe("chk_1");
  expect(again.shownTotals?.chk_1).toBeUndefined();
  expect(again.shownTotals?.cart_1).toBeUndefined();
});
