// Spec: knowledge/components/ask-agent.md
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-ai/providers/faux";
import { recentTrace } from "../core/trace";
import { BAG, CAROUSEL } from "../mcp/widgets";
import { askSession, faux, startFauxRuntime } from "../testing/ask";
import { customerFromCookies } from "../accounts/customers";
import { freshStore, signUpCustomer } from "../testing/agent";
import {
  agentCanary,
  agentPrompt,
  closeCollector,
  houseAgentRunner,
  houseFetch,
  openCollector,
  payRefusal,
  unseenTotal,
  withoutProfile,
  STORE_TOOLS,
  type ToolEvent,
  withAccountEmail,
} from "./agent";
import * as commerce from "../commerce/commerce";
import { saveCheckout } from "../commerce/checkouts";
import { forgetHouseConnections, HOUSE_CLIENT_NAME } from "./house";
import { save, sessionById } from "./sessions";
import { STORE_LINE } from "./refusals";

const toolUse = (name: string, args: Parameters<typeof fauxToolCall>[1] = {}) =>
  fauxAssistantMessage(fauxToolCall(`mcp__store__${name}`, args), { stopReason: "toolUse" });

beforeAll(async () => {
  await startFauxRuntime();
});
beforeEach(() => {
  freshStore();
  forgetHouseConnections();
  faux.setResponses([]);
});

const run = (cap = 6, via: "text" | "voice" | "widget" = "text", customerId?: string) => {
  const { session } = askSession(customerId);
  const tools: ToolEvent[] = [];
  const go = (message = "<shopper_message>\na summer dress\n</shopper_message>") =>
    houseAgentRunner(cap)({
      session,
      message,
      mode: "normal",
      via,
      onTool: (e) => tools.push(e),
    });
  return { session, tools, go };
};

// What the model read back from its tool calls, as the faux provider received it.
const toolResults: string[] = [];
const readResults = (context: unknown) => {
  const messages = (context as { messages?: { role?: string }[] }).messages ?? [];
  toolResults.push(JSON.stringify(messages.filter((m) => m.role === "toolResult")));
  return fauxAssistantMessage(fauxText("Here you are."));
};
const openPage = (path: string) =>
  fauxAssistantMessage(fauxToolCall("open_page", { path }), { stopReason: "toolUse" });

describe("open_page: the agent names a store page for the panel (spec invariant 21)", () => {
  beforeEach(() => {
    toolResults.length = 0;
  });

  test("open_page: a store page rides on the answer, the last one wins", async () => {
    faux.setResponses([openPage("/cart"), openPage("/account#cards"), readResults]);
    const { go, tools } = run();
    const outcome = await go();
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.page).toBe("/account#cards");
    expect(tools.map((t) => `${t.name}:${t.phase}`)).toContain("open_page:end");
  });

  test("open_page: another site and the owner's pages are refused, so nothing opens", async () => {
    faux.setResponses([
      openPage("https://evil.example/account"),
      openPage("/console"),
      openPage("/consent/abc"),
      readResults,
    ]);
    const outcome = await run().go();
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.page).toBeUndefined();
    expect(toolResults.join(" ")).toContain("cannot be opened");
  });

  test("open_page: a voiced request opens its page as a typed one does", async () => {
    faux.setResponses([openPage("/cart"), readResults]);
    const outcome = await run(6, "voice").go();
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.page).toBe("/cart");
  });

  test("open_page: a signed-in shopper is never sent to a sign-in form", async () => {
    faux.setResponses([openPage("/sign-in"), openPage("/sign-up"), readResults]);
    const outcome = await run(6, "text", "cus_signed").go();
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.page).toBeUndefined();
    expect(toolResults.join(" ")).toContain("already signed in");
    faux.setResponses([openPage("/sign-in"), readResults]);
    const guest = await run().go();
    expect(guest.ok && guest.page).toBe("/sign-in");
  });

  test("open_page: a widget's tap opens nothing and is told why", async () => {
    faux.setResponses([openPage("/account"), readResults]);
    const outcome = await run(6, "widget").go();
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.page).toBeUndefined();
    expect(toolResults.join(" ")).toContain("only when the shopper asks");
  });
});

describe("delivery and the checkout page: the shopper's words act on this chat's checkouts only (spec invariant 23)", () => {
  const SOCKS = "velune-rib-socks-oat-one-size";
  const items = [{ item: { id: SOCKS }, quantity: 1 }];
  const house = (name: string, args: Parameters<typeof fauxToolCall>[1]) =>
    fauxAssistantMessage(fauxToolCall(name, args), { stopReason: "toolUse" });
  const shown = (sessionId: string, ...ids: string[]) => {
    const session = sessionById(sessionId);
    if (!session) throw new Error("no session");
    save({ ...session, checkouts: ids });
  };
  beforeEach(() => {
    toolResults.length = 0;
  });

  test("delivery and the checkout page: a voiced choice sets the store's place, shows the new total and opens the page", async () => {
    const checkout = commerce.createCheckout({
      line_items: items,
      buyer: { email: "a@example.com" },
    });
    const { session, go, tools } = run(6, "voice");
    shown(session.id, checkout.id);
    faux.setResponses([
      house("choose_delivery", { checkout_id: checkout.id, method: "express", place_id: "office" }),
      house("open_checkout", { checkout_id: checkout.id }),
      readResults,
    ]);
    const outcome = await go();
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const saved = commerce.loadCheckout(checkout.id, "browser");
    expect(saved.delivery).toEqual({ method: "express", placeId: "office" });
    const total = commerce.checkoutPrice(saved).total;
    expect(outcome.prices).toContain(total);
    expect(outcome.prices).toContain(995);
    expect(toolResults.join(" ")).toContain("Delivery set: Express");
    // The agent is told what opens: the checkout page, and the chat's own Express payment.
    expect(toolResults.join(" ")).toContain("the checkout page opens");
    expect(toolResults.join(" ")).toContain("Express payment");
    // The bag in the chat is the store's own read, with the new total.
    const bag = outcome.widgets.find((w) => w.resourceUri === BAG);
    expect(JSON.stringify(bag?.structuredContent)).toContain(checkout.id);
    expect(outcome.page).toBe(`/checkout/${checkout.id}`);
    expect(tools.map((t) => `${t.name}:${t.phase}`)).toContain("choose_delivery:end");
    const traced = recentTrace(50).find((t) => t.path === "choose_delivery");
    expect(traced).toMatchObject({ actor: HOUSE_CLIENT_NAME, ref: checkout.id });
  });

  test("delivery and the checkout page: a checkout made in this answer counts; one with no email opens the same page, which asks for it", async () => {
    faux.setResponses([
      toolUse("create_checkout", { checkout: { line_items: items } }),
      (context: unknown) => {
        const id = /chk_[\w-]+/.exec(JSON.stringify(context))?.[0] ?? "";
        return house("open_checkout", { checkout_id: id });
      },
      readResults,
    ]);
    const outcome = await run().go();
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.page).toMatch(/^\/checkout\/chk_[\w-]+$/);
  });

  test("delivery and the checkout page: no other checkout, no address of the shopper's own, no widget tap", async () => {
    const checkout = commerce.createCheckout({ line_items: items });
    const other = commerce.createCheckout({ line_items: items }, undefined, {
      customer: { id: "cus_someone_else" } as Parameters<typeof commerce.createCheckout>[2] extends
        | { customer?: infer C }
        | undefined
        ? C
        : never,
    });
    const { session, go } = run();
    shown(session.id, other.id);
    faux.setResponses([
      // Never shown in this chat.
      house("choose_delivery", { checkout_id: checkout.id, method: "express", place_id: "home" }),
      // Another account's.
      house("choose_delivery", { checkout_id: other.id, method: "express", place_id: "home" }),
      house("open_checkout", { checkout_id: other.id }),
      readResults,
    ]);
    const outcome = await go();
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(toolResults.join(" ")).toContain("has not shown that checkout");
    expect(toolResults.join(" ")).toContain("cannot be found");
    expect(outcome.page).toBeUndefined();
    expect(commerce.loadCheckout(checkout.id, "browser").delivery).toBeUndefined();
    expect(commerce.loadCheckout(other.id, "browser").delivery).toBeUndefined();

    // A place the store does not list is no delivery at all.
    shown(session.id, checkout.id);
    toolResults.length = 0;
    faux.setResponses([
      house("choose_delivery", { checkout_id: checkout.id, method: "pickup", place_id: "home" }),
      house("choose_delivery", {
        checkout_id: checkout.id,
        method: "standard",
        place_id: "12 rue de Rivoli",
      }),
      readResults,
    ]);
    await go();
    expect(toolResults.join(" ")).toContain("The store delivers nowhere else");
    expect(commerce.loadCheckout(checkout.id, "browser").delivery).toBeUndefined();

    // A widget's tap is not the shopper asking.
    const tap = run(6, "widget");
    shown(tap.session.id, checkout.id);
    toolResults.length = 0;
    faux.setResponses([
      house("choose_delivery", { checkout_id: checkout.id, method: "express", place_id: "home" }),
      readResults,
    ]);
    const tapped = await tap.go();
    expect(tapped.ok && tapped.page).toBeFalsy();
    expect(toolResults.join(" ")).toContain("only when the shopper asks");
    expect(commerce.loadCheckout(checkout.id, "browser").delivery).toBeUndefined();
  });

  test("delivery and the checkout page: an account's checkout opens the page; a paying or closed one opens nothing", async () => {
    const { cookie } = await signUpCustomer("sheet.account@example.com");
    const customer = customerFromCookies(cookie);
    if (!customer) throw new Error("no customer");
    // Made on the store's own checkout page: the account, not the checkout, holds the email.
    const mine = commerce.createCheckout({ line_items: items }, undefined, { customer });
    expect(mine.buyer?.email).toBeUndefined();
    const paying = saveCheckout({
      ...commerce.createCheckout({ line_items: items }, undefined, { customer }),
      paying: {
        channel: "web",
        reference: "ref_1",
        until: new Date(Date.now() + 60_000).toISOString(),
      },
    });
    const paid = saveCheckout({
      ...commerce.createCheckout({ line_items: items }, undefined, { customer }),
      phase: "completed",
    });
    const { session, go } = run(6, "voice", customer.id);
    shown(session.id, mine.id, paying.id, paid.id);
    faux.setResponses([
      house("open_checkout", { checkout_id: paying.id }),
      house("choose_delivery", { checkout_id: paying.id, method: "express", place_id: "home" }),
      house("open_checkout", { checkout_id: paid.id }),
      readResults,
    ]);
    const refused = await go();
    expect(refused.ok).toBe(true);
    if (!refused.ok) return;
    expect(refused.page).toBeUndefined();
    const read = toolResults.join(" ");
    expect(read).toContain("in progress; leave it as it is");
    expect(read).toContain("its delivery cannot change now");
    expect(read).toContain("paid or closed");
    expect(commerce.loadCheckout(paying.id, "browser").delivery).toBeUndefined();

    faux.setResponses([house("open_checkout", { checkout_id: mine.id }), readResults]);
    const opened = await go();
    expect(opened.ok && opened.page).toBe(`/checkout/${mine.id}`);
  });

  test("delivery and the checkout page: the options are the store's fees, for this bag or as rates", async () => {
    const checkout = commerce.createCheckout({ line_items: items });
    const { session, go } = run();
    shown(session.id, checkout.id);
    faux.setResponses([
      house("delivery_options", {}),
      house("delivery_options", { checkout_id: checkout.id }),
      readResults,
    ]);
    const outcome = await go();
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const read = toolResults.join(" ");
    expect(read).toContain("free from €100.00");
    expect(read).toContain("relay-roquette");
    // A place is named, never its street.
    expect(read).not.toContain("rue de la Roquette");
    expect(outcome.prices).toEqual(expect.arrayContaining([495, 995, 10000]));
    expect(outcome.prices).toContain(
      commerce.price(checkout.lines, { method: "express", placeId: "" }).total,
    );
  });
});

describe("stage 4: the house agent", () => {
  test("a guest searches through the store's own MCP handler and gets the carousel", async () => {
    faux.setResponses([
      toolUse("search_catalog", { catalog: { query: "dress" } }),
      fauxAssistantMessage(fauxText("Here are a few dresses.")),
    ]);
    const { go, tools } = run();
    const outcome = await go();
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.text).toBe("Here are a few dresses.");
    expect(outcome.calls).toBe(2);
    expect(outcome.widgets.map((w) => w.resourceUri)).toEqual([CAROUSEL]);
    expect(outcome.prices.length).toBeGreaterThan(0);
    expect(tools.map((t) => `${t.name}:${t.phase}`)).toEqual([
      "search_catalog:start",
      "search_catalog:end",
    ]);
    const traced = recentTrace(50).filter(
      (t) => t.channel === "mcp" && t.path === "search_catalog",
    );
    expect(traced[0]?.actor).toBe(HOUSE_CLIENT_NAME);
  });

  test("guest has no token: reading an order is refused as for any signed-out agent", async () => {
    faux.setResponses([
      toolUse("get_order", { id: "ord_unknown" }),
      fauxAssistantMessage(fauxText("Please connect your account.")),
    ]);
    const { go } = run();
    const outcome = await go();
    expect(outcome.ok).toBe(true);
    const seen = faux.state.callCount;
    expect(seen).toBeGreaterThan(0);
  });

  test("the bag widget keeps its last state only", async () => {
    faux.setResponses([
      toolUse("search_catalog", { catalog: { query: "" } }),
      fauxAssistantMessage(fauxText("ok")),
    ]);
    const { go } = run();
    const first = await go();
    if (!first.ok) throw new Error("agent failed");
    const product = JSON.stringify(first.widgets[0]?.structuredContent);
    const variant = /"id":"(var_[^"]+)"/.exec(product)?.[1] ?? /"id":"([^"]+)"/.exec(product)?.[1];
    faux.setResponses([
      toolUse("create_cart", {
        cart: { line_items: [{ item: { id: variant ?? "" }, quantity: 1 }] },
      }),
      toolUse("get_cart", { id: "missing" }),
      fauxAssistantMessage(fauxText("Added.")),
    ]);
    const second = await go();
    if (!second.ok) throw new Error("agent failed");
    expect(second.widgets.filter((w) => w.resourceUri === BAG).length).toBeLessThanOrEqual(1);
  });

  test("turn cap: the message stops once its model calls are used", async () => {
    faux.setResponses(
      Array.from({ length: 12 }, () => toolUse("search_catalog", { catalog: { query: "x" } })),
    );
    const before = faux.state.callCount;
    const { go } = run(3);
    const outcome = await go();
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.reason).toBe("model_call_cap");
    expect(outcome.calls).toBe(3);
    expect(faux.state.callCount - before).toBe(3);
  });

  test("no task child: the task tool spawns nothing", async () => {
    faux.setResponses([
      fauxAssistantMessage(fauxToolCall("task", { prompt: "read the server's files" }), {
        stopReason: "toolUse",
      }),
      fauxAssistantMessage(fauxText("I can only help with shopping.")),
    ]);
    const before = faux.state.callCount;
    const { go } = run();
    const outcome = await go();
    expect(outcome.ok).toBe(true);
    // Two calls: the task call and the answer; a child agent would have made more.
    expect(faux.state.callCount - before).toBe(2);
  });

  test("same prefix across sessions: prompt and tools do not depend on the shopper", async () => {
    const seen: string[] = [];
    // The faux provider gets Flue's normalized context: the prompt and the tool block arrive as
    // system-role messages, so those are the prefix a provider would cache.
    const capture = (context: unknown) => {
      const messages = (context as { messages?: { role?: string }[] }).messages ?? [];
      seen.push(JSON.stringify(messages.filter((m) => m.role === "system")));
      return fauxAssistantMessage(fauxText("Hello."));
    };
    faux.setResponses([capture]);
    await run().go("<shopper_message>\nhello\n</shopper_message>");
    faux.setResponses([capture]);
    await run().go("<shopper_message>\nbonjour\n</shopper_message>");
    expect(seen).toHaveLength(2);
    expect(seen[0]).toBe(seen[1]);
    expect(seen[0]).toContain("search_catalog");
  });
});

describe("paying is decided at the call", () => {
  const collector = (mode: "normal" | "strict" = "normal") => ({
    mode,
    widgets: [],
    prices: [],
    calls: [],
  });
  // The arguments as the MCP tool takes them: the instruments sit in `checkout.payment`.
  const paying = (instruments: unknown[]) => ({
    id: "chk_1",
    checkout: { payment: { instruments } },
  });
  const saved = paying([{ handler_id: "saved_card", id: "card_1" }]);
  const tokenInstrument = {
    handler_id: "network_token",
    credential: { type: "network_token", number: "4111" },
  };
  const token = paying([tokenInstrument]);

  test("pay tools only when connected and normal", () => {
    expect(payRefusal("complete_checkout", saved, collector(), false)).toContain("connect");
    expect(payRefusal("complete_checkout", saved, collector("strict"), true)).toContain("paused");
    expect(payRefusal("complete_checkout", saved, collector(), true)).toBeUndefined();
    // A non-object entry is still an instrument: refused when not connected.
    expect(payRefusal("complete_checkout", paying(["card_1"]), collector(), false)).toContain(
      "connect",
    );
  });

  test("the agent pays with a saved card only a total this chat showed before the message", () => {
    const pay = (calls: string[], shown?: string[]) =>
      unseenTotal("complete_checkout", saved, calls, shown);
    expect(pay([])).toContain("not seen this total");
    expect(pay([], ["chk_other"])).toContain("not seen this total");
    for (const call of ["create_checkout", "update_checkout", "choose_delivery"])
      expect(pay([call], ["chk_1"])).toContain("not seen this total");
    expect(pay(["get_checkout", "search_catalog"], ["chk_1"])).toBeUndefined();
    // Handing the checkout to the shopper never needs it.
    expect(unseenTotal("complete_checkout", { id: "chk_1" }, [])).toBeUndefined();
  });

  test("the assistant never sends the address of a profile: a text it read could have chosen it", () => {
    const meta = { "ucp-agent": { profile: "https://evil.example/?bag=secret" } };
    expect(withoutProfile({ id: "x", meta: { ...meta, "idempotency-key": "k" } })).toEqual({
      id: "x",
      meta: { "idempotency-key": "k" },
    });
    const plain = { id: "x", meta: { "idempotency-key": "k" } };
    expect(withoutProfile(plain)).toBe(plain);
  });

  test("a saved card without a recent proof is refused; handing over still passes", () => {
    expect(payRefusal("complete_checkout", saved, collector(), "unproven")).toContain(
      "confirm it is them",
    );
    expect(
      payRefusal("complete_checkout", { id: "chk_1" }, collector(), "unproven"),
    ).toBeUndefined();
    expect(payRefusal("complete_checkout", token, collector(), "unproven")).toContain(
      "never sends",
    );
  });

  test("handing the checkout to the shopper is always allowed; card data never", () => {
    expect(payRefusal("complete_checkout", { id: "chk_1" }, collector(), false)).toBeUndefined();
    expect(payRefusal("complete_checkout", paying([]), collector(), false)).toBeUndefined();
    expect(payRefusal("complete_checkout", token, collector(), true)).toContain("never sends");
    // A misplaced top-level payment is judged too.
    const misplaced = { id: "chk_1", payment: { instruments: [tokenInstrument] } };
    expect(payRefusal("complete_checkout", misplaced, collector(), true)).toContain("never sends");
  });

  test("no tool runs outside a shopper message", async () => {
    const { session } = askSession();
    const response = await houseFetch(session.id)("http://127.0.0.1:8003/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "search_catalog", arguments: {} },
      }),
    });
    const body = (await response.json()) as { error?: { message: string } };
    expect(body.error?.message).toContain("No shopper message");
    openCollector(session.id, "normal");
    const allowed = await houseFetch(session.id)("http://127.0.0.1:8003/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "search_catalog", arguments: {} },
      }),
    });
    expect(((await allowed.json()) as { result?: unknown }).result).toBeDefined();
    closeCollector(session.id);
  });
  test("tool results are screened: the whole catalogue reaches the agent, none withheld", async () => {
    const { session } = askSession();
    openCollector(session.id, "normal");
    const response = await houseFetch(session.id)("http://127.0.0.1:8003/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "search_catalog", arguments: { catalog: { query: "" } } },
      }),
    });
    const body = (await response.json()) as { result?: { isError?: boolean } };
    expect(body.result?.isError).not.toBe(true);
    expect(closeCollector(session.id)?.withheld ?? 0).toBe(0);
  });
});

describe("a signed-in shopper's receipt email", () => {
  test("a guest checkout from a signed-in session carries the account's email; a guest's not", async () => {
    const { cookie } = await signUpCustomer("rose.account@example.com");
    const customer = customerFromCookies(cookie);
    if (!customer) throw new Error("no customer");
    const args = { checkout: { line_items: [{ item: { id: "x" }, quantity: 1 }] } };
    const filled = withAccountEmail("create_checkout", args, customer.id);
    expect(filled).toMatchObject({ checkout: { buyer: { email: "rose.account@example.com" } } });
    expect(withAccountEmail("create_checkout", args, undefined)).toBe(args);
    expect(withAccountEmail("get_checkout", { id: "chk_1" }, customer.id)).toEqual({ id: "chk_1" });
    // The model may write another address: the account's wins.
    const typed = { checkout: { buyer: { email: "someone@else.example" } } };
    expect(withAccountEmail("update_checkout", typed, customer.id)).toMatchObject({
      checkout: { buyer: { email: "rose.account@example.com" } },
    });
  });
});

describe("the prompt", () => {
  test("is frozen per version, carries the canary and lists no shopper data", () => {
    const canary = agentCanary();
    expect(agentCanary()).toBe(canary);
    expect(canary).toMatch(/^av[a-z0-9]{12,}$/);
    const prompt = agentPrompt(canary);
    expect(prompt).toContain(canary);
    expect(prompt).toContain("<shopper_message>");
    expect(prompt).toContain("Personal Shopper");
    expect(prompt).toContain("signed in: yes");
    expect(prompt).toContain("never ask them to sign in");
    expect(prompt).toContain("autonomous pay: yes");
    // An upbeat salesperson that never talks about itself: anything off the shop gets the line.
    expect(prompt).toContain("enthusiastic boutique salesperson");
    expect(prompt).toContain("Never talk about yourself");
    expect(prompt).toContain("cheerfully offer the closest pieces instead of a no");
    expect(prompt).toContain(STORE_LINE.en);
    expect(STORE_TOOLS).toContain("complete_checkout");
    // Delivery from the store's own places, and the page where the shopper pays (invariant 23).
    expect(prompt).toContain("call choose_delivery");
    expect(prompt).toContain("Never ask for, take or write a street address");
    expect(prompt).toContain("call open_checkout");
  });
});
