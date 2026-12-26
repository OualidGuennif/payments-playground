// Spec: knowledge/components/adyen-agentic-commerce.md
// What the widgets show and send, kept apart from the DOM so it can be tested: views of the UCP
// answers and the tool calls their buttons make. A widget decides nothing the store does not
// check again (ADR-017), and never writes to the assistant.

export type Call = { name: string; arguments: Record<string, unknown>; shown?: ShownTotal };
// The checkout and the total drawn beside a Pay button, for the store's own panel alone.
export type ShownTotal = { id: string; total: number; currency: string };

type Money = { amount: number; currency?: string };
type Media = { url?: string; alt_text?: string };
type OptionValue = { id?: string; label: string };
export type UcpVariant = {
  id: string;
  title?: string;
  price?: Money;
  availability?: { available?: boolean };
  options?: { name: string; id?: string; label: string }[];
  media?: Media[];
};
export type UcpProduct = {
  id: string;
  title: string;
  description?: { plain?: string };
  price_range?: { min?: Money; max?: Money };
  media?: Media[];
  options?: { name: string; values: OptionValue[] }[];
  variants?: UcpVariant[];
};
type UcpLine = {
  id?: string;
  item?: { id?: string; title?: string; price?: number | Money; image_url?: string };
  quantity?: number | { total?: number };
  totals?: { type: string; amount: number }[];
};
type UcpMessage = { type?: string; code?: string; content?: string };

// The composition the store's description names ("Composition: 55% linen, 45% cotton. Care: …"),
// for the card's line under the title; none when the description does not say it.
export function compositionOf(p: UcpProduct): string | undefined {
  const named = /Composition: (.+?)\. Care: /.exec(p.description?.plain ?? "")?.[1]?.trim();
  return named ? named.slice(0, 120) : undefined;
}

// The store writes its messages for the agent (field paths, minor units, URLs to hand on); the
// shopper reads these instead. null: the pay area already says it, with its buttons. A code
// missing here gets GENERAL_PROBLEM: the store's own words never reach the shopper.
const SHOPPER_TEXT: Record<string, string | null> = {
  spend_limit_exceeded: null,
  checkout_expired: "This checkout expired. Check out again from your bag.",
  empty_checkout: "Your bag is empty.",
  missing_buyer_email: null,
  out_of_stock: "Something in your bag has just sold out. Remove it to go on.",
  no_saved_card: "Your account has no saved card. Save one on the store, or approve there.",
  payment_refused: "The card was refused. Try again, or choose another card.",
  payment_unavailable: "The payment could not start. Try again in a moment.",
  total_changed: "Nothing was paid. Check the total shown here, then pay.",
  payment_in_progress: "A payment for this bag is already in progress.",
  amount_mismatch:
    "No order was placed: the payment did not match your bag. The store will check it.",
  checkout_canceled: "This checkout was canceled. Check out again from your bag.",
  shopper_pays: "This bag was handed to you: pay for it on the store's checkout.",
  payments_unavailable: "Payments are switched off on the store right now.",
  invalid_quantity: "Choose a quantity from 1 to 10.",
  variant_required: "Choose a colour and a size for each piece.",
  item_not_found: "Something in your bag is no longer available.",
  invalid_line_items: "Something in your bag is no longer available.",
  invalid_delivery: "Choose a delivery option from the list.",
};
export const GENERAL_PROBLEM = "The store needs a change to this bag before payment.";

/** The shopper's sentence for a store code; null when the pay area already says it. */
export const shopperNote = (code: string | undefined): string | null =>
  code && Object.hasOwn(SHOPPER_TEXT, code) ? (SHOPPER_TEXT[code] ?? null) : GENERAL_PROBLEM;
type UcpInstrument = {
  id?: string;
  handler_id?: string;
  display?: { brand?: string; last_digits?: string; expiry_month?: number; expiry_year?: number };
};

export type CatalogView = {
  products: UcpProduct[];
  cursor?: string;
  hasNext: boolean;
  total?: number;
};

export type BagLine = {
  variantId: string;
  title: string;
  quantity: number;
  amount: number;
  image?: string;
};
export type Instrument = { id: string; label: string };
export type BagView = {
  kind: "cart" | "checkout";
  id: string;
  status: string;
  currency: string;
  lines: BagLine[];
  // The welcome offer (ADR-020): the free tote, shown without a stepper, and the saving.
  gift?: BagLine;
  subtotal?: number;
  discount?: number;
  shipping?: number;
  total: number;
  instruments: Instrument[];
  continueUrl?: string;
  manageUrl?: string;
  order?: { label: string; url?: string };
  problems: string[];
  codes: string[];
};

const record = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown) => (typeof v === "string" ? v : undefined);
const whole = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

// The Ask panel hands the store's own pictures over inline, because Chromium refuses its opaque
// frame's requests to a loopback store. In an <img> such a URL draws and runs nothing.
const INLINE_IMAGE = /^data:image\/(png|jpeg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/]+={0,2}$/;
export const inlineImage = (url: unknown): url is string =>
  typeof url === "string" && INLINE_IMAGE.test(url);

// The UCP envelope names one capability per answer; it says which view the answer belongs to.
export function capabilityOf(data: unknown): string | undefined {
  if (!record(data) || !record(data.ucp) || !record(data.ucp.capabilities)) return undefined;
  return Object.keys(data.ucp.capabilities)[0];
}

export function catalogView(data: unknown): CatalogView | undefined {
  if (!record(data)) return undefined;
  const products = Array.isArray(data.products)
    ? data.products
    : record(data.product)
      ? [data.product]
      : undefined;
  if (!products) return undefined;
  const page = record(data.pagination) ? data.pagination : {};
  return {
    products: products.filter(
      (p): p is UcpProduct => record(p) && typeof p.id === "string" && typeof p.title === "string",
    ),
    cursor: text(page.cursor),
    hasNext: page.has_next_page === true && text(page.cursor) !== undefined,
    total: whole(page.total_count),
  };
}

// The next page joins the rail (owner, 2026-12-05: "More" replaced what was shown, which read as
// broken): what was shown stays, a product listed twice shows once, and the page's cursor, end
// and count stand.
export function withMore(shown: CatalogView | undefined, page: CatalogView): CatalogView {
  if (!shown) return page;
  const seen = new Set(shown.products.map((p) => p.id));
  return {
    ...page,
    products: [...shown.products, ...page.products.filter((p) => !seen.has(p.id))],
  };
}

// The collection's way to the bag, with what it holds.
export const bagLabel = (count: number): string =>
  count > 0 ? `My bag (${count} ${count === 1 ? "item" : "items"})` : "My bag";

// The welcome offer's tote: the store's gift line, never one the bag can change or order again.
const GIFT_ID = /^velune-welcome-tote-(winter|spring|summer|autumn)$/;
export const isGift = (variantId: string) => GIFT_ID.test(variantId);

const amountOf = (price: unknown) => (record(price) ? whole(price.amount) : whole(price));
const totalOf = (totals: unknown, type: string) =>
  Array.isArray(totals)
    ? whole(totals.find((t) => record(t) && t.type === type)?.amount)
    : undefined;

function lineOf(line: UcpLine): BagLine | undefined {
  const variantId = text(line.item?.id);
  if (!variantId) return undefined;
  const quantity = record(line.quantity) ? whole(line.quantity.total) : whole(line.quantity);
  const each = amountOf(line.item?.price) ?? 0;
  return {
    variantId,
    title: text(line.item?.title) ?? variantId,
    quantity: quantity ?? 1,
    amount: totalOf(line.totals, "total") ?? each * (quantity ?? 1),
    image: text(line.item?.image_url),
  };
}

function instrumentOf(raw: UcpInstrument): Instrument | undefined {
  if (raw.handler_id !== "saved_card" || typeof raw.id !== "string") return undefined;
  const d = raw.display ?? {};
  const brand = d.brand ? d.brand.charAt(0).toUpperCase() + d.brand.slice(1) : "Card";
  const expiry =
    d.expiry_month && d.expiry_year
      ? ` · ${String(d.expiry_month).padStart(2, "0")}/${String(d.expiry_year).slice(-2)}`
      : "";
  return { id: raw.id, label: `${brand} •••• ${d.last_digits ?? "????"}${expiry}` };
}

export function bagView(data: unknown): BagView | undefined {
  const capability = capabilityOf(data);
  if (!record(data) || typeof data.id !== "string") return undefined;
  const kind =
    capability === "dev.ucp.shopping.checkout"
      ? "checkout"
      : capability === "dev.ucp.shopping.cart"
        ? "cart"
        : undefined;
  if (!kind) return undefined;
  const messages = (Array.isArray(data.messages) ? data.messages : []).filter(record);
  const payment = record(data.payment) ? data.payment : {};
  const order = record(data.order) ? data.order : undefined;
  const budget = record(data.agent_budget) ? data.agent_budget : {};
  const all = (Array.isArray(data.line_items) ? data.line_items : [])
    .filter(record)
    .map((l) => lineOf(l as UcpLine))
    .filter((l): l is BagLine => l !== undefined);
  // UCP's discount total is negative; the bag shows the saving.
  const discount = totalOf(data.totals, "discount");
  return {
    kind,
    id: data.id,
    status: text(data.status) ?? "",
    currency: text(data.currency) ?? "EUR",
    lines: all.filter((l) => !isGift(l.variantId)),
    gift: all.find((l) => isGift(l.variantId)),
    subtotal: totalOf(data.totals, "subtotal"),
    discount: discount !== undefined && discount < 0 ? -discount : undefined,
    shipping: totalOf(data.totals, "fulfillment"),
    total: totalOf(data.totals, "total") ?? 0,
    instruments: (Array.isArray(payment.instruments) ? payment.instruments : [])
      .filter(record)
      .map((i) => instrumentOf(i as UcpInstrument))
      .filter((i): i is Instrument => i !== undefined),
    continueUrl: text(data.continue_url),
    manageUrl: text(budget.manage_url),
    order: order
      ? { label: text(order.label) ?? "Order", url: text(order.permalink_url) }
      : undefined,
    problems: [
      ...new Set(
        messages
          // A payment already running is news to the shopper, though UCP reads it as info.
          .filter(
            (m: UcpMessage) =>
              (m.type === "error" || m.code === "payment_in_progress") &&
              typeof m.content === "string",
          )
          .map((m: UcpMessage) => shopperNote(m.code))
          .filter((p): p is string => typeof p === "string"),
      ),
    ],
    codes: messages.map((m: UcpMessage) => m.code).filter((c): c is string => !!c),
  };
}

export function money(amount: number, currency = "EUR") {
  try {
    return new Intl.NumberFormat("en-IE", { style: "currency", currency }).format(amount / 100);
  } catch {
    return `${(amount / 100).toFixed(2)} ${currency}`;
  }
}

// --- choosing a variant -----------------------------------------------------------------------

export type Choice = { colour?: string; size?: string };
const optionOf = (v: UcpVariant, name: string) => v.options?.find((o) => o.name === name);
const colourKey = (o: { id?: string; label: string } | undefined) => o?.id ?? o?.label;

export const coloursOf = (p: UcpProduct) =>
  p.options?.find((o) => o.name === "colour")?.values ?? [];
export const sizesOf = (p: UcpProduct) => p.options?.find((o) => o.name === "size")?.values ?? [];

// The variant answering the shopper's choice; an unset option takes the first variant's value.
export function variantFor(p: UcpProduct, choice: Choice): UcpVariant | undefined {
  const first = p.variants?.[0];
  const colour = choice.colour ?? colourKey(first && optionOf(first, "colour"));
  const size = choice.size ?? (first && optionOf(first, "size")?.label);
  return p.variants?.find(
    (v) => colourKey(optionOf(v, "colour")) === colour && optionOf(v, "size")?.label === size,
  );
}

// Whether a pill leads anywhere: some returned variant has it with the other option as chosen.
export function offered(p: UcpProduct, choice: Choice, name: "colour" | "size", value: string) {
  return (p.variants ?? []).some((v) => {
    const mine = name === "colour" ? colourKey(optionOf(v, "colour")) : optionOf(v, "size")?.label;
    const other =
      name === "colour"
        ? choice.size === undefined || optionOf(v, "size")?.label === choice.size
        : choice.colour === undefined || colourKey(optionOf(v, "colour")) === choice.colour;
    return mine === value && other && v.availability?.available !== false;
  });
}

export const describe = (p: UcpProduct, v: UcpVariant) => {
  const colour = optionOf(v, "colour")?.label;
  const size = optionOf(v, "size")?.label;
  const parts = [colour, size && size !== "One size" ? `size ${size}` : size].filter(Boolean);
  return parts.length ? `${p.title} in ${parts.join(", ")}` : p.title;
};

// --- the tool calls ------------------------------------------------------------------------------

// The product's own page on the store, on the variant the shopper picked: what "Show details"
// opens through the host, which takes the store's links only.
export function productPage(store: string, productId: string, variantId?: string) {
  try {
    const url = new URL(`/products/${encodeURIComponent(productId)}`, store);
    if (variantId) url.searchParams.set("variant", variantId);
    return url.href;
  } catch {
    return undefined;
  }
}

export const newKey = () => crypto.randomUUID();
const meta = (key: string) => ({ "idempotency-key": key });
const linesOf = (bag: BagView) =>
  bag.lines.map((l) => ({ item: { id: l.variantId }, quantity: l.quantity }));

export function searchCall(query: string, cursor?: string): Call {
  const catalog: Record<string, unknown> = { query: query.trim().slice(0, 200) };
  if (cursor) catalog.pagination = { cursor };
  return { name: "search_catalog", arguments: { catalog } };
}

// The bag the widget shows is extended where it is, a cart by update_cart and an open checkout by
// update_checkout, so the shopper pays for what they see. Without one a new cart starts. A line
// holds 1 to 10.
export function addCall(bag: BagView | undefined, variantId: string, key = newKey()): Call {
  const open = bag && (bag.kind === "cart" ? bag.status !== "canceled" : OPEN.has(bag.status));
  if (bag && open) {
    const lines = linesOf(bag);
    const same = lines.find((l) => l.item.id === variantId);
    if (same) same.quantity = Math.min(same.quantity + 1, 10);
    else lines.push({ item: { id: variantId }, quantity: 1 });
    return bag.kind === "cart"
      ? {
          name: "update_cart",
          arguments: { meta: meta(key), id: bag.id, cart: { line_items: lines } },
        }
      : {
          name: "update_checkout",
          arguments: { meta: meta(key), id: bag.id, checkout: { line_items: lines } },
        };
  }
  return {
    name: "create_cart",
    arguments: {
      meta: meta(key),
      cart: { line_items: [{ item: { id: variantId }, quantity: 1 }] },
    },
  };
}

// The last line stays: an empty cart or checkout is something only the assistant may cancel.
export function quantityCall(
  bag: BagView,
  variantId: string,
  quantity: number,
  key = newKey(),
): Call | undefined {
  if (bag.kind === "checkout" && !OPEN.has(bag.status)) return undefined;
  const lines = linesOf(bag)
    .map((l) => (l.item.id === variantId ? { ...l, quantity: Math.min(quantity, 10) } : l))
    .filter((l) => l.quantity > 0);
  if (!lines.length) return undefined;
  return bag.kind === "cart"
    ? {
        name: "update_cart",
        arguments: { meta: meta(key), id: bag.id, cart: { line_items: lines } },
      }
    : {
        name: "update_checkout",
        arguments: { meta: meta(key), id: bag.id, checkout: { line_items: lines } },
      };
}

export const checkoutCall = (cartId: string, key = newKey()): Call => ({
  name: "create_checkout",
  arguments: { meta: meta(key), checkout: { cart_id: cartId } },
});

export const refreshCheckoutCall = (checkoutId: string): Call => ({
  name: "get_checkout",
  arguments: { id: checkoutId },
});

const OPEN = new Set(["incomplete", "requires_escalation", "ready_for_complete"]);

// A bag the shopper can still change. A paid, cancelled or closed one holds nothing to step or
// count: its lines stay on the Bag view as a record only.
const changeable = (bag: BagView | undefined): bag is BagView =>
  !!bag && !bag.order && (bag.kind === "cart" ? bag.status !== "canceled" : OPEN.has(bag.status));

// How many of a variant the bag holds: the collection's card then shows a stepper in place of Add
// to bag.
export const inBag = (bag: BagView | undefined, variantId: string): number =>
  changeable(bag) ? (bag.lines.find((l) => l.variantId === variantId)?.quantity ?? 0) : 0;

// Every piece the bag holds, for the Bag tab's count.
export const countOf = (bag: BagView | undefined): number =>
  changeable(bag) ? bag.lines.reduce((n, l) => n + l.quantity, 0) : 0;

// One idempotency key per payment attempt: the same checkout and card reuse it, so a retry after
// a lost answer pays once; another card or checkout is another attempt with a fresh key (the
// store refuses a reused key with a different body).
export type PayAttempt = { key: string; checkoutId: string; instrumentId: string };
export function attemptFor(
  previous: PayAttempt | undefined,
  checkoutId: string,
  instrumentId: string,
  key = newKey(),
): PayAttempt {
  return previous?.checkoutId === checkoutId && previous.instrumentId === instrumentId
    ? previous
    : { key, checkoutId, instrumentId };
}

// Only a card the checkout itself listed, only when the store says it is ready to pay.
export function payCall(bag: BagView, instrumentId: string, key: string): Call | undefined {
  if (bag.kind !== "checkout" || bag.status !== "ready_for_complete") return undefined;
  if (!bag.instruments.some((i) => i.id === instrumentId)) return undefined;
  return {
    name: "complete_checkout",
    arguments: {
      meta: meta(key),
      id: bag.id,
      checkout: {
        payment: {
          instruments: [
            { id: instrumentId, handler_id: "saved_card", type: "card", selected: true },
          ],
        },
      },
    },
  };
}

export const shownTotal = ({ id, total, currency }: BagView): ShownTotal => ({
  id,
  total,
  currency,
});

// The total the shopper must have had in view before a "yes" can agree to it: an open checkout's,
// never a cart's or a paid order's.
export const totalToSee = (bag: BagView | undefined): ShownTotal | undefined =>
  bag?.kind === "checkout" && OPEN.has(bag.status) && !bag.order ? shownTotal(bag) : undefined;

export const isOpen = (bag: BagView) => bag.kind === "cart" || OPEN.has(bag.status);

// --- what a button does ------------------------------------------------------------------------

export type Action = { kind: "call"; label: string; call: Call } | { kind: "none" };

// A button calls the store's tool itself; the widget never writes to the assistant.
export function choose(label: string, call: () => Call | undefined): Action {
  const made = call();
  return made ? { kind: "call", label, call: made } : { kind: "none" };
}

// What a button tells the model, so the conversation knows the cart or checkout id.
export function contextFor(bag: BagView) {
  const items = bag.lines.map((l) => `${l.quantity} × ${l.title}`).join(", ");
  const total = money(bag.total, bag.currency);
  if (bag.order)
    return `The shopper paid checkout ${bag.id} by hand: ${bag.order.label}, ${total}.`;
  return `The shopper changed their ${bag.kind} ${bag.id} by hand (status ${bag.status || "open"}): ${items}; total ${total}.`;
}

export function contextDataFor(bag: BagView): Record<string, unknown> {
  return {
    kind: bag.kind,
    id: bag.id,
    status: bag.status,
    currency: bag.currency,
    total: bag.total,
    items: bag.lines.map((l) => ({ id: l.variantId, title: l.title, quantity: l.quantity })),
    ...(bag.order ? { order: bag.order.label } : {}),
  };
}

// A paid bag says so first, in the shopper's words: the order exists only once the store's
// answer carries it, so this never shows from a tap alone (owner, 2026-11-30).
export function paidHeader(bag: BagView): { title: string; detail: string } | undefined {
  if (!bag.order) return undefined;
  return {
    title: "Payment confirmed",
    detail: `${money(bag.total, bag.currency)} paid · ${bag.order.label}`,
  };
}

// The Bag tab's name: once the bag in view is a paid order and nothing new waits in the site's
// bag, the tab says so, so a paid bag is never read as a bag still to pay (owner, 2026-12-05).
export const bagTab = (bag: BagView | undefined, pieces: number): "Bag" | "Order" =>
  bag?.order && pieces === 0 ? "Order" : "Bag";

// --- the checkout card in the store's own panel (ADR-021, decision 5) ---------------------------

// Who is shopping, as the store's panel tells it: counts and amounts only.
export type Velune = {
  signedIn: boolean;
  connected: boolean;
  cardCount: number;
  grantRemaining?: number;
  grantLimit?: number;
  // The pieces in the site's own bag, when it holds any.
  bagCount?: number;
  // The checkout whose express wallets the panel shows right under this card.
  express?: string;
};
export function veluneContext(raw: unknown): Velune | undefined {
  if (!record(raw) || typeof raw.signedIn !== "boolean" || typeof raw.connected !== "boolean")
    return undefined;
  const count = whole(raw.cardCount);
  const remaining = whole(raw.grantRemaining);
  const limit = whole(raw.grantLimit);
  const pieces = whole(raw.bagCount);
  return {
    signedIn: raw.signedIn,
    connected: raw.connected,
    cardCount: count !== undefined && count >= 0 ? Math.floor(count) : 0,
    ...(remaining !== undefined ? { grantRemaining: remaining } : {}),
    ...(limit !== undefined ? { grantLimit: limit } : {}),
    ...(pieces !== undefined && pieces >= 1 ? { bagCount: Math.floor(pieces) } : {}),
    ...(typeof raw.express === "string" && raw.express.startsWith("chk_")
      ? { express: raw.express }
      : {}),
  };
}

// One bag per browser (owner, 2026-12-02: a guest filled the bag on the site, and the chat's Bag
// tab said "Your bag is empty"). While the widget has no lines of its own to show, the site's bag
// is the bag: the tab counts its pieces, and opening it starts the cart from them. The cart starts
// with no line, the store's panel joins the site's (`joinSiteBag`); the frame never holds them.
// A paid bag's lines are a record, not a bag: pieces added on the site afterwards count again.
export const siteBagCount = (bag: BagView | undefined, v: Velune | undefined): number =>
  !bag || !bag.lines.length || bag.order ? (v?.bagCount ?? 0) : 0;
export function siteBagCall(key = newKey()): Call {
  return { name: "create_cart", arguments: { meta: meta(key), cart: { line_items: [] } } };
}

// The one action the checkout card leads with, in the owner's order: connected with a card and
// the budget, pay in the chat; over the budget, raise it; not connected with a card, allow it. A
// guest, with or without an email, and an account with no saved card choose between Express
// checkout in the chat and the checkout page (owner, 2026-12-02; `offersExpress`).
export type PayStep = "email" | "pay" | "raise" | "connect" | "dropin" | "refresh" | "fix";
export function payStep(bag: BagView, v: Velune): PayStep {
  if (bag.codes.includes("missing_buyer_email")) return "email";
  const ready = bag.status === "ready_for_complete";
  // A budget leads only when it is all that stands in the way: the store sends its code only for a
  // checkout with nothing else to fix, and the panel's own count counts only on a ready one.
  const over =
    bag.codes.includes("spend_limit_exceeded") ||
    (ready && v.connected && v.grantRemaining !== undefined && bag.total > v.grantRemaining);
  if (!ready && !over) return "fix";
  if (!v.signedIn) return "dropin";
  if (v.cardCount === 0 && bag.instruments.length === 0) return "dropin";
  if (!v.connected) return "connect";
  if (over) return "raise";
  // Connected with saved cards the checkout has not listed yet: it was read before the connection.
  return bag.instruments.length > 0 ? "pay" : "refresh";
}

// The steps with no card to pay by in the chat: the bag shows "Checkout" and, right under the
// card, the panel's express wallets (owner, 2026-12-02; Checkout first, 2026-12-03; the wallets
// with no button to press first, 2026-12-05). No payment sheet opens over the chat: the three
// wallets are drawn in the chat itself, every other method is on the checkout page.
export function offersExpress(step: PayStep): boolean {
  return step === "email" || step === "dropin";
}
// The panel draws the wallets of this checkout under the card: they are asked for once.
export const expressOpen = (v: Velune | undefined, checkoutId: string): boolean =>
  v?.express === checkoutId;

// What the store's panel does for the shopper as soon as the bag is in view (owner, 2026-12-05:
// no two taps before the express wallets): a bag with pieces becomes a checkout, and a checkout
// with no card to pay by in the chat asks the panel for its wallets. `once` names the step, so
// one the store refused is not asked again by the next draw.
export type Owed =
  | { kind: "start"; cartId: string; once: string }
  | { kind: "express"; link: string; once: string };
export function owedStep(
  store: string,
  bag: BagView | undefined,
  v: Velune | undefined,
): Owed | undefined {
  if (!bag || !v || bag.order || countOf(bag) === 0) return undefined;
  if (bag.kind === "cart")
    return {
      kind: "start",
      cartId: bag.id,
      once: `start:${bag.id}:${bag.lines.map((l) => `${l.variantId}x${l.quantity}`).join(",")}`,
    };
  const step = payStep(bag, v);
  const link = chatLink(store, step, bag.id);
  if (!offersExpress(step) || !link || expressOpen(v, bag.id)) return undefined;
  return { kind: "express", link, once: `express:${bag.id}` };
}

// The panel's own action for a step; it never leaves the chat.
export function chatLink(store: string, step: PayStep, checkoutId: string): string | undefined {
  const id = encodeURIComponent(checkoutId);
  const base = `${store}/checkout/${id}`;
  switch (step) {
    case "email":
    case "dropin":
      return `${base}#velune-express?checkoutId=${id}`;
    case "raise":
    case "connect":
      return `${base}#velune-budget?mode=${step}&checkoutId=${id}`;
    default:
      return undefined;
  }
}
