// The page's WebMCP tools: the draft's naming rules and Chrome's size budgets, all-or-none
// registration, none on the shopper's own pages, no payment, the same cart and checkout calls as
// the buttons, and the conversational checkout's steps, run against the real API.
// Spec: knowledge/components/webmcp.md
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { originTrialToken } from "../proxy";
import { handle } from "../server/api";
import { PRODUCTS } from "../server/catalog/catalog";
import { loadCheckout } from "../server/commerce/commerce";
import { list } from "../server/core/db";
import { freshStore, ORIGIN, randomIp, signUpCustomer } from "../server/testing/agent";
import { fake } from "../server/testing/fake-adyen";
import { sessionWebhook } from "../server/testing/session-webhook";
import { bagDeps, bagSync } from "./bagLive";
import { addToCart, bagCheckoutMemory, bagPaid, readCart, setCartQuantity } from "./client";
import { STEP_NAMES } from "./conversation";
import {
  type CatalogProduct,
  type JsonSchema,
  type ModelContext,
  registerAll,
  resumePath,
  type ShopDeps,
  shopTools,
  toolsAllowedOn,
  type WebMcpTool,
} from "./webmcp";
import { readStepAnswer } from "./webmcp-checkout";

// The browser globals the cart writes to, restored afterwards for the other test files.
const saved = {
  window: globalThis.window,
  localStorage: globalThis.localStorage,
  fetch: globalThis.fetch,
};
const storage = new Map<string, string>();
beforeAll(() => {
  Object.assign(globalThis, {
    window: new EventTarget(),
    localStorage: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => void storage.set(k, v),
      removeItem: (k: string) => void storage.delete(k),
    },
    // The bag's sync calls the store as the page does: the same API, with the page's cookie.
    fetch: (url: string, init: RequestInit = {}) =>
      handle(
        new Request(ORIGIN + url, {
          method: init.method,
          body: init.body,
          headers: {
            ...(init.headers as Record<string, string>),
            // One address per request, as the other suites do: the store limits each address.
            "x-forwarded-for": randomIp(),
            ...(cookie ? { cookie } : {}),
          },
        }),
      ),
  });
});
afterAll(() => Object.assign(globalThis, saved));

let navigated: string[];
// The store's session and the page's address, as the page would read them.
let signedIn: boolean;
let here: string;
// The page's session cookie, when a test signs the shopper in for real.
let cookie: string | undefined;
let deps: ShopDeps;
// How many times a tool told the page the bag question was answered.
let answered: number;
let tools: Record<string, WebMcpTool>;

beforeEach(() => {
  freshStore();
  storage.clear();
  navigated = [];
  signedIn = false;
  here = "/shop";
  cookie = undefined;
  answered = 0;
  deps = {
    async catalog(filters) {
      const params = new URLSearchParams();
      if (filters.q) params.set("q", filters.q);
      if (filters.category) params.set("category", filters.category);
      if (filters.maxPrice !== undefined) params.set("max_price", String(filters.maxPrice));
      const response = await handle(new Request(`${ORIGIN}/api/catalog?${params}`));
      return ((await response.json()) as { products: CatalogProduct[] }).products;
    },
    cart: { read: readCart, add: addToCart, setQuantity: setCartQuantity },
    async createCheckout(lines, email) {
      const response = await handle(
        new Request(`${ORIGIN}/api/checkouts`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(email ? { lines, email } : { lines }),
        }),
      );
      const body = (await response.json()) as { id?: string };
      return response.ok ? body.id : undefined;
    },
    navigate: (path) => void navigated.push(path),
    origin: ORIGIN,
    signedIn: async () => signedIn,
    here: () => here,
    async step(name, input) {
      const response = await handle(
        new Request(`${ORIGIN}/api/conversation/${name}`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-forwarded-for": randomIp(),
            ...(cookie ? { cookie } : {}),
          },
          body: JSON.stringify(input),
        }),
      );
      // Read as the page reads it, so a shape the page would drop fails here too.
      return readStepAnswer(await response.json());
    },
    bagCheckout: { ...bagCheckoutMemory, paid: bagPaid },
    bagSync: {
      meet: () => bagSync.meet(),
      settle: () => bagSync.settle(),
      choose: (question, choice) => bagSync.choose(question, choice),
      owner: () => bagDeps.marker(),
      answered: () => void answered++,
    },
  };
  tools = Object.fromEntries(shopTools(deps).map((t) => [t.name, t]));
});

// The JSON Schema keywords the output schemas use, and a checker for exactly those: the draft lets
// an agent reject an answer that does not validate against the tool's outputSchema.
const KEYWORDS = new Set([
  "type",
  "properties",
  "required",
  "additionalProperties",
  "items",
  "const",
  "minimum",
  "oneOf",
  "format",
  "description",
]);
const TYPES: Record<string, (v: unknown) => boolean> = {
  object: (v) => typeof v === "object" && v !== null && !Array.isArray(v),
  array: Array.isArray,
  string: (v) => typeof v === "string",
  number: (v) => typeof v === "number" && Number.isFinite(v),
  integer: (v) => Number.isInteger(v),
  boolean: (v) => typeof v === "boolean",
};

function keywordsKnown(schema: JsonSchema): boolean {
  const s = schema as Record<string, any>;
  return (
    Object.keys(s).every((k) => KEYWORDS.has(k)) &&
    (!s.type || s.type in TYPES) &&
    Object.values((s.properties ?? {}) as Record<string, JsonSchema>).every(keywordsKnown) &&
    (!s.items || keywordsKnown(s.items)) &&
    ((s.oneOf ?? []) as JsonSchema[]).every(keywordsKnown)
  );
}

function violations(schema: JsonSchema, value: unknown, at = "$"): string[] {
  const s = schema as Record<string, any>;
  const out: string[] = [];
  if ("const" in s && value !== s.const) out.push(`${at} is not ${JSON.stringify(s.const)}`);
  if (s.type && !TYPES[s.type]!(value)) return [...out, `${at} is not ${s.type}`];
  if (typeof value === "number" && s.minimum !== undefined && value < s.minimum)
    out.push(`${at} is under ${s.minimum}`);
  if (s.format === "uri" && !URL.canParse(String(value))) out.push(`${at} is not a URI`);
  if (s.type === "object") {
    const object = value as Record<string, unknown>;
    for (const key of s.required ?? []) if (!(key in object)) out.push(`${at}.${key} is missing`);
    for (const [key, item] of Object.entries(object)) {
      if (s.properties?.[key]) out.push(...violations(s.properties[key], item, `${at}.${key}`));
      else if (s.additionalProperties === false) out.push(`${at}.${key} is not allowed`);
    }
  }
  if (s.type === "array" && s.items)
    (value as unknown[]).forEach((item, i) => {
      out.push(...violations(s.items, item, `${at}[${i}]`));
    });
  if (s.oneOf) {
    const matched = (s.oneOf as JsonSchema[]).filter((b) => !violations(b, value, at).length);
    if (matched.length !== 1) out.push(`${at} matches ${matched.length} of oneOf`);
  }
  return out;
}

// Every answer in these tests is checked, as JSON, against the schema its tool declares.
async function run(name: string, input: Record<string, unknown> = {}) {
  const tool = tools[name]!;
  const answer = JSON.parse(JSON.stringify(await tool.execute(input)));
  expect({ [name]: violations(tool.outputSchema!, answer) }).toEqual({ [name]: [] });
  return answer as Record<string, any>;
}
const size = (value: unknown) => JSON.stringify(value).length;

// Seven shop tools (the bag's question among them), the create-account page, and the checkout's
// nine steps.
const TOOLS = 17;

describe("the tool list", () => {
  test("names, titles and descriptions keep to the draft and Chrome's budgets", () => {
    const list = shopTools(deps);
    expect(list.map((t) => t.name)).toEqual([
      "search_catalog",
      "view_cart",
      "resolve_cart",
      "add_to_cart",
      "update_cart_item",
      "start_checkout",
      "start_sign_in",
      "start_sign_up",
      ...STEP_NAMES,
    ]);
    expect(list).toHaveLength(TOOLS);
    for (const tool of list) {
      expect(tool.name).toMatch(/^[A-Za-z0-9_.-]{1,30}$/);
      expect(tool.title.length).toBeGreaterThan(0);
      expect(tool.description.length).toBeGreaterThan(0);
      expect(tool.description.length).toBeLessThanOrEqual(500);
      const properties = (tool.inputSchema.properties ?? {}) as Record<string, any>;
      for (const [key, schema] of Object.entries(properties)) {
        expect(`${tool.name}.${key}`).toMatch(/^[a-z_.]+$/);
        expect(schema.description.length).toBeGreaterThan(0);
        expect(schema.description.length).toBeLessThanOrEqual(150);
      }
    }
  });

  test("every tool declares an object outputSchema in the keywords checked here", () => {
    for (const tool of shopTools(deps)) {
      expect(tool.outputSchema?.type).toBe("object");
      expect(`${tool.name} ${keywordsKnown(tool.outputSchema!)}`).toBe(`${tool.name} true`);
      expect(JSON.parse(JSON.stringify(tool.outputSchema))).toEqual(tool.outputSchema!);
    }
  });

  test("the output check is not vacuous: a wrong answer fails it", () => {
    const schema = (name: string) => shopTools(deps).find((t) => t.name === name)!.outputSchema!;
    expect(violations(schema("add_to_cart"), { added: true })).not.toEqual([]);
    expect(violations(schema("add_to_cart"), { added: false, reason: "choose_size" })).not.toEqual(
      [],
    );
    expect(violations(schema("start_checkout"), { started: false, reason: "other" })).not.toEqual(
      [],
    );
    expect(
      violations(schema("view_cart"), { lines: [], items: 0, subtotal_eur: 0, extra: 1 }),
    ).not.toEqual([]);
    expect(violations(schema("search_catalog"), { products: [{}], more: 0 })).not.toEqual([]);
  });

  test("no tool pays or reads orders; only the reads say they are read-only", () => {
    for (const tool of shopTools(deps)) {
      expect(`${tool.name} ${tool.description}`).not.toMatch(/\b(complete|order)/i);
      expect(JSON.stringify(tool.inputSchema)).not.toMatch(/payment|instrument|card/i);
    }
    expect(
      shopTools(deps)
        .filter((t) => t.annotations?.readOnlyHint)
        .map((t) => t.name),
    ).toEqual([
      "search_catalog",
      "view_cart",
      "list_saved_addresses",
      "list_delivery_options",
      "get_checkout_status",
    ]);
  });

  test("no tools on the shopper's own pages", () => {
    for (const path of ["/account", "/account/x", "/consent/ar_1", "/device", "/back-office"])
      expect(`${path} ${toolsAllowedOn(path)}`).toBe(`${path} false`);
    for (const path of ["/", "/shop", "/products/velune-trench", "/cart", "/checkout/chk_1"])
      expect(`${path} ${toolsAllowedOn(path)}`).toBe(`${path} true`);
    expect(toolsAllowedOn("/accounting")).toBe(true);
  });
});

describe("registration", () => {
  const context = (register: (name: string) => unknown, unregister?: (name: string) => void) => {
    const signals: AbortSignal[] = [];
    const ctx: ModelContext = {
      registerTool(tool, options) {
        signals.push(options!.signal!);
        return register(tool.name);
      },
      ...(unregister ? { unregisterTool: unregister } : {}),
    };
    return { ctx, signals };
  };

  test("all tools register under one signal, which unregisters them on abort", async () => {
    const { ctx, signals } = context(() => Promise.resolve(undefined));
    const controller = new AbortController();
    expect(await registerAll(ctx, shopTools(deps), controller)).toBe(true);
    expect(signals).toHaveLength(TOOLS);
    expect(new Set(signals).size).toBe(1);
    expect(signals[0]!.aborted).toBe(false);
  });

  test("a browser that waits for late tools is told when these are registered", async () => {
    const order: string[] = [];
    const { ctx } = context((name) => {
      order.push(name);
      return Promise.resolve(undefined);
    });
    let waited: Promise<unknown> | undefined;
    ctx.waitForToolsUntil = (ready) => {
      waited = ready.then(() => order.push("ready"));
    };
    expect(await registerAll(ctx, shopTools(deps), new AbortController())).toBe(true);
    await waited;
    expect(order).toHaveLength(TOOLS + 1);
    expect(order.at(-1)).toBe("ready");
  });

  test("the wait settles on a refusal too, and a browser that refuses the wait keeps its tools", async () => {
    const failing = context((name) =>
      name === "add_to_cart" ? Promise.reject(new Error("InvalidStateError")) : undefined,
    );
    let settled = false;
    failing.ctx.waitForToolsUntil = (ready) => void ready.then(() => (settled = true));
    expect(await registerAll(failing.ctx, shopTools(deps), new AbortController())).toBe(false);
    await Promise.resolve();
    expect(settled).toBe(true);

    const refusing = context(() => undefined);
    refusing.ctx.waitForToolsUntil = () => {
      throw new TypeError("not allowed");
    };
    expect(await registerAll(refusing.ctx, shopTools(deps), new AbortController())).toBe(true);
    expect(refusing.signals).toHaveLength(TOOLS);
  });

  test("one refusal, even a thrown one, aborts the signal so none stays", async () => {
    for (const fail of [
      (name: string) =>
        name === "add_to_cart" ? Promise.reject(new Error("InvalidStateError")) : undefined,
      (name: string) => {
        if (name === "view_cart") throw new TypeError("bad schema");
      },
    ]) {
      const { ctx, signals } = context(fail);
      const controller = new AbortController();
      expect(await registerAll(ctx, shopTools(deps), controller)).toBe(false);
      expect(signals[0]!.aborted).toBe(true);
    }
  });

  test("on builds that unregister by name, the abort does that for every tool", async () => {
    const gone: string[] = [];
    const { ctx } = context(
      () => undefined,
      (name) => void gone.push(name),
    );
    const controller = new AbortController();
    await registerAll(ctx, shopTools(deps), controller);
    expect(gone).toEqual([]);
    controller.abort();
    expect(gone).toHaveLength(TOOLS);
  });
});

describe("the tools", () => {
  test("search returns compact products within 1.5K, filtered like the shop", async () => {
    const all = await run("search_catalog");
    expect(all.products).toHaveLength(8);
    expect(all.more).toBe(PRODUCTS.length - 8);
    expect(size(all)).toBeLessThanOrEqual(1500);
    expect(all.products[0]).toEqual({
      product_id: "velune-trench",
      title: "Linen-blend trench coat",
      price_eur: 189,
      colours: ["Sand", "Olive"],
      sizes: ["S", "M", "L"],
    });
    const bags = await run("search_catalog", { category: "bags", limit: 20 });
    expect(bags.products.map((p: { product_id: string }) => p.product_id)).toEqual([
      "velune-market-tote",
      "velune-crossbody",
      "velune-weekender",
      "velune-laptop-backpack",
      "velune-bucket-bag",
      "velune-sling-pack",
      "velune-satin-evening-bag",
    ]);
    // The navy weekender is sold out: only what can be bought is offered.
    expect(bags.products[2].colours).not.toContain("Navy");
    const cheap = await run("search_catalog", { max_price_eur: 30, limit: 20 });
    for (const p of cheap.products) expect(p.price_eur).toBeLessThanOrEqual(30);
  });

  test("add_to_cart asks for a colour and size, then adds the variant the shop page would", async () => {
    const vague = await run("add_to_cart", { product_id: "velune-trench" });
    expect(vague).toEqual({ added: false, reason: "choose_colour", colours: ["Sand", "Olive"] });
    const noSize = await run("add_to_cart", { product_id: "velune-trench", colour: "olive" });
    expect(noSize.reason).toBe("choose_size");
    const added = await run("add_to_cart", {
      product_id: "velune-trench",
      colour: "olive",
      size: "m",
      quantity: 2,
    });
    expect(added).toEqual({
      added: true,
      variant_id: "velune-trench-olive-m",
      in_cart: 2,
      cart_items: 2,
    });
    expect(readCart()).toEqual([{ variantId: "velune-trench-olive-m", quantity: 2 }]);
  });

  test("a single-size product needs no size, a sold-out variant is refused, ten is the most", async () => {
    const tote = await run("add_to_cart", { product_id: "velune-weekender", colour: "Navy" });
    expect(tote.added).toBe(false);
    expect(tote.reason).toBe("sold_out");
    expect(tote.in_stock.length).toBeGreaterThan(0);
    await run("add_to_cart", { product_id: "velune-crossbody", colour: "Black", quantity: 9 });
    const capped = await run("add_to_cart", {
      product_id: "velune-crossbody",
      colour: "Black",
      quantity: 9,
    });
    expect(capped.in_cart).toBe(10);
    expect((await run("add_to_cart", { product_id: "nope" })).reason).toBe("unknown_product");
  });

  test("view_cart and update_cart_item work on the same cart as the page", async () => {
    expect(await run("view_cart")).toEqual({
      lines: [],
      items: 0,
      subtotal_eur: 0,
      signed_in: false,
    });
    addToCart("velune-trench-olive-m", 1);
    addToCart("velune-rib-socks-oat-one-size", 3);
    addToCart("velune-oxford-shirt-white-s", 1);
    addToCart("velune-wool-beanie-oat-one-size", 1);
    addToCart("velune-crossbody-black-one-size", 1);
    const cart = await run("view_cart");
    expect(cart.items).toBe(7);
    expect(cart.lines[1]).toEqual({
      variant_id: "velune-rib-socks-oat-one-size",
      title: "Cotton rib socks, Oat, One size",
      quantity: 3,
      price_eur: 12,
    });
    expect(size(cart)).toBeLessThanOrEqual(1500);
    expect(await run("update_cart_item", { variant_id: "nope", quantity: 1 })).toEqual(
      expect.objectContaining({ updated: false, reason: "not_in_cart" }),
    );
    expect(
      (await run("update_cart_item", { variant_id: "velune-trench-olive-m", quantity: 11 })).reason,
    ).toBe("quantity_0_to_10");
    const removed = await run("update_cart_item", {
      variant_id: "velune-rib-socks-oat-one-size",
      quantity: 0,
    });
    expect(removed).toEqual({ updated: true, removed: true, cart_items: 4 });
    expect(readCart().map((l) => l.variantId)).not.toContain("velune-rib-socks-oat-one-size");
  });

  test("start_checkout makes the server's checkout from known lines, then opens its page", async () => {
    expect(await run("start_checkout")).toEqual({ started: false, reason: "empty_cart" });
    addToCart("velune-rib-socks-oat-one-size", 2);
    addToCart("velune-retired-item", 1);
    expect((await run("start_checkout", { email: "not an email" })).reason).toBe("invalid_email");
    const started = await run("start_checkout", { email: "ada@example.com" });
    expect(started.started).toBe(true);
    expect(started.url).toBe(`${ORIGIN}/checkout/${started.checkout_id}`);
    expect(navigated).toEqual([`/checkout/${started.checkout_id}`]);
    // The cart stays until its order is paid: Back from the checkout shows it again.
    expect(readCart()).toHaveLength(2);
    const checkout = loadCheckout(started.checkout_id, "browser");
    expect(checkout.lines.map((l) => [l.variantId, l.quantity])).toEqual([
      ["velune-rib-socks-oat-one-size", 2],
    ]);
    expect(checkout.buyer?.email).toBe("ada@example.com");
  });

  test("start_checkout with no email invents none: the checkout page asks the shopper", async () => {
    addToCart("velune-rib-socks-oat-one-size", 1);
    const started = await run("start_checkout");
    expect(started.started).toBe(true);
    const checkout = loadCheckout(started.checkout_id, "browser");
    expect(checkout.buyer?.email).toBeUndefined();
    expect(started.next).toContain("contact, delivery and payment are theirs");
  });

  test("a refused checkout keeps the cart and stays on the page", async () => {
    addToCart("velune-rib-socks-oat-one-size", 1);
    deps.createCheckout = async () => undefined;
    tools = Object.fromEntries(shopTools(deps).map((t) => [t.name, t]));
    expect(await run("start_checkout")).toEqual({ started: false, reason: "refused" });
    expect(readCart()).toHaveLength(1);
    expect(navigated).toEqual([]);
  });
});

describe("signing in", () => {
  const SOCKS = "velune-rib-socks-oat-one-size";

  test("start_sign_in opens the store's own sign-in, returning where the store chose, and claims no sign-in", async () => {
    here = "/cart";
    const started = await run("start_sign_in");
    expect(started).toEqual({
      started: true,
      signed_in: false,
      url: `${ORIGIN}/sign-in?next=%2Fcart`,
      returns_to: "/cart",
      next: expect.stringContaining("This does not say they signed in"),
    });
    expect(navigated).toEqual(["/sign-in?next=%2Fcart"]);
    expect(size(started)).toBeLessThanOrEqual(1500);
  });

  test("start_sign_in takes nothing from the agent: no destination, no credential", () => {
    const tool = tools.start_sign_in!;
    expect(tool.inputSchema).toEqual({
      type: "object",
      properties: {},
      additionalProperties: false,
    });
    expect(tool.annotations?.readOnlyHint).toBe(false);
    for (const t of shopTools(deps))
      expect(`${t.name} ${JSON.stringify(t.inputSchema)}`).not.toMatch(
        /password|passcode|cookie|token|otp|secret/i,
      );
  });

  test("the return is this page's path when it is a shopping page, else the bag", () => {
    for (const [from, to] of [
      ["/", "/"],
      ["/shop", "/shop"],
      ["/products/velune-trench", "/products/velune-trench"],
      ["/checkout/chk_g_1", "/checkout/chk_g_1"],
      // A payment's return parameters are not replayed after a sign-in.
      ["/checkout/chk_g_1?sessionId=CS1&redirectResult=abc", "/checkout/chk_g_1"],
      ["/shop?q=coat#top", "/shop"],
      ["/account", "/cart"],
      ["/back-office", "/cart"],
      ["/consent/ar_1", "/cart"],
      ["/sign-in", "/cart"],
      ["/sign-up", "/cart"],
      ["//evil.example", "/cart"],
      ["/\\evil.example", "/cart"],
      ["/a%2F%2Fevil.example", "/cart"],
      ["https://evil.example/cart", "/cart"],
      ["", "/cart"],
    ] as const)
      expect(`${from} -> ${resumePath(from)}`).toBe(`${from} -> ${to}`);
  });

  test("signed in already: nothing opens and nothing is asked", async () => {
    signedIn = true;
    expect(await run("start_sign_in")).toEqual({
      started: false,
      reason: "already_signed_in",
      signed_in: true,
    });
    expect(navigated).toEqual([]);
  });

  test("asked again on the sign-in page, it opens nothing: no loop", async () => {
    for (const page of ["/sign-in", "/sign-up"]) {
      here = page;
      const again = await run("start_sign_in");
      expect([again.started, again.reason, again.signed_in]).toEqual([
        false,
        "sign_in_open",
        false,
      ]);
    }
    expect(navigated).toEqual([]);
  });

  test("a guest checkout never asks for a sign-in; only account: true does, and then makes none", async () => {
    addToCart(SOCKS, 1);
    const asked = await run("start_checkout", { account: true });
    expect(asked).toEqual({
      started: false,
      reason: "sign_in_required",
      next_action: "start_sign_in",
      next: expect.stringContaining("no checkout was made"),
    });
    expect(list("checkouts")).toHaveLength(0);
    expect(navigated).toEqual([]);
    expect(readCart()).toEqual([{ variantId: SOCKS, quantity: 1 }]);
    // account: false, or nothing, is the guest checkout, as before.
    const guest = await run("start_checkout", { account: false });
    expect([guest.started, guest.signed_in]).toEqual([true, false]);
    expect(list("checkouts")).toHaveLength(1);
  });

  test("after the sign-in the same cart is there and the checkout is made once", async () => {
    addToCart(SOCKS, 2);
    here = "/cart";
    await run("start_checkout", { account: true });
    await run("start_sign_in");
    expect((await run("view_cart")).signed_in).toBe(false);
    // The shopper signed in on the page; the page came back to /cart.
    signedIn = true;
    const cart = await run("view_cart");
    expect([cart.signed_in, cart.items]).toEqual([true, 2]);
    expect(readCart()).toEqual([{ variantId: SOCKS, quantity: 2 }]);
    const started = await run("start_checkout", { account: true });
    expect([started.started, started.signed_in]).toEqual([true, true]);
    expect(list("checkouts")).toHaveLength(1);
    expect(navigated).toEqual(["/sign-in?next=%2Fcart", `/checkout/${started.checkout_id}`]);
  });

  test("a sign-in that never happens leaves the guest path open", async () => {
    addToCart(SOCKS, 1);
    await run("start_sign_in");
    expect((await run("view_cart")).signed_in).toBe(false);
    expect((await run("start_checkout", { account: true })).reason).toBe("sign_in_required");
    expect((await run("start_checkout")).started).toBe(true);
  });
});

describe("creating an account", () => {
  test("start_sign_up opens the store's own page, returning where the store chose, and claims no account", async () => {
    here = "/products/velune-trench";
    const started = await run("start_sign_up");
    expect(started).toEqual({
      started: true,
      signed_in: false,
      url: `${ORIGIN}/sign-up?next=%2Fproducts%2Fvelune-trench`,
      returns_to: "/products/velune-trench",
      next: expect.stringContaining("This does not say an account exists"),
    });
    expect(navigated).toEqual(["/sign-up?next=%2Fproducts%2Fvelune-trench"]);
    expect(tools.start_sign_up!.inputSchema).toEqual({
      type: "object",
      properties: {},
      additionalProperties: false,
    });
  });

  test("signed in already, or asked again on the page itself, it opens nothing", async () => {
    here = "/sign-up";
    const again = await run("start_sign_up");
    expect([again.started, again.reason, again.signed_in]).toEqual([false, "sign_up_open", false]);
    here = "/shop";
    signedIn = true;
    expect(await run("start_sign_up")).toEqual({
      started: false,
      reason: "already_signed_in",
      signed_in: true,
    });
    expect(navigated).toEqual([]);
  });
});

describe("the checkout's steps on the page", () => {
  const SOCKS = "velune-rib-socks-oat-one-size";
  const CONTACT = {
    first_name: "Ada",
    last_name: "Lovelace",
    email: "ada@example.com",
    phone: "+33612345678",
  };

  test("begin_checkout asks the mode once and makes nothing until it is given", async () => {
    addToCart(SOCKS, 2);
    const asked = await run("begin_checkout");
    expect(asked.error.code).toBe("checkout_mode_required");
    expect(asked.error.choices).toEqual(["sign_in", "sign_up", "guest"]);
    expect(list("checkouts")).toHaveLength(0);
    expect(bagCheckoutMemory.remembered()).toBeUndefined();
    expect(navigated).toEqual([]);
  });

  test("a guest goes from the bag to the payment page's link without leaving the page", async () => {
    addToCart(SOCKS, 2);
    addToCart("velune-retired-item", 1);
    const begun = await run("begin_checkout", { mode: "guest" });
    const id = begun.checkout.checkout_id as string;
    expect(begun.checkout.items.map((i: { variant_id: string }) => i.variant_id)).toEqual([SOCKS]);
    expect([begun.checkout.status, begun.checkout.mode, begun.checkout.signed_in]).toEqual([
      "unpaid",
      "guest",
      false,
    ]);
    // The checkout is the bag's own, as the cart's Checkout button would have left it.
    expect(bagCheckoutMemory.remembered()).toBe(id);

    const contact = await run("set_checkout_contact", {
      checkout_id: id,
      revision: begun.checkout.revision,
      ...CONTACT,
    });
    // What the shopper typed is not read back.
    expect(JSON.stringify(contact)).not.toContain(CONTACT.email);
    expect(JSON.stringify(contact)).not.toContain(CONTACT.phone);

    const listed = await run("list_delivery_options", { checkout_id: id });
    const pickup = listed.options.find((o: { requires_address: boolean }) => !o.requires_address);
    const chosen = await run("select_delivery_option", {
      checkout_id: id,
      revision: listed.revision,
      option_id: pickup.id,
    });
    expect(size(listed)).toBeLessThanOrEqual(1500);
    expect(chosen.checkout.totals.total).toBe(chosen.checkout.totals.subtotal + pickup.amount);

    const prepared = await run("prepare_payment", {
      checkout_id: id,
      revision: chosen.checkout.revision,
      confirmed_total: chosen.checkout.totals.total,
    });
    expect(prepared.checkout.next_action.type).toBe("open_payment_page");
    expect(prepared.checkout.next_action.url).toStartWith("https://");
    expect(prepared.checkout.status).toBe("action_required");
    // The tool hands the link over; opening it is the shopper's move, and nothing is paid.
    expect(navigated).toEqual([]);
    expect(list("orders")).toHaveLength(0);
    expect((await run("get_checkout_status", { checkout_id: id })).checkout.status).toBe(
      "action_required",
    );
    expect(readCart()).toHaveLength(2);
  });

  test("begin_checkout twice resumes the bag's checkout instead of making a second", async () => {
    addToCart(SOCKS, 1);
    const first = await run("begin_checkout", { mode: "guest" });
    const again = await run("begin_checkout", { mode: "guest" });
    expect(again.checkout.checkout_id).toBe(first.checkout.checkout_id);
    expect(list("checkouts")).toHaveLength(1);
  });

  test("a remembered checkout that is gone is replaced; one the agent names is answered as it stands", async () => {
    addToCart(SOCKS, 1);
    bagCheckoutMemory.remember("chk_gone_1");
    const begun = await run("begin_checkout", { mode: "guest" });
    expect(begun.checkout.status).toBe("unpaid");
    expect(bagCheckoutMemory.remembered()).toBe(begun.checkout.checkout_id);
    const named = await run("begin_checkout", { mode: "guest", checkout_id: "chk_gone_2" });
    expect(named.error.code).toBe("not_found");
    expect(bagCheckoutMemory.remembered()).toBe(begun.checkout.checkout_id);
    expect(list("checkouts")).toHaveLength(1);
  });

  test("a bag emptied since begins nothing: the remembered checkout does not come back with the removed piece", async () => {
    addToCart(SOCKS, 1);
    const first = await run("begin_checkout", { mode: "guest" });
    expect(first.checkout.status).toBe("unpaid");
    await run("update_cart_item", { variant_id: SOCKS, quantity: 0 });
    const again = await run("begin_checkout", { mode: "guest" });
    expect(again.error.code).toBe("empty_checkout");
    expect(again.checkout).toBeUndefined();
    // Named by the agent, it is still answered as it stands: that is a resume, asked for.
    const named = await run("begin_checkout", {
      mode: "guest",
      checkout_id: first.checkout.checkout_id,
    });
    expect(named.checkout.checkout_id).toBe(first.checkout.checkout_id);
  });

  test("account mode signed out makes nothing and names the sign-in; signed in, it is the account's", async () => {
    addToCart(SOCKS, 1);
    const asked = await run("begin_checkout", { mode: "account" });
    expect(asked.error.code).toBe("sign_in_required");
    expect(list("checkouts")).toHaveLength(0);
    cookie = (await signUpCustomer()).cookie;
    const begun = await run("begin_checkout", { mode: "account" });
    expect([begun.checkout.mode, begun.checkout.signed_in]).toEqual(["account", true]);
    // Without the session, the account's checkout answers no one.
    cookie = undefined;
    const other = await run("get_checkout_status", { checkout_id: begun.checkout.checkout_id });
    expect(other.error.code).toBe("sign_in_required");
    expect(other.checkout).toBeUndefined();
  });

  test("a store that does not answer is a refusal the agent can read", async () => {
    deps.step = async () => ({
      error: { code: "store_unavailable", message: "The store did not answer." },
    });
    tools = Object.fromEntries(shopTools(deps).map((t) => [t.name, t]));
    addToCart(SOCKS, 1);
    expect((await run("begin_checkout", { mode: "guest" })).error.code).toBe("store_unavailable");
    expect(bagCheckoutMemory.remembered()).toBeUndefined();
  });

  // Seen in a browser, 2026-12-04: the page read the list of options as no answer at all.
  test("the page reads each of the store's four answers, and anything else as no answer", () => {
    const options = { checkout_id: "chk_1", revision: "rev_1", currency: "EUR", options: [] };
    expect(readStepAnswer(options)).toBe(options as never);
    const view = { checkout: { checkout_id: "chk_1" } };
    expect(readStepAnswer(view)).toBe(view as never);
    const refusal = { error: { code: "stale_revision", message: "Read the checkout again." } };
    expect(readStepAnswer(refusal)).toBe(refusal as never);
    const places = { checkout_id: "chk_1", revision: "rev_1", addresses: [] };
    expect(readStepAnswer(places)).toBe(places as never);
    for (const body of [
      undefined,
      null,
      "",
      "<html>",
      [],
      {},
      { options: "none" },
      { addresses: "none" },
      { error: 1 },
    ])
      expect((readStepAnswer(body) as { error: { code: string } }).error.code).toBe(
        "store_unavailable",
      );
  });

  test("the step tools take no credential and no card data", () => {
    for (const name of STEP_NAMES)
      expect(`${name} ${JSON.stringify(tools[name]!.inputSchema)}`).not.toMatch(
        /password|passcode|cookie|token|otp|secret|pan\b|cvc|cvv|expiry|iban/i,
      );
  });
});

// The owner's WebMCP test of 2026-12-04 (ADR-033), through the page's own tools, the page's own
// bag sync and the real API: what a paid order leaves in the bag, and what a start brings back.
describe("after the order, the bag", () => {
  const SOCKS = "velune-rib-socks-oat-one-size";
  const TRENCH = "velune-trench-olive-m";
  const CONTACT = {
    first_name: "Ada",
    last_name: "Lovelace",
    email: "ada@example.com",
    phone: "+33612345678",
  };
  const bag = () => readCart().map((l) => [l.variantId, l.quantity]);

  // From the bag to the payment page's link, at a pickup point: no address to give.
  async function toLink(mode?: "guest") {
    const begun = await run("begin_checkout", mode ? { mode } : {});
    const id = begun.checkout.checkout_id as string;
    let revision = begun.checkout.revision as string;
    if (mode === "guest")
      revision = (await run("set_checkout_contact", { checkout_id: id, revision, ...CONTACT }))
        .checkout.revision;
    const listed = await run("list_delivery_options", { checkout_id: id });
    const pickup = listed.options.find((o: { requires_address: boolean }) => !o.requires_address);
    const chosen = await run("select_delivery_option", {
      checkout_id: id,
      revision,
      option_id: pickup.id,
    });
    const total = chosen.checkout.totals.total as number;
    const prepared = await run("prepare_payment", {
      checkout_id: id,
      revision: chosen.checkout.revision,
      confirmed_total: total,
    });
    expect(prepared.checkout.status).toBe("action_required");
    return { id, total };
  }
  // The shopper pays on Adyen's page, on any device: the return carries no session of the store's
  // and only redirects; Adyen's webhook places the order (ADR-034).
  async function payElsewhere(id: string, total: number) {
    const back = await handle(
      new Request(`${ORIGIN}/api/checkouts/${id}/paid?sessionId=CS_${id}-s1&sessionResult=r`, {
        headers: { "x-forwarded-for": randomIp() },
      }),
    );
    expect(back.status).toBe(303);
    sessionWebhook(`CS_${id}-s1`, "PSPHOSTED", { amount: total });
  }
  const accountBag = async () =>
    (await (
      await handle(new Request(`${ORIGIN}/api/account/bag`, { headers: { cookie: cookie! } }))
    ).json()) as {
      lines: { variantId: string; quantity: number }[];
      settled: string[];
    };

  test("a guest's paid lines are out of the cart once the status says confirmed, and stay out", async () => {
    addToCart(SOCKS, 2);
    const { id, total } = await toLink("guest");
    // A link made, or a page that waits, takes nothing.
    expect(bag()).toEqual([[SOCKS, 2]]);
    expect((await run("view_cart")).items).toBe(2);
    await payElsewhere(id, total);
    const status = await run("get_checkout_status", { checkout_id: id });
    expect([status.checkout.status, status.checkout.order.status]).toEqual([
      "payment_confirmed",
      "authorised",
    ]);
    expect(bag()).toEqual([]);
    expect(await run("view_cart")).toMatchObject({ lines: [], items: 0 });
    // Read again, replayed, loaded again: nothing more leaves, and no second order.
    addToCart(SOCKS, 1);
    await run("get_checkout_status", { checkout_id: id });
    await bagSync.settle();
    expect(bag()).toEqual([[SOCKS, 1]]);
    expect(list("orders")).toHaveLength(1);
    // The order stays readable by its checkout; the next start is a new checkout.
    const fresh = await run("begin_checkout", { mode: "guest" });
    expect(fresh.checkout.checkout_id).not.toBe(id);
    expect(fresh.checkout.status).toBe("unpaid");
    expect((await run("get_checkout_status", { checkout_id: id })).checkout.status).toBe(
      "payment_confirmed",
    );
  });

  test("the shopper never comes back to the chat: the next page load takes the paid lines out", async () => {
    addToCart(SOCKS, 1);
    const { id, total } = await toLink("guest");
    await payElsewhere(id, total);
    // What the layout does on every page, with no tool called.
    await bagSync.settle();
    expect(bag()).toEqual([]);
  });

  test("pieces and units added while the payment waited stay; a piece put back stays too", async () => {
    addToCart(SOCKS, 1);
    addToCart(TRENCH, 1);
    const { id, total } = await toLink("guest");
    setCartQuantity(SOCKS, 3);
    setCartQuantity(TRENCH, 0);
    addToCart(TRENCH, 1);
    await payElsewhere(id, total);
    await run("get_checkout_status", { checkout_id: id });
    // One pair was the order's; two were added since. The trench put back is a new one.
    expect(bag()).toEqual([
      [SOCKS, 2],
      [TRENCH, 1],
    ]);
  });

  test("a payment that failed, was abandoned or only waits takes nothing", async () => {
    addToCart(SOCKS, 1);
    const { id } = await toLink("guest");
    await handle(
      new Request(`${ORIGIN}/api/checkouts/${id}/paid?sessionId=CS_${id}-s1&sessionResult=r`, {
        headers: { "x-forwarded-for": randomIp() },
      }),
    );
    const status = await run("get_checkout_status", { checkout_id: id });
    expect(status.checkout.status).not.toBe("payment_confirmed");
    await bagSync.settle();
    expect(bag()).toEqual([[SOCKS, 1]]);
    expect(list("orders")).toHaveLength(0);
  });

  test("an account's paid lines leave the cart and the account's copy, with nothing for the agent to delete", async () => {
    cookie = (await signUpCustomer()).cookie;
    signedIn = true;
    addToCart(SOCKS, 2);
    addToCart(TRENCH, 1);
    const { id, total } = await toLink();
    expect((await accountBag()).lines).toHaveLength(2);
    await payElsewhere(id, total);
    // The account's copy is settled with no browser; the page follows at the status.
    expect(await accountBag()).toMatchObject({ lines: [], settled: [id] });
    expect(bag()).toHaveLength(2);
    await run("get_checkout_status", { checkout_id: id });
    expect(bag()).toEqual([]);
    expect(await run("view_cart")).toMatchObject({ lines: [], items: 0, signed_in: true });
    expect(await accountBag()).toMatchObject({ lines: [], settled: [id] });
  });

  test("an account's piece added during the payment is kept in the cart and in the account", async () => {
    cookie = (await signUpCustomer()).cookie;
    signedIn = true;
    addToCart(SOCKS, 1);
    const { id, total } = await toLink();
    addToCart(TRENCH, 1);
    await payElsewhere(id, total);
    await run("get_checkout_status", { checkout_id: id });
    expect(bag()).toEqual([[TRENCH, 1]]);
    expect((await accountBag()).lines).toEqual([{ variantId: TRENCH, quantity: 1 }]);
  });
  // The owner's second symptom: an account checkout asked signed out answered with the guest's
  // paid checkout. Also a browser that paid before it kept ledgers: only the id is remembered.
  test("after a guest's paid checkout: the choices again, and its contact in no answer", async () => {
    addToCart(SOCKS, 1);
    const { id, total } = await toLink("guest");
    await payElsewhere(id, total);
    storage.delete("velune-bag-held");
    bagCheckoutMemory.remember(id);
    addToCart(TRENCH, 1);
    for (const input of [{}, { mode: "account" }]) {
      const asked = await run("begin_checkout", input);
      expect(asked.error.code).toBe(
        "mode" in input ? "sign_in_required" : "checkout_mode_required",
      );
      expect(asked.checkout).toBeUndefined();
      expect(JSON.stringify(asked)).not.toMatch(/\*|lovelace|example\.com/i);
    }
    expect(list("checkouts")).toHaveLength(1);
    expect(list("orders")).toHaveLength(1);
    // The paid checkout is not taken for the new bag: a guest starts a new one, and the pair
    // that order bought is not sold a second time.
    const fresh = await run("begin_checkout", { mode: "guest" });
    expect(fresh.checkout.checkout_id).not.toBe(id);
    expect(fresh.checkout.items.map((i: { variant_id: string }) => i.variant_id)).toEqual([TRENCH]);
    expect(bag()).toEqual([[TRENCH, 1]]);
  });
});

describe("a start never brings an earlier checkout back", () => {
  const SOCKS = "velune-rib-socks-oat-one-size";

  test("after an account's checkout, signed out: the three choices, and a guest goes on", async () => {
    addToCart(SOCKS, 1);
    cookie = (await signUpCustomer()).cookie;
    signedIn = true;
    const owned = await run("begin_checkout");
    expect(owned.checkout.mode).toBe("account");
    expect(bagCheckoutMemory.remembered()).toBe(owned.checkout.checkout_id);
    // Signed out since: the page still remembers that checkout.
    cookie = undefined;
    signedIn = false;
    const asked = await run("begin_checkout");
    expect(asked.error.code).toBe("checkout_mode_required");
    expect(asked.error.choices).toEqual(["sign_in", "sign_up", "guest"]);
    expect(asked.error.actions.map((a: { tool: string }) => a.tool)).toEqual([
      "start_sign_in",
      "start_sign_up",
      "begin_checkout",
    ]);
    expect(asked.checkout).toBeUndefined();
    const account = await run("begin_checkout", { mode: "account" });
    expect(account.error.code).toBe("sign_in_required");
    expect(account.checkout).toBeUndefined();
    const guest = await run("begin_checkout", { mode: "guest" });
    expect([guest.checkout.mode, guest.checkout.signed_in]).toEqual(["guest", false]);
    expect(guest.checkout.checkout_id).not.toBe(owned.checkout.checkout_id);
    expect(JSON.stringify(guest)).not.toContain("example.com");
  });

  test("the checkout the agent names is resumed; one it cannot reach is refused, never replaced", async () => {
    addToCart(SOCKS, 1);
    const begun = await run("begin_checkout", { mode: "guest" });
    const named = await run("begin_checkout", { checkout_id: begun.checkout.checkout_id });
    expect(named.checkout.checkout_id).toBe(begun.checkout.checkout_id);
    cookie = (await signUpCustomer()).cookie;
    signedIn = true;
    const owned = await run("begin_checkout", { mode: "account" });
    cookie = undefined;
    signedIn = false;
    const foreign = await run("begin_checkout", { checkout_id: owned.checkout.checkout_id });
    expect(foreign.error.code).toBe("sign_in_required");
    expect(foreign.checkout).toBeUndefined();
  });
});

describe("two bags at sign-in, for an agent", () => {
  const SOCKS = "velune-rib-socks-oat-one-size";
  const TRENCH = "velune-trench-olive-m";

  // An account that kept a trench, and a guest's bag with two pairs of socks, now signed in.
  async function twoBags() {
    const ada = await signUpCustomer("ada@example.com");
    await handle(
      new Request(`${ORIGIN}/api/account/bag`, {
        method: "PUT",
        headers: { "content-type": "application/json", cookie: ada.cookie },
        body: JSON.stringify({ lines: [{ variantId: TRENCH, quantity: 1 }] }),
      }),
    );
    addToCart(SOCKS, 2);
    cookie = ada.cookie;
    signedIn = true;
    return async () =>
      (
        (await (
          await handle(
            new Request(`${ORIGIN}/api/account/bag`, { headers: { cookie: ada.cookie } }),
          )
        ).json()) as { lines: unknown[] }
      ).lines;
  }

  test("view_cart shows both bags and the two answers, and nothing personal", async () => {
    await twoBags();
    const cart = await run("view_cart");
    expect(cart.items).toBe(2);
    const asked = cart.cart_resolution;
    expect(asked.required).toBe(true);
    expect(asked.decision_id).toMatch(/^dec_[0-9a-f]{16}$/);
    expect(asked.revision).toMatch(/^rev_[0-9a-f]{16}$/);
    expect(asked.current_bag).toEqual({
      items: 2,
      lines: [{ variant_id: SOCKS, title: expect.any(String), quantity: 2, price_eur: 12 }],
    });
    expect(asked.account_bag.items).toBe(1);
    expect(asked.account_bag.lines[0].variant_id).toBe(TRENCH);
    expect(asked.choices).toEqual([
      { choice: "merge", label: "Keep both", items_after: 3 },
      { choice: "keep_current", label: "Keep only this bag", items_after: 2 },
    ]);
    // The two ids are random hex, checked above: "ada" turns up in one about once in 150 runs.
    const said = JSON.stringify(cart)
      .replaceAll(asked.decision_id, "")
      .replaceAll(asked.revision, "");
    expect(said).not.toMatch(/ada|example\.com|cus_/i);
    expect(size(cart)).toBeLessThanOrEqual(1500);
    // Reading the question answers nothing.
    expect(readCart()).toEqual([{ variantId: SOCKS, quantity: 2 }]);
  });

  test("no checkout begins and no payment is prepared while the question waits", async () => {
    await twoBags();
    const begun = await run("begin_checkout");
    expect(begun.error.code).toBe("cart_resolution_required");
    expect(list("checkouts")).toHaveLength(0);
    const prepared = await run("prepare_payment", {
      checkout_id: "chk_any",
      revision: "rev_any",
      confirmed_total: 1,
    });
    expect(prepared.error.code).toBe("cart_resolution_required");
    expect(fake.sessions).toHaveLength(0);
  });

  test("merge keeps both, once: the account, the page and the next answer agree", async () => {
    const saved = await twoBags();
    const { decision_id, revision } = (await run("view_cart")).cart_resolution;
    const done = await run("resolve_cart", { decision_id, revision, choice: "merge" });
    expect([done.resolved, done.applied, done.items]).toEqual([true, true, 3]);
    const both = [
      { variantId: SOCKS, quantity: 2 },
      { variantId: TRENCH, quantity: 1 },
    ];
    expect(readCart()).toEqual(both);
    expect(await saved()).toEqual(both);
    expect(answered).toBe(1);
    // Sent again (a retry, or after the modal answered): the result as it is, nothing added twice.
    const again = await run("resolve_cart", { decision_id, revision, choice: "merge" });
    expect([again.resolved, again.applied, again.items]).toEqual([true, false, 3]);
    const other = await run("resolve_cart", { decision_id, revision, choice: "keep_current" });
    expect([other.resolved, other.applied, other.items]).toEqual([true, false, 3]);
    expect(await saved()).toEqual(both);
    expect(answered).toBe(1);
    expect((await run("view_cart")).cart_resolution).toBeUndefined();
    expect((await run("begin_checkout")).checkout.items).toHaveLength(2);
  });

  test("keep_current keeps only the bag made just now", async () => {
    const saved = await twoBags();
    const { decision_id, revision } = (await run("view_cart")).cart_resolution;
    const done = await run("resolve_cart", { decision_id, revision, choice: "keep_current" });
    expect([done.resolved, done.applied, done.items]).toEqual([true, true, 2]);
    expect(readCart()).toEqual([{ variantId: SOCKS, quantity: 2 }]);
    expect(await saved()).toEqual([{ variantId: SOCKS, quantity: 2 }]);
  });

  test("a bag that moved since the question was read is asked again; a guessed id answers nothing", async () => {
    const saved = await twoBags();
    const { decision_id, revision } = (await run("view_cart")).cart_resolution;
    const guessed = await run("resolve_cart", {
      decision_id: "dec_0000000000000000",
      revision,
      choice: "keep_current",
    });
    expect([guessed.resolved, guessed.reason]).toEqual([false, "stale_revision"]);
    addToCart(SOCKS, 1);
    const stale = await run("resolve_cart", { decision_id, revision, choice: "keep_current" });
    expect([stale.resolved, stale.reason]).toEqual([false, "stale_revision"]);
    expect(stale.cart_resolution.current_bag.items).toBe(3);
    expect(stale.cart_resolution.revision).not.toBe(revision);
    expect(await saved()).toEqual([{ variantId: TRENCH, quantity: 1 }]);
    expect(answered).toBe(0);
    const bad = await run("resolve_cart", { decision_id, revision, choice: "drop_everything" });
    expect([bad.resolved, bad.reason]).toEqual([false, "invalid_request"]);
  });

  test("with no question there is nothing to resolve: a guest, or an account with one bag", async () => {
    addToCart(SOCKS, 1);
    const guest = await run("resolve_cart", {
      decision_id: "dec_0000000000000000",
      revision: "rev_0000000000000000",
      choice: "merge",
    });
    expect([guest.resolved, guest.reason, guest.items]).toEqual([false, "nothing_to_resolve", 1]);
    expect((await run("view_cart")).cart_resolution).toBeUndefined();
  });

  test("a sign-up or sign-in left unfinished merges nothing and leaves the guest path open", async () => {
    addToCart(SOCKS, 2);
    await run("start_sign_up");
    expect((await run("view_cart")).cart_resolution).toBeUndefined();
    expect(readCart()).toEqual([{ variantId: SOCKS, quantity: 2 }]);
    expect((await run("begin_checkout", { mode: "guest" })).checkout.mode).toBe("guest");
  });
});

describe("an account's saved places on the page", () => {
  test("the page reads the list of places, and one chosen by id completes the delivery", async () => {
    cookie = (await signUpCustomer()).cookie;
    signedIn = true;
    addToCart("velune-rib-socks-oat-one-size", 1);
    const begun = await run("begin_checkout");
    const id = begun.checkout.checkout_id as string;
    expect(begun.checkout.welcome_offer).toEqual({ status: "available", percent: 5 });
    const chosen = await run("select_delivery_option", {
      checkout_id: id,
      revision: begun.checkout.revision,
      option_id: "standard",
    });
    const listed = await run("list_saved_addresses", { checkout_id: id });
    expect(listed.addresses).toHaveLength(4);
    expect(size(listed)).toBeLessThanOrEqual(1500);
    const placed = await run("set_checkout_destination", {
      checkout_id: id,
      revision: chosen.checkout.revision,
      address_id: listed.addresses.find((a: { default: boolean }) => a.default).id,
    });
    expect([placed.checkout.step, placed.checkout.destination.address_id]).toEqual([
      "review",
      "home",
    ]);
    const offered = await run("apply_welcome_offer", {
      checkout_id: id,
      revision: placed.checkout.revision,
    });
    expect(offered.checkout.totals.discount).toBe(60);
    expect(offered.checkout.welcome_offer.status).toBe("applied");
  });
});

describe("origin trial", () => {
  test("the token is sent only when it looks like one", () => {
    expect(originTrialToken({})).toBeUndefined();
    expect(originTrialToken({ WEBMCP_ORIGIN_TRIAL_TOKEN: "  " })).toBeUndefined();
    expect(originTrialToken({ WEBMCP_ORIGIN_TRIAL_TOKEN: "QWJj+/9=" })).toBe("QWJj+/9=");
    expect(originTrialToken({ WEBMCP_ORIGIN_TRIAL_TOKEN: '"QWJj"' })).toBe("QWJj");
    expect(
      originTrialToken({ WEBMCP_ORIGIN_TRIAL_TOKEN: "QWJj\r\nSet-Cookie: x" }),
    ).toBeUndefined();
    expect(originTrialToken({ WEBMCP_ORIGIN_TRIAL_TOKEN: "A".repeat(4097) })).toBeUndefined();
  });
});
