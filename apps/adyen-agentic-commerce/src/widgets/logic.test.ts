// The widgets' decisions without a DOM: which variant a choice names and what a button calls; a
// button never writes to the assistant (invariant 29).
// Spec: knowledge/components/adyen-agentic-commerce.md
import { describe, expect, test } from "bun:test";
import {
  addCall,
  attemptFor,
  type BagView,
  bagView,
  catalogView,
  choose,
  compositionOf,
  contextDataFor,
  contextFor,
  GENERAL_PROBLEM,
  inlineImage,
  offered,
  bagTab,
  paidHeader,
  payCall,
  shownTotal,
  totalToSee,
  productPage,
  quantityCall,
  refreshCheckoutCall,
  searchCall,
  shopperNote,
  siteBagCall,
  siteBagCount,
  type UcpProduct,
  variantFor,
  chatLink,
  offersExpress,
  countOf,
  inBag,
  payStep,
  type Velune,
  veluneContext,
  expressOpen,
  bagLabel,
  owedStep,
  withMore,
} from "./logic";

const KEY = "11111111-1111-4111-8111-111111111111";
const money = (amount: number) => ({ amount, currency: "EUR" });
const variant = (colour: string, size: string, available = true) => ({
  id: `trench-${colour.toLowerCase()}-${size.toLowerCase()}`,
  price: money(18900),
  availability: { available },
  options: [
    { name: "colour", id: colour.toLowerCase(), label: colour },
    { name: "size", label: size },
  ],
});
const TRENCH: UcpProduct = {
  id: "trench",
  title: "Trench coat",
  options: [
    {
      name: "colour",
      values: [
        { id: "sand", label: "Sand" },
        { id: "navy", label: "Navy" },
      ],
    },
    { name: "size", values: [{ label: "S" }, { label: "M" }] },
  ],
  variants: [
    variant("Sand", "S"),
    variant("Sand", "M"),
    variant("Navy", "S"),
    variant("Navy", "M", false),
  ],
};

const envelope = (capability: string) => ({ ucp: { capabilities: { [capability]: [{}] } } });
const line = (id: string, quantity: number, amount: number) => ({
  id: `li_${id}`,
  item: { id, title: id, price: amount, image_url: `https://store.example/api/art/${id}.svg` },
  quantity,
  totals: [{ type: "total", amount: amount * quantity }],
});
const cart = (lines = [line("socks", 1, 1200)]) =>
  bagView({
    ...envelope("dev.ucp.shopping.cart"),
    id: "crt_1",
    status: "active",
    currency: "EUR",
    line_items: lines,
    totals: [{ type: "total", amount: 1695 }],
  }) as BagView;
const checkout = (status = "ready_for_complete", extra: Record<string, unknown> = {}) =>
  bagView({
    ...envelope("dev.ucp.shopping.checkout"),
    id: "chk_1",
    status,
    currency: "EUR",
    line_items: [line("socks", 1, 1200)],
    totals: [
      { type: "subtotal", amount: 1200 },
      { type: "fulfillment", amount: 495 },
      { type: "total", amount: 1695 },
    ],
    payment: {
      instruments: [
        {
          id: "alias_visa",
          handler_id: "saved_card",
          display: { brand: "visa", last_digits: "1111", expiry_month: 3, expiry_year: 2030 },
        },
      ],
    },
    continue_url: "https://store.example/checkout/chk_1",
    ...extra,
  }) as BagView;

describe("views of UCP answers", () => {
  test("a search answer is the carousel; a cart and a checkout are the bag", () => {
    const view = catalogView({
      ...envelope("dev.ucp.shopping.catalog.search"),
      products: [TRENCH, { nope: true }],
      pagination: { has_next_page: true, cursor: "abc", total_count: 12 },
    });
    expect(view).toMatchObject({ hasNext: true, cursor: "abc", total: 12 });
    expect(view?.products.map((p) => p.id)).toEqual(["trench"]);
    expect(cart()).toMatchObject({ kind: "cart", id: "crt_1", total: 1695 });
    expect(checkout()).toMatchObject({
      kind: "checkout",
      subtotal: 1200,
      shipping: 495,
      instruments: [{ id: "alias_visa", label: "Visa •••• 1111 · 03/30" }],
    });
    expect(bagView({ id: "x", products: [] })).toBeUndefined();
  });

  test("the welcome offer: the tote is a line apart, never stepped or sent back, and the saving shows", () => {
    const bag = checkout("incomplete", {
      line_items: [line("socks", 1, 1200), line("velune-welcome-tote-winter", 1, 0)],
      totals: [
        { type: "subtotal", amount: 1200 },
        { type: "discount", amount: -60 },
        { type: "fulfillment", amount: 495 },
        { type: "total", amount: 1635 },
      ],
    })!;
    expect(bag.lines.map((l) => l.variantId)).toEqual(["socks"]);
    expect(bag.gift).toMatchObject({ variantId: "velune-welcome-tote-winter", amount: 0 });
    expect([bag.discount, bag.total]).toEqual([60, 1635]);
    expect(quantityCall(bag, "socks", 2, KEY)?.arguments).toMatchObject({
      checkout: { line_items: [{ item: { id: "socks" }, quantity: 2 }] },
    });
    expect(JSON.stringify(addCall(bag, "scarf", KEY))).not.toContain("velune-welcome-tote");
    // Without the offer, no gift and no saving.
    expect([checkout()?.gift, checkout()?.discount]).toEqual([undefined, undefined]);
  });

  test("only saved_card instruments become choices; nothing else of a card is read", () => {
    const bag = checkout("ready_for_complete", {
      payment: {
        instruments: [
          { id: "other", handler_id: "another_handler" },
          {
            id: "alias_mc",
            handler_id: "saved_card",
            display: { brand: "mc", last_digits: "4444" },
          },
        ],
      },
    });
    expect(bag.instruments).toEqual([{ id: "alias_mc", label: "Mc •••• 4444" }]);
  });

  test("the shopper reads plain words, not the agent's message, and the budget once", () => {
    const error = (code: string, content: string) => ({ type: "error", code, content });
    const bag = checkout("requires_escalation", {
      messages: [
        error("spend_limit_exceeded", "Total 18900 exceeds ... 15000 EUR minor units"),
        error("out_of_stock", "trench-sand-s is sold out"),
        error("out_of_stock", "trench-sand-m is sold out"),
        error("new_code", "A message the widget has no words for"),
        { type: "info", code: "note", content: "Not an error" },
      ],
    });
    expect(bag.codes).toContain("spend_limit_exceeded");
    // A code the widget has no words for gets a general sentence, never the store's own text.
    expect(bag.problems).toEqual([
      "Something in your bag has just sold out. Remove it to go on.",
      GENERAL_PROBLEM,
    ]);
    expect(bag.problems.join(" ")).not.toContain("trench-sand");
  });

  test("no store message reaches the shopper in the store's own words", () => {
    const bag = checkout("incomplete", {
      messages: [
        { type: "error", code: "missing_buyer_email", content: "buyer.email is required" },
        { type: "error", content: "A message with no code" },
      ],
    });
    // The pay area says "Add your email to continue to payment." itself: no red line repeats it.
    expect(bag.problems).toEqual([GENERAL_PROBLEM]);
    expect(shopperNote("missing_buyer_email")).toBeNull();
    expect(shopperNote("spend_limit_exceeded")).toBeNull();
    expect(shopperNote(undefined)).toBe(GENERAL_PROBLEM);
  });

  test("a payment already running reads in words, though UCP sends it as info", () => {
    const bag = checkout("complete_in_progress", {
      messages: [{ type: "info", code: "payment_in_progress", content: "raw store text" }],
    });
    expect(bag.problems).toEqual(["A payment for this bag is already in progress."]);
  });
});

describe("inline images", () => {
  test("only a base64 picture is drawn inline", () => {
    expect(inlineImage("data:image/svg+xml;base64,PHN2Zy8+")).toBe(true);
    expect(inlineImage("data:image/png;base64,iVBORw0KGgo=")).toBe(true);
    expect(inlineImage("data:text/html;base64,PHNjcmlwdD4=")).toBe(false);
    expect(inlineImage("data:image/svg+xml,<svg onload=alert(1)>")).toBe(false);
    expect(inlineImage('data:image/svg+xml;base64,PHN2Zy8+"><script>')).toBe(false);
    expect(inlineImage("https://elsewhere.example/a.svg")).toBe(false);
    expect(inlineImage(undefined)).toBe(false);
  });
});

describe("choosing a variant", () => {
  test("an unset option takes the first variant's value; a full choice names one variant", () => {
    expect(variantFor(TRENCH, {})?.id).toBe("trench-sand-s");
    expect(variantFor(TRENCH, { size: "M" })?.id).toBe("trench-sand-m");
    expect(variantFor(TRENCH, { colour: "navy", size: "S" })?.id).toBe("trench-navy-s");
  });

  test("a pill that leads only to a sold-out or missing variant is not offered", () => {
    expect(offered(TRENCH, { size: "M" }, "colour", "navy")).toBe(false);
    expect(offered(TRENCH, { size: "S" }, "colour", "navy")).toBe(true);
    expect(offered(TRENCH, { colour: "navy" }, "size", "M")).toBe(false);
  });
});

describe("button calls", () => {
  test("search sends the query and the cursor only", () => {
    expect(searchCall("  linen  ", "c2")).toEqual({
      name: "search_catalog",
      arguments: { catalog: { query: "linen", pagination: { cursor: "c2" } } },
    });
  });

  test("the first add starts a cart; the next ones extend it, at most 10 of a line", () => {
    expect(addCall(undefined, "socks", KEY)).toEqual({
      name: "create_cart",
      arguments: {
        meta: { "idempotency-key": KEY },
        cart: { line_items: [{ item: { id: "socks" }, quantity: 1 }] },
      },
    });
    const next = addCall(cart([line("socks", 10, 1200)]), "socks", KEY);
    expect(next.name).toBe("update_cart");
    expect(next.arguments.cart).toEqual({ line_items: [{ item: { id: "socks" }, quantity: 10 }] });
    expect(addCall(cart(), "beanie", KEY).arguments.cart).toEqual({
      line_items: [
        { item: { id: "socks" }, quantity: 1 },
        { item: { id: "beanie" }, quantity: 1 },
      ],
    });
  });

  test("an add extends the open checkout the bag shows; a closed one starts a new cart", () => {
    expect(addCall(checkout("requires_escalation"), "beanie", KEY)).toEqual({
      name: "update_checkout",
      arguments: {
        meta: { "idempotency-key": KEY },
        id: "chk_1",
        checkout: {
          line_items: [
            { item: { id: "socks" }, quantity: 1 },
            { item: { id: "beanie" }, quantity: 1 },
          ],
        },
      },
    });
    expect(addCall(checkout("completed"), "beanie", KEY).name).toBe("create_cart");
    expect(addCall(checkout("canceled"), "beanie", KEY).name).toBe("create_cart");
  });

  test("quantities change on a cart or an open checkout; the last line is never removed", () => {
    expect(quantityCall(cart(), "socks", 0, KEY)).toBeUndefined();
    expect(quantityCall(checkout(), "socks", 3, KEY)).toEqual({
      name: "update_checkout",
      arguments: {
        meta: { "idempotency-key": KEY },
        id: "chk_1",
        checkout: { line_items: [{ item: { id: "socks" }, quantity: 3 }] },
      },
    });
    expect(quantityCall(checkout("completed"), "socks", 3, KEY)).toBeUndefined();
  });

  test("a retry of the same checkout and card keeps its key; another card or checkout does not", () => {
    const first = attemptFor(undefined, "chk_1", "alias_visa", KEY);
    expect(first).toEqual({ key: KEY, checkoutId: "chk_1", instrumentId: "alias_visa" });
    expect(attemptFor(first, "chk_1", "alias_visa")).toBe(first);
    expect(attemptFor(first, "chk_1", "alias_mc").key).not.toBe(KEY);
    expect(attemptFor(first, "chk_2", "alias_visa").key).not.toBe(KEY);
  });

  test("pay names only a card the checkout listed, only when it is ready", () => {
    expect(payCall(checkout(), "alias_visa", KEY)).toEqual({
      name: "complete_checkout",
      arguments: {
        meta: { "idempotency-key": KEY },
        id: "chk_1",
        checkout: {
          payment: {
            instruments: [
              { id: "alias_visa", handler_id: "saved_card", type: "card", selected: true },
            ],
          },
        },
      },
    });
    expect(payCall(checkout(), "someone_elses_card", KEY)).toBeUndefined();
    expect(payCall(checkout("requires_escalation"), "alias_visa", KEY)).toBeUndefined();
    expect(payCall(cart(), "alias_visa", KEY)).toBeUndefined();
  });

  test("the total a Pay button sends is the one the bag draws", () => {
    const bag = checkout();
    expect(shownTotal(bag)).toEqual({ id: bag.id, total: bag.total, currency: bag.currency });
  });

  test("the total to have in view is an open checkout's, never a cart's or a paid order's", () => {
    const bag = checkout();
    expect(totalToSee(bag)).toEqual({ id: bag.id, total: bag.total, currency: bag.currency });
    expect(totalToSee(checkout("requires_escalation"))).toBeDefined();
    expect(totalToSee(undefined)).toBeUndefined();
    expect(totalToSee(cart())).toBeUndefined();
    expect(totalToSee(checkout("completed"))).toBeUndefined();
    expect(totalToSee({ ...bag, order: { label: "Order" } })).toBeUndefined();
  });
});

describe("buttons", () => {
  test("a button always makes its tool call and never writes to the assistant", () => {
    expect(choose("Searching", () => searchCall("x"))).toEqual({
      kind: "call",
      label: "Searching",
      call: searchCall("x"),
    });
    expect(choose("Paying", () => undefined)).toEqual({ kind: "none" });
  });

  test("a change names its cart or checkout to the model, without the shopper's data", () => {
    expect(refreshCheckoutCall("chk_1")).toEqual({
      name: "get_checkout",
      arguments: { id: "chk_1" },
    });
    expect(contextFor(cart())).toContain("cart crt_1");
    expect(contextDataFor(checkout())).toEqual({
      kind: "checkout",
      id: "chk_1",
      status: "ready_for_complete",
      currency: "EUR",
      total: 1695,
      items: [{ id: "socks", title: "socks", quantity: 1 }],
    });
  });
});

describe("Show details", () => {
  test("opens the product's page on the store, on the picked variant", () => {
    expect(productPage("https://store.example", "trench", "trench-sand-s")).toBe(
      "https://store.example/products/trench?variant=trench-sand-s",
    );
    expect(productPage("https://store.example", "a/../console")).toBe(
      "https://store.example/products/a%2F..%2Fconsole",
    );
  });

  test("without a store origin it names no page", () => {
    expect(productPage("", "trench")).toBeUndefined();
  });
});

// A tap on Add to bag keeps the collection in view: the card steps what the bag holds.
describe("in the bag", () => {
  const line = (variantId: string, quantity: number) => ({
    variantId,
    title: variantId,
    quantity,
    amount: 1000 * quantity,
  });
  const cart = (over: Partial<BagView> = {}): BagView => ({
    kind: "cart",
    id: "cart_1",
    status: "active",
    currency: "EUR",
    lines: [line("trench-sand-s", 2), line("scarf-oat", 1)],
    total: 3000,
    instruments: [],
    problems: [],
    codes: [],
    ...over,
  });

  test("a card steps the variant an open bag holds, and the tab counts every piece", () => {
    expect(inBag(cart(), "trench-sand-s")).toBe(2);
    expect(inBag(cart(), "trench-sand-m")).toBe(0);
    expect(inBag(undefined, "trench-sand-s")).toBe(0);
    expect(countOf(cart())).toBe(3);
    expect(countOf(undefined)).toBe(0);
    const checkout = cart({ kind: "checkout", id: "chk_1", status: "ready_for_complete" });
    expect(inBag(checkout, "scarf-oat")).toBe(1);
  });

  test("a paid, cancelled or closed bag holds nothing to step", () => {
    const paid = cart({ order: { label: "Order ord_1" } });
    expect(inBag(paid, "trench-sand-s")).toBe(0);
    expect(countOf(paid)).toBe(0);
    const canceled = cart({ status: "canceled" });
    expect(inBag(canceled, "trench-sand-s")).toBe(0);
    expect(countOf(canceled)).toBe(0);
    const done = cart({ kind: "checkout", id: "chk_1", status: "completed" });
    expect(inBag(done, "trench-sand-s")).toBe(0);
    expect(countOf(done)).toBe(0);
    const dropped = cart({ kind: "checkout", id: "chk_1", status: "canceled" });
    expect(countOf(dropped)).toBe(0);
  });

  test("only a bag the store answered with an order leads with Payment confirmed", () => {
    expect(paidHeader(cart())).toBeUndefined();
    const done = cart({ kind: "checkout", id: "chk_1", status: "completed" });
    expect(paidHeader(done)).toBeUndefined();
    const paid = paidHeader(cart({ order: { label: "Order ord_1" } }));
    expect(paid?.title).toBe("Payment confirmed");
    expect(paid?.detail).toMatch(/^€.+ paid · Order ord_1$/);
    expect(paid?.detail).not.toContain("TEST");
  });

  test("the Bag tab is named Order for a paid bag, unless new pieces wait in the site's bag", () => {
    const paid = cart({ order: { label: "Order ord_1" } });
    expect(bagTab(paid, 0)).toBe("Order");
    expect(bagTab(paid, 1)).toBe("Bag");
    expect(bagTab(cart(), 0)).toBe("Bag");
    expect(bagTab(undefined, 0)).toBe("Bag");
  });
});

describe("the checkout card in the store's own panel (ADR-021)", () => {
  const bag = (over: Partial<BagView> = {}): BagView => ({
    kind: "checkout",
    id: "chk_1",
    status: "ready_for_complete",
    currency: "EUR",
    lines: [],
    total: 12000,
    instruments: [],
    problems: [],
    codes: [],
    ...over,
  });
  const card = { id: "saved_card:1", label: "Visa •••• 1111" } as BagView["instruments"][number];
  const signedIn: Velune = { signedIn: true, connected: true, cardCount: 1, grantRemaining: 15000 };

  test("one action leads, in the owner's order A to F", () => {
    const guest: Velune = { signedIn: false, connected: false, cardCount: 0 };
    // A: a guest with no email pays, and the panel asks for the email.
    expect(payStep(bag({ status: "incomplete", codes: ["missing_buyer_email"] }), guest)).toBe(
      "email",
    );
    // B: connected, a card, within the budget.
    expect(payStep(bag({ instruments: [card] }), signedIn)).toBe("pay");
    // C: over the budget, from the store's code or the panel's own count.
    expect(payStep(bag({ instruments: [card], total: 20000 }), signedIn)).toBe("raise");
    expect(payStep(bag({ status: "incomplete", codes: ["spend_limit_exceeded"] }), signedIn)).toBe(
      "raise",
    );
    // D: a card but no connection.
    expect(payStep(bag(), { ...signedIn, connected: false, grantRemaining: undefined })).toBe(
      "connect",
    );
    // E: signed in with no card pays in Drop-in, which offers to keep the card.
    expect(payStep(bag(), { ...signedIn, cardCount: 0 })).toBe("dropin");
    // F: a guest with an email pays in Drop-in, never sent back to the email form (owner,
    // 2026-11-30: that form refused the email the checkout already had).
    expect(payStep(bag(), guest)).toBe("dropin");
    // Saved cards the checkout has not listed yet are read again, never called missing.
    expect(payStep(bag(), signedIn)).toBe("refresh");
    expect(payStep(bag({ status: "incomplete" }), signedIn)).toBe("fix");
    // Something else to fix comes before the panel's own count of the budget.
    const over = { instruments: [card], total: 20000 };
    expect(payStep(bag({ ...over, status: "incomplete", codes: ["out_of_stock"] }), signedIn)).toBe(
      "fix",
    );
    expect(
      payStep(bag({ ...over, status: "requires_escalation", codes: ["shopper_pays"] }), signedIn),
    ).toBe("fix");
  });

  test("Express payment is offered where no saved card pays in the chat, nowhere else", () => {
    expect(offersExpress("email")).toBe(true);
    expect(offersExpress("dropin")).toBe(true);
    for (const step of ["pay", "raise", "connect", "refresh", "fix"] as const)
      expect(offersExpress(step)).toBe(false);
  });

  test("each action is an overlay link on the store, never a payment", () => {
    const store = "https://shop.test";
    expect(chatLink(store, "raise", "chk_1")).toBe(
      "https://shop.test/checkout/chk_1#velune-budget?mode=raise&checkoutId=chk_1",
    );
    for (const step of ["dropin", "email"] as const)
      expect(chatLink(store, step, "chk_1")).toBe(
        "https://shop.test/checkout/chk_1#velune-express?checkoutId=chk_1",
      );
    expect(
      JSON.stringify(["dropin", "email"].map((s) => chatLink(store, s as "email", "c"))),
    ).not.toMatch(/velune-pay/);
    for (const step of ["pay", "refresh", "fix"] as const)
      expect(chatLink(store, step, "chk_1")).toBeUndefined();
  });

  test("the panel's context is read strictly: counts and amounts, nothing else", () => {
    expect(veluneContext({ signedIn: true, connected: false, cardCount: 2, email: "x" })).toEqual({
      signedIn: true,
      connected: false,
      cardCount: 2,
    });
    expect(veluneContext({ signedIn: "yes", connected: false })).toBeUndefined();
    expect(veluneContext(undefined)).toBeUndefined();
    expect(veluneContext({ signedIn: true, connected: true, cardCount: -3 })).toMatchObject({
      cardCount: 0,
    });
  });

  test("the two buttons leave the card whose wallets the panel shows, and no other", () => {
    const guest = (express: unknown) =>
      veluneContext({ signedIn: false, connected: false, express });
    expect(expressOpen(guest("chk_1"), "chk_1")).toBe(true);
    expect(expressOpen(guest("chk_1"), "chk_2")).toBe(false);
    expect(expressOpen(guest(undefined), "chk_1")).toBe(false);
    expect(expressOpen(undefined, "chk_1")).toBe(false);
    // Anything but a checkout's id is dropped.
    for (const none of ["cart_1", 3, "", null]) expect(guest(none)).not.toHaveProperty("express");
  });

  test("the site's bag is the bag while the widget has no lines of its own", () => {
    const guest = (bagCount: unknown) =>
      veluneContext({ signedIn: false, connected: false, bagCount });
    expect(guest(2)).toMatchObject({ bagCount: 2 });
    // Nothing, or anything but a count of pieces, is no bag: the tab shows no badge.
    for (const none of [0, -1, "2", undefined]) expect(guest(none)).not.toHaveProperty("bagCount");
    expect(siteBagCount(undefined, guest(2))).toBe(2);
    expect(siteBagCount(cart([]), guest(2))).toBe(2);
    // A bag with lines is the one the shopper sees and pays: the site's count never replaces it.
    expect(siteBagCount(cart(), guest(2))).toBe(0);
    expect(siteBagCount(undefined, guest(0))).toBe(0);
    // Another host says nothing about a site: nothing changes there.
    expect(siteBagCount(undefined, undefined)).toBe(0);
    // A paid bag's lines are a record: pieces added on the site afterwards count again, and the
    // tab leaves "Order" for "Bag".
    const paid: BagView = { ...cart(), order: { label: "Order ord_1" } };
    expect(siteBagCount(paid, guest(2))).toBe(2);
    expect(bagTab(paid, siteBagCount(paid, guest(2)))).toBe("Bag");
    expect(bagTab(paid, siteBagCount(paid, guest(0)))).toBe("Order");
    // The cart starts with no line: the store's panel joins the site's, the frame never holds them.
    expect(siteBagCall("k")).toEqual({
      name: "create_cart",
      arguments: { meta: { "idempotency-key": "k" }, cart: { line_items: [] } },
    });
  });
});

describe("the card's composition line", () => {
  const product = (plain?: string): UcpProduct => ({
    id: "velune-trench",
    title: "Linen-blend trench coat",
    ...(plain === undefined ? {} : { description: { plain } }),
  });

  test("reads the composition the store's description names, decimals included", () => {
    expect(
      compositionOf(product("A trench. Composition: 55% linen, 45% cotton. Care: Dry clean only.")),
    ).toBe("55% linen, 45% cotton");
    expect(
      compositionOf(
        product("Soft. Composition: 100% extra-fine merino wool (18.5 micron). Care: Dry flat."),
      ),
    ).toBe("100% extra-fine merino wool (18.5 micron)");
  });

  test("a description that names none, or none at all, draws no line", () => {
    expect(compositionOf(product("A trench."))).toBeUndefined();
    expect(compositionOf(product())).toBeUndefined();
  });
});

describe("the collection's next page and its way to the bag (owner, 2026-12-05)", () => {
  const product = (id: string): UcpProduct => ({ ...TRENCH, id });

  test("Show more adds its page to what the rail shows", () => {
    const shown = { products: [product("a"), product("b")], cursor: "2", hasNext: true, total: 5 };
    const page = { products: [product("b"), product("c")], cursor: "4", hasNext: false, total: 5 };
    const joined = withMore(shown, page);
    // What was shown stays first, and a product listed twice shows once.
    expect(joined.products.map((p) => p.id)).toEqual(["a", "b", "c"]);
    // The page's own cursor, end and count stand: the next tap asks for what follows it.
    expect(joined.cursor).toBe("4");
    expect(joined.hasNext).toBe(false);
    expect(joined.total).toBe(5);
    expect(withMore(undefined, page)).toBe(page);
  });

  test("My bag says how many pieces it holds", () => {
    expect(bagLabel(0)).toBe("My bag");
    expect(bagLabel(1)).toBe("My bag (1 item)");
    expect(bagLabel(3)).toBe("My bag (3 items)");
  });
});

describe("the bag in view takes its next step by itself in the store's panel (owner, 2026-12-05)", () => {
  const store = "https://shop.test";
  const line = { variantId: "trench-sand-s", title: "Trench coat", quantity: 2, amount: 37800 };
  const bag = (over: Partial<BagView> = {}): BagView => ({
    kind: "cart",
    id: "cart_1",
    status: "active",
    currency: "EUR",
    lines: [line],
    total: 37800,
    instruments: [],
    problems: [],
    codes: [],
    ...over,
  });
  const guest: Velune = { signedIn: false, connected: false, cardCount: 0 };
  const checkout = { kind: "checkout", id: "chk_1", status: "ready_for_complete" } as const;

  test("a bag with pieces becomes a checkout, once for what it holds", () => {
    const owed = owedStep(store, bag(), guest);
    expect(owed).toMatchObject({ kind: "start", cartId: "cart_1" });
    // The same bag is the same step, so a refusal is not asked again; a changed bag is a new one.
    expect(owedStep(store, bag(), guest)?.once).toBe(owed?.once);
    const more = bag({ lines: [{ ...line, quantity: 3 }] });
    expect(owedStep(store, more, guest)?.once).not.toBe(owed?.once);
  });

  test("nothing is owed for no bag, an empty, cancelled or paid one, or another host", () => {
    expect(owedStep(store, undefined, guest)).toBeUndefined();
    expect(owedStep(store, bag(), undefined)).toBeUndefined();
    expect(owedStep(store, bag({ lines: [] }), guest)).toBeUndefined();
    expect(owedStep(store, bag({ status: "canceled" }), guest)).toBeUndefined();
    expect(owedStep(store, bag({ order: { label: "Order ord_1" } }), guest)).toBeUndefined();
    expect(owedStep(store, bag({ ...checkout, status: "completed" }), guest)).toBeUndefined();
  });

  test("a checkout with no card to pay by in the chat asks the panel for its wallets", () => {
    const link = "https://shop.test/checkout/chk_1#velune-express?checkoutId=chk_1";
    expect(owedStep(store, bag(checkout), guest)).toEqual({
      kind: "express",
      link,
      once: "express:chk_1",
    });
    // A guest with no email yet, and an account with no saved card, see the wallets too.
    const noEmail = bag({ ...checkout, status: "incomplete", codes: ["missing_buyer_email"] });
    expect(owedStep(store, noEmail, guest)?.kind).toBe("express");
    const account: Velune = { signedIn: true, connected: true, cardCount: 0 };
    expect(owedStep(store, bag(checkout), account)?.kind).toBe("express");
    // Asked once: the panel says which checkout's wallets it shows.
    expect(owedStep(store, bag(checkout), { ...guest, express: "chk_1" })).toBeUndefined();
    expect(owedStep(store, bag(checkout), { ...guest, express: "chk_0" })?.kind).toBe("express");
  });

  test("a checkout a saved card pays, or one to fix, asks for no wallet", () => {
    const card = { id: "saved_card:1", label: "Visa •••• 1111" } as BagView["instruments"][number];
    const connected: Velune = {
      signedIn: true,
      connected: true,
      cardCount: 1,
      grantRemaining: 50000,
    };
    expect(owedStep(store, bag({ ...checkout, instruments: [card] }), connected)).toBeUndefined();
    const broken = bag({ ...checkout, status: "incomplete", codes: ["out_of_stock"] });
    expect(owedStep(store, broken, connected)).toBeUndefined();
  });
});
