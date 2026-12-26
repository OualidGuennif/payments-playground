// Spec: knowledge/components/ask-agent.md
// A saved card pays only the amount the chat last showed (spec invariant 2), driven through the
// panel's own routes and the pipeline, with the model and Adyen as doubles.
import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-ai/providers/faux";
import { ADDRESSES } from "../../lib/delivery";
import { BAG_URI, sendTap, shownBag } from "../../components/ask/askLogic";
import { bagView, payCall, shownTotal } from "../../widgets/logic";
import {
  cardAlias,
  type Checkout,
  checkoutPrice,
  type Delivery,
  forgetCardCache,
  setDelivery,
} from "../commerce/commerce";
import { get, put } from "../core/db";
import { sha256 } from "../core/util";
import { grants } from "../oauth/oauth";
import * as protocol from "../protocol";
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
import { askConfig, readAskConfig, resetAskConfig } from "./config";
import { forgetHouseConnections } from "./house";
import { forgetAskLimits } from "./limits";
import { useAskModels } from "./runtime";
import {
  agreedTotals,
  type AskSession,
  MAX_CHECKOUTS,
  recentSessions,
  save,
  shownWith,
  transcript,
} from "./sessions";
import { forgetVoiceCalls, useVoiceTransport } from "./voice";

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

// The bag each tab last drew. Its next message says what it shows as the panel reads it, its next
// tap as the widget does.
const screens = new WeakMap<Browser, Bag>();
const draw = (tab: Browser, bag: Bag | undefined) => bag && screens.set(tab, bag);
const messageShows = (tab: Browser) =>
  shownBag([{ resourceUri: BAG_URI, structuredContent: screens.get(tab) }]);
const tapShows = (tab: Browser) => {
  const bag = bagView(screens.get(tab));
  return bag && shownTotal(bag);
};
// Another tab of the same browser: the same cookies and conversation, a screen of its own.
function secondTab(browser: Browser) {
  const tab = new Browser();
  tab.cookies = browser.cookies;
  tab.ip = browser.ip;
  const bag = screens.get(browser);
  draw(tab, bag);
  return tab;
}

// One typed message, answered by these model replies; its final event.
const say = (browser: Browser, text: string, ...replies: Reply[]) =>
  sayShowing(browser, messageShows(browser), text, ...replies);
async function sayShowing(browser: Browser, shown: unknown, text: string, ...replies: Reply[]) {
  faux.setResponses([toolUse("verdict", { decision: "allow", reason: "test" }), ...replies]);
  const sent = { text, shown };
  const events = await streamed(await browser.call("POST", "/api/ask/messages", sent));
  const final = events.at(-1);
  if (final?.type !== "final") throw new Error(`no final: ${JSON.stringify(events)}`);
  draw(browser, bagOf(final.data));
  return final.data;
}

type Bag = {
  id: string;
  status: string;
  currency: string;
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
async function tap(browser: Browser, id: string, shown: unknown = tapShows(browser)) {
  const response = await browser.call("POST", "/api/ask/widget", {
    name: "complete_checkout",
    arguments: paying(id),
    shown,
  });
  expect(response.status).toBe(200);
  return drawnFrom(browser, response);
}

async function drawnFrom(browser: Browser, response: Response) {
  const answer = (await response.json()) as { result: { structuredContent: Bag } };
  draw(browser, answer.result.structuredContent);
  return answer.result.structuredContent;
}

// A voice call on this tab: what it hears goes through the store as OpenAI's sideband sends it.
async function inCall(browser: Browser) {
  let onMessage: (event: { data?: unknown }) => void = () => undefined;
  const said: unknown[] = [];
  useVoiceTransport({
    fetch: async () =>
      Response.json(
        { session: { id: "live_test1" }, transport: { type: "webrtc", sdp: "v=0\r\nanswer\r\n" } },
        { status: 201 },
      ),
    socket: () => ({
      send: (data) => said.push(JSON.parse(data)),
      close: () => undefined,
      addEventListener: (type, listener) => {
        if (type === "open") queueMicrotask(() => listener({}));
        if (type === "message") onMessage = listener;
      },
    }),
    key: () => "sk-test-voice-not-real",
    every: () => () => undefined,
    // Time for a request to land while the words settle, as in a call.
    sleep: () => Bun.sleep(50),
  });
  await browser.call("POST", "/api/ask/voice/unlock", { password: "adyentic" });
  const sdp = "v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\ns=-\r\n";
  expect((await browser.call("POST", "/api/ask/voice/call", { sdp })).status).toBe(200);
  const event = (type: string, body: Record<string, unknown>) =>
    onMessage({ data: JSON.stringify({ type, event_id: crypto.randomUUID(), ...body }) });
  return {
    // The panel tells the call what this tab shows.
    facts: async () => {
      const sent = { page: "/cart", bag: [], shown: messageShows(browser) };
      expect((await browser.call("POST", "/api/ask/voice/facts", sent)).status).toBe(200);
    },
    // One voiced turn that asks to pay; the bag its answer shows, drawn in this tab.
    hear: async (words: string, id: string) => {
      faux.setResponses([
        toolUse("verdict", { decision: "allow", reason: "test" }),
        store("complete_checkout", paying(id)),
        says("Ok"),
      ]);
      const before = said.length;
      event("session.input_transcript.delta", { delta: words });
      event("session.delegation.created", { delegation: { id: "del_1", target: "client" } });
      for (let i = 0; i < 400 && said.length === before; i += 1) await Bun.sleep(5);
      const answer = transcript(session().id).findLast((m) => m.role === "assistant");
      const bag = bagOf({ widgets: answer?.widgets ?? [] });
      draw(browser, bag);
      return bag;
    },
  };
}

beforeAll(async () => {
  await startFauxRuntime();
  useAskModels(fauxModels);
});
afterAll(() => {
  resetAskConfig();
  useVoiceTransport();
  useAskModels(undefined);
});
beforeEach(() => {
  freshStore();
  forgetAskLimits();
  forgetHouseConnections();
  forgetVoiceCalls();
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

// The second tab chooses the express delivery: the session then holds a total the first never drew.
async function changedInSecondTab(browser: Browser, id: string) {
  const before = priceOf(id);
  const changed = await say(
    secondTab(browser),
    "Send it express",
    toolUse("choose_delivery", {
      checkout_id: id,
      method: EXPRESS.method,
      place_id: EXPRESS.placeId,
    }),
    says("It is express now."),
  );
  const agreed = priceOf(id);
  expect(totalOf(bagOf(changed))).toBe(agreed);
  expect(agreed).toBeGreaterThan(before);
  expect(session().shownTotals?.[id]?.total).toBe(agreed);
  return agreed;
}

function paidOnce(amount: number) {
  expect(fake.payments.map((p) => p.amount)).toEqual([amount]);
  expect(grants()[0]?.spent).toBe(amount);
}

describe("two tabs on one conversation: each pays only the total its own screen shows", () => {
  test("a tap in the tab that still shows the old total is refused, and its next tap pays the new one", async () => {
    const { browser, id } = await shownCheckout();
    const agreed = await changedInSecondTab(browser, id);
    const refused = await tap(browser, id);
    nothingPaid(id);
    expect(codes(refused)).toContain("total_changed");
    expect(totalOf(refused)).toBe(agreed);
    expect((await tap(browser, id)).status).toBe("completed");
    paidOnce(agreed);
  });

  test("a typed yes in the tab that still shows the old total is refused, and its next one pays", async () => {
    const { browser, id } = await shownCheckout();
    const agreed = await changedInSecondTab(browser, id);
    const refused = await pay(browser, id);
    nothingPaid(id);
    expect(codes(bagOf(refused))).toContain("total_changed");
    expect(totalOf(bagOf(refused))).toBe(agreed);
    expect(bagOf(await pay(browser, id)).status).toBe("completed");
    paidOnce(agreed);
  });

  test("a voiced yes agrees to the total the call's tab showed when it was said", async () => {
    resetAskConfig({
      ...askConfig(),
      voice: { enabled: true, model: "gpt-live-1.1" },
      voicePassword: "adyentic",
    });
    const { browser, id } = await shownCheckout();
    const { hear, facts } = await inCall(browser);
    await facts();
    const agreed = await changedInSecondTab(browser, id);
    const refused = await hear("Yes, pay it with my card", id);
    nothingPaid(id);
    expect(codes(refused)).toContain("total_changed");
    expect(totalOf(refused)).toBe(agreed);
    // The bag is drawn, but the call was not told yet; then told too late, once the words came.
    expect(codes(await hear("Yes, pay it with my card", id))).toContain("total_changed");
    const late = hear("Yes, pay it with my card", id);
    await facts();
    expect(codes(await late)).toContain("total_changed");
    nothingPaid(id);
    expect((await hear("Yes, pay it with my card", id)).status).toBe("completed");
    paidOnce(agreed);
  });

  test("the tap sent again after the step-up still says the total its button showed", async () => {
    const { browser, id } = await shownCheckout();
    const cookie = [...browser.cookies].find(([k]) => k.endsWith("velune_session"))?.[1] ?? "";
    const signedIn = get<Record<string, unknown>>("customer_sessions", sha256(cookie));
    const hourAgo = Math.floor(Date.now() / 1000) - 3601;
    put("customer_sessions", sha256(cookie), {
      ...signedIn,
      createdAt: hourAgo,
      confirmedAt: hourAgo,
    });
    const body = {
      name: "complete_checkout",
      arguments: paying(id),
      shown: tapShows(browser),
    };
    let agreed = 0;
    const statuses: number[] = [];
    const answer = await sendTap(
      body,
      async (sent) => {
        const response = await browser.call("POST", "/api/ask/widget", sent);
        const answered = (await response.json()) as { error?: string; result: unknown };
        statuses.push(response.status);
        return { status: response.status, ...answered };
      },
      async () => {
        const confirm = { password: "correct horse battery" };
        await browser.call("POST", "/api/ask/confirm-pay", { confirm });
        agreed = await changedInSecondTab(browser, id);
        return true;
      },
    );
    expect(statuses).toEqual([401, 200]);
    nothingPaid(id);
    const refused = bagOf({ widgets: [answer?.result] });
    expect(codes(refused)).toContain("total_changed");
    expect(totalOf(refused)).toBe(agreed);
  });
});

describe("the total a screen says it shows can only refuse", () => {
  test("none, a malformed one, another checkout's or another currency pays nothing", async () => {
    const { browser, id } = await shownCheckout();
    const total = priceOf(id);
    // Another checkout of this conversation, shown at the same total.
    const other = bagOf(
      await say(
        secondTab(browser),
        "Start another checkout with the socks",
        store("create_checkout", {
          checkout: { line_items: [{ item: { id: SOCKS }, quantity: 1 }] },
        }),
        says("Here it is."),
      ),
    );
    expect(other.id).not.toBe(id);
    expect(totalOf(other)).toBe(total);
    const wrong: unknown[] = [
      null,
      "chk",
      42,
      [],
      {},
      { id },
      { id, total },
      { id, total: String(total), currency: "EUR" },
      { id, total: total + 1, currency: "EUR" },
      { id, total, currency: "USD" },
      { id: [id], total, currency: "EUR" },
      { id: other.id, total, currency: "EUR" },
      { id: "__proto__" },
      { id: "constructor" },
    ];
    for (const shown of wrong) {
      const refused = await tap(browser, id, shown);
      expect(codes(refused)).toContain("total_changed");
      expect(totalOf(refused)).toBe(total);
    }
    for (const shown of [undefined, { id, total, currency: "USD" }, wrong[11]]) {
      const yes = store("complete_checkout", paying(id));
      const refused = await sayShowing(browser, shown, "Yes, pay it", yes, says("Ok"));
      expect(codes(bagOf(refused))).toContain("total_changed");
    }
    const none = await browser.call("POST", "/api/ask/widget", {
      name: "complete_checkout",
      arguments: paying(id),
    });
    expect(codes(await drawnFrom(browser, none))).toContain("total_changed");
    nothingPaid(id);
    // The session still holds the total, and the right screen pays it.
    expect((await tap(browser, id)).status).toBe("completed");
    paidOnce(total);
  });

  test("a screen's total alone is not enough: the session must have shown it", () => {
    const shown = { id: "chk_1", total: 1695, currency: "EUR" };
    const kept = { total: 1695, currency: "EUR" };
    expect(agreedTotals({} as AskSession, shown)).toBeUndefined();
    const known = { shownTotals: { chk_1: kept } } as unknown as AskSession;
    expect(agreedTotals(known, shown)).toEqual({ chk_1: kept });
    expect(agreedTotals(known, { ...shown, id: "chk_2" })).toBeUndefined();
  });

  test("it reaches neither the store's tools, nor the model, nor the transcript", async () => {
    const { browser, id } = await shownCheckout();
    const total = priceOf(id);
    const real = protocol.handleHouseMcp;
    const read: string[] = [];
    const door = spyOn(protocol, "handleHouseMcp").mockImplementation(async (request, ...rest) => {
      read.push(await request.clone().text());
      return real(request, ...rest);
    });
    const seen = (context: unknown, reply: ReturnType<typeof says>) => {
      read.push(JSON.stringify(context));
      return reply;
    };
    const mark = "SCREEN-MARK";
    try {
      // Refused, then taken: neither goes any further than the comparison.
      const wrong = { id, total: 987654, currency: mark, note: mark };
      expect(codes(await tap(browser, id, wrong))).toContain("total_changed");
      const paid = await sayShowing(
        browser,
        { ...messageShows(browser), note: mark },
        "Yes, pay it with my card",
        (context) => seen(context, store("complete_checkout", paying(id))),
        (context) => seen(context, says("Ok")),
      );
      expect(bagOf(paid).status).toBe("completed");
    } finally {
      door.mockRestore();
    }
    paidOnce(total);
    expect(read.filter((text) => text.includes("complete_checkout")).length).toBeGreaterThan(2);
    for (const text of [...read, JSON.stringify(transcript(session().id))]) {
      expect(text).not.toContain(mark);
      expect(text).not.toContain("987654");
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
    await drawnFrom(browser, claimed);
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
