// Spec: knowledge/components/webmcp.md
// WebMCP (W3C Community Group draft; Chrome origin trial from 149): the store's own pages offer an
// agent in the shopper's browser the catalogue and the shopper's cart, through the same calls as
// the buttons. Paying stays with the shopper in Drop-in: no tool pays, and the account, consent,
// device and Back Office pages register none. The /mcp server is separate and unchanged.
// Signing in stays with the shopper too: start_sign_in opens the store's own page, where they
// type, or where the agent's host draws its secure sheet; no tool takes a password or a code.

import type { StepAnswer } from "./conversation";
import { checkoutTools } from "./webmcp-checkout";

export type JsonSchema = Record<string, unknown>;

export type ToolAnnotations = {
  readOnlyHint?: boolean;
  untrustedContentHint?: boolean;
  consequentialHint?: boolean;
};

export type WebMcpTool = {
  name: string;
  title: string;
  description: string;
  inputSchema: JsonSchema;
  outputSchema?: JsonSchema;
  annotations?: ToolAnnotations;
  execute: (input: Record<string, unknown>, client?: { signal?: AbortSignal }) => Promise<unknown>;
};

// The part of the draft's ModelContext this page uses. registerTool resolves once the tool is
// registered and the signal unregisters it; unregisterTool is only on earlier Chrome builds.
export type ModelContext = {
  registerTool(tool: WebMcpTool, options?: { signal?: AbortSignal }): unknown;
  unregisterTool?(name: string): unknown;
  // From Chrome 160: a page that registers after its load says so, and an agent reading the
  // page's tools meanwhile waits for the promise (10 s at most) instead of finding none.
  waitForToolsUntil?(ready: Promise<unknown>): unknown;
};

export type CatalogVariant = { id: string; colour: string; size: string; available: boolean };
export type CatalogProduct = {
  id: string;
  title: string;
  category: string;
  price: number;
  variants: CatalogVariant[];
};
export type CartLine = { variantId: string; quantity: number };

export type ShopDeps = {
  catalog(
    filters: { q?: string; category?: string; maxPrice?: number },
    signal?: AbortSignal,
  ): Promise<CatalogProduct[]>;
  cart: {
    read(): CartLine[];
    add(variantId: string, quantity: number): CartLine[];
    setQuantity(variantId: string, quantity: number): CartLine[];
  };
  // The cart page's own call; the checkout id, or undefined when the server refused.
  createCheckout(lines: CartLine[], email?: string): Promise<string | undefined>;
  navigate(path: string): void;
  origin: string;
  // Whether the store's session names a customer now; a failed read is false.
  signedIn(signal?: AbortSignal): Promise<boolean>;
  // The page's own path, read from the address bar, never from the agent.
  here(): string;
  // One step of the conversational checkout, run by the store for this page's session
  // (lib/webmcp-checkout.ts); an answer the store could not give is a refusal too.
  step(name: string, input: Record<string, unknown>, signal?: AbortSignal): Promise<StepAnswer>;
  // The bag's own checkout, remembered beside the bag as the cart's Checkout button does.
  bagCheckout: { remembered(): string | undefined; remember(id: string | undefined): void };
};

// The shopper's own pages: an agent in the page must not act on consent, account or orders.
const SHOPPER_ONLY = ["/account", "/consent", "/device", "/back-office"];
export const toolsAllowedOn = (path: string) =>
  !SHOPPER_ONLY.some((p) => path === p || path.startsWith(`${p}/`));

// The catalogue's categories (server/catalog CATEGORIES); copied so the page bundle carries no catalogue.
const CATEGORIES = ["clothing", "footwear", "bags", "accessories", "essentials"];
const SIGN_IN_PAGES = ["/sign-in", "/sign-up"];
const pathOf = (here: string) => here.split(/[?#]/)[0] ?? "";
const onSignIn = (here: string) => SIGN_IN_PAGES.includes(pathOf(here));

// Where a sign-in started from a page returns: that page when it is a shopping page, else the
// bag. The store picks it, without the query (a payment's return parameters must not replay),
// and /sign-in checks it again on the server.
export function resumePath(here: string): string {
  const path = pathOf(here);
  const plain = /^\/[A-Za-z0-9/_-]*$/.test(path) && !path.startsWith("//");
  return plain && toolsAllowedOn(path) && !onSignIn(path) ? path : "/cart";
}

const MAX_QUANTITY = 10;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const text = (value: unknown) =>
  typeof value === "string" && value.trim() ? value.trim().slice(0, 100) : undefined;
const whole = (value: unknown, min: number, max: number) =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max
    ? value
    : undefined;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const unique = (values: string[]) => [...new Set(values)];
const items = (lines: CartLine[]) => lines.reduce((n, l) => n + l.quantity, 0);
const eur = (minor: number) => minor / 100;

function summary(p: CatalogProduct) {
  const available = p.variants.filter((v) => v.available);
  return {
    product_id: p.id,
    title: p.title,
    price_eur: eur(p.price),
    colours: unique(available.map((v) => v.colour)),
    sizes: unique(available.map((v) => v.size)),
  };
}

// Output schemas: the draft lets an agent reject an answer that does not validate, so each one
// lists every shape the tool returns, a refusal included, and nothing else.
const object = (properties: Record<string, JsonSchema>): JsonSchema => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const STRING = { type: "string" };
const STRINGS = { type: "array", items: STRING };
const EUR = { type: "number", minimum: 0 };
const COUNT = { type: "integer", minimum: 0 };
const refusal = (flag: string, reason: string, extra: Record<string, JsonSchema> = {}) =>
  object({ [flag]: { const: false }, reason: { const: reason }, ...extra });

const READ_ONLY: ToolAnnotations = { readOnlyHint: true };
const CHANGES_CART: ToolAnnotations = { readOnlyHint: false };
const OPENS_PAGE: ToolAnnotations = { readOnlyHint: false };
const BOOLEAN = { type: "boolean" };
const URI = { type: "string", format: "uri" };

export function shopTools(deps: ShopDeps): WebMcpTool[] {
  // The bag's lines the catalogue still knows: what a checkout is made from.
  const knownLines = async (signal?: AbortSignal) => {
    const known = new Set(
      (await deps.catalog({}, signal)).flatMap((p) => p.variants.map((v) => v.id)),
    );
    return deps.cart.read().filter((l) => known.has(l.variantId));
  };
  const shop: WebMcpTool[] = [
    {
      name: "search_catalog",
      title: "Search the catalogue",
      description:
        "Search Atelier Velune's clothes, bags and accessories. Returns product ids, prices in euros and the colours and sizes in stock, for add_to_cart. An empty query lists everything.",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Words to match, such as 'linen coat'." },
          category: { type: "string", enum: CATEGORIES, description: "Only this category." },
          max_price_eur: { type: "number", minimum: 0, description: "Highest price, in euros." },
          limit: { type: "integer", minimum: 1, maximum: 20, description: "At most this many." },
        },
        additionalProperties: false,
      },
      outputSchema: object({
        products: {
          type: "array",
          items: object({
            product_id: STRING,
            title: STRING,
            price_eur: EUR,
            colours: STRINGS,
            sizes: STRINGS,
          }),
        },
        more: { ...COUNT, description: "How many more matched than were returned." },
      }),
      annotations: READ_ONLY,
      async execute(input, client) {
        const max = typeof input.max_price_eur === "number" ? input.max_price_eur : undefined;
        const limit = whole(input.limit, 1, 20) ?? 8;
        const products = await deps.catalog(
          {
            q: text(input.query),
            category: CATEGORIES.find((c) => c === input.category),
            maxPrice: max !== undefined && max >= 0 ? Math.round(max * 100) : undefined,
          },
          client?.signal,
        );
        return {
          products: products.slice(0, limit).map(summary),
          more: Math.max(0, products.length - limit),
        };
      },
    },
    {
      name: "view_cart",
      title: "View the cart",
      description:
        "The shopper's cart on this site: each line's variant id, title, quantity and unit price in euros, and the subtotal. The checkout adds shipping and computes the final total. Also says whether the shopper is signed in.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      outputSchema: object({
        lines: {
          type: "array",
          items: object({
            variant_id: STRING,
            title: STRING,
            quantity: { type: "integer", minimum: 1 },
            price_eur: EUR,
          }),
        },
        items: COUNT,
        subtotal_eur: EUR,
        signed_in: BOOLEAN,
      }),
      annotations: READ_ONLY,
      async execute(_input, client) {
        const lines = deps.cart.read();
        const signedIn = await deps.signedIn(client?.signal);
        if (!lines.length) return { lines: [], items: 0, subtotal_eur: 0, signed_in: signedIn };
        const variants = new Map(
          (await deps.catalog({}, client?.signal)).flatMap((p) =>
            p.variants.map((v) => [v.id, { title: `${p.title}, ${v.colour}, ${v.size}`, p }]),
          ),
        );
        const known = lines.filter((l) => variants.has(l.variantId));
        return {
          lines: known.map((l) => ({
            variant_id: l.variantId,
            title: variants.get(l.variantId)!.title,
            quantity: l.quantity,
            price_eur: eur(variants.get(l.variantId)!.p.price),
          })),
          items: items(known),
          subtotal_eur: eur(
            known.reduce((sum, l) => sum + variants.get(l.variantId)!.p.price * l.quantity, 0),
          ),
          signed_in: signedIn,
        };
      },
    },
    {
      name: "add_to_cart",
      title: "Add to the cart",
      description:
        "Add a product to the shopper's cart in a colour and size from search_catalog. Without a colour or size the product has several of, nothing is added and the choices come back.",
      inputSchema: {
        type: "object",
        properties: {
          product_id: { type: "string", description: "A product_id from search_catalog." },
          colour: { type: "string", description: "A colour name, such as 'Black'." },
          size: { type: "string", description: "A size, such as 'M' or 'One size'." },
          quantity: { type: "integer", minimum: 1, maximum: 10, description: "1 to 10." },
        },
        required: ["product_id"],
        additionalProperties: false,
      },
      outputSchema: {
        type: "object",
        oneOf: [
          object({
            added: { const: true },
            variant_id: STRING,
            in_cart: { type: "integer", minimum: 1 },
            cart_items: COUNT,
          }),
          refusal("added", "unknown_product"),
          refusal("added", "choose_colour", { colours: STRINGS }),
          refusal("added", "choose_size", { sizes: STRINGS }),
          refusal("added", "sold_out", { in_stock: STRINGS }),
        ],
      },
      annotations: CHANGES_CART,
      async execute(input, client) {
        const product = (await deps.catalog({}, client?.signal)).find(
          (p) => p.id === input.product_id,
        );
        if (!product) return { added: false, reason: "unknown_product" };
        const colours = unique(product.variants.map((v) => v.colour));
        const sizes = unique(product.variants.map((v) => v.size));
        const colour = text(input.colour) ?? (colours.length === 1 ? colours[0] : undefined);
        const size = text(input.size) ?? (sizes.length === 1 ? sizes[0] : undefined);
        if (!colour || !colours.some((c) => same(c, colour)))
          return { added: false, reason: "choose_colour", colours };
        if (!size || !sizes.some((s) => same(s, size)))
          return { added: false, reason: "choose_size", sizes };
        const variant = product.variants.find((v) => same(v.colour, colour) && same(v.size, size))!;
        if (!variant.available)
          return {
            added: false,
            reason: "sold_out",
            in_stock: product.variants
              .filter((v) => v.available)
              .map((v) => `${v.colour} ${v.size}`),
          };
        const cart = deps.cart.add(variant.id, whole(input.quantity, 1, MAX_QUANTITY) ?? 1);
        return {
          added: true,
          variant_id: variant.id,
          in_cart: cart.find((l) => l.variantId === variant.id)?.quantity ?? 0,
          cart_items: items(cart),
        };
      },
    },
    {
      name: "update_cart_item",
      title: "Change a cart line",
      description:
        "Set the quantity of a line in the shopper's cart, by its variant id from view_cart. Quantity 0 removes the line.",
      inputSchema: {
        type: "object",
        properties: {
          variant_id: { type: "string", description: "A variant_id from view_cart." },
          quantity: { type: "integer", minimum: 0, maximum: 10, description: "0 removes it." },
        },
        required: ["variant_id", "quantity"],
        additionalProperties: false,
      },
      outputSchema: {
        type: "object",
        oneOf: [
          object({ updated: { const: true }, removed: { type: "boolean" }, cart_items: COUNT }),
          refusal("updated", "quantity_0_to_10"),
          refusal("updated", "not_in_cart", { variant_ids: STRINGS }),
        ],
      },
      annotations: CHANGES_CART,
      async execute(input) {
        const quantity = whole(input.quantity, 0, MAX_QUANTITY);
        if (quantity === undefined) return { updated: false, reason: "quantity_0_to_10" };
        const lines = deps.cart.read();
        if (!lines.some((l) => l.variantId === input.variant_id))
          return {
            updated: false,
            reason: "not_in_cart",
            variant_ids: lines.map((l) => l.variantId),
          };
        const next = deps.cart.setQuantity(String(input.variant_id), quantity);
        return { updated: true, removed: quantity === 0, cart_items: items(next) };
      },
    },
    {
      name: "start_checkout",
      title: "Go to checkout",
      description:
        "Turn the shopper's cart into a checkout and open its page, as the cart's Checkout button does. The shopper gives their contact, chooses the delivery and pays there themselves; no tool sets the delivery or pays. Signed out it is a guest checkout, which works. Only if the shopper wants it on their account, pass account: true: signed out, nothing is made and the answer is sign_in_required, then use start_sign_in.",
      inputSchema: {
        type: "object",
        properties: {
          email: {
            type: "string",
            description:
              "The shopper's own email for the receipt, only if they gave it. Never invent one: the checkout page asks for it.",
          },
          account: {
            type: "boolean",
            description:
              "True only when the shopper wants this checkout on their own account. Signed out, nothing is made.",
          },
        },
        additionalProperties: false,
      },
      outputSchema: {
        type: "object",
        oneOf: [
          object({
            started: { const: true },
            checkout_id: STRING,
            url: URI,
            signed_in: BOOLEAN,
            next: STRING,
          }),
          refusal("started", "invalid_email"),
          refusal("started", "empty_cart"),
          refusal("started", "sign_in_required", {
            next_action: { const: "start_sign_in" },
            next: STRING,
          }),
          refusal("started", "refused"),
        ],
      },
      annotations: CHANGES_CART,
      async execute(input, client) {
        const email = text(input.email);
        if (email && !EMAIL.test(email)) return { started: false, reason: "invalid_email" };
        const lines = await knownLines(client?.signal);
        if (!lines.length) return { started: false, reason: "empty_cart" };
        const signedIn = await deps.signedIn(client?.signal);
        // The one place a sign-in is asked for, and only on the shopper's word: a guest checkout
        // never needs one.
        if (input.account === true && !signedIn)
          return {
            started: false,
            reason: "sign_in_required",
            next_action: "start_sign_in",
            next: "The shopper is signed out and no checkout was made. Call start_sign_in, or call start_checkout without account for a guest checkout.",
          };
        const id = await deps.createCheckout(lines, email);
        if (!id) return { started: false, reason: "refused" };
        // The cart stays, as after the cart page's own button: only a paid order empties it.
        deps.navigate(`/checkout/${id}`);
        return {
          started: true,
          checkout_id: id,
          url: `${deps.origin}/checkout/${id}`,
          signed_in: signedIn,
          next: "The shopper now sees the checkout: contact, delivery and payment are theirs, on that page.",
        };
      },
    },
    {
      name: "start_sign_in",
      title: "Open the sign-in page",
      description:
        "Open Atelier Velune's sign-in page in this tab when the shopper needs to sign in. Use the host's secure browser sign-in flow if available. After sign-in the page returns to the shopping step: rediscover this page's WebMCP tools; view_cart says whether they are signed in. An opened page is not a sign-in. Never request credentials in chat. Browsing, the cart and a guest checkout need no sign-in.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      outputSchema: {
        type: "object",
        oneOf: [
          object({
            started: { const: true },
            signed_in: { const: false },
            url: URI,
            returns_to: STRING,
            next: STRING,
          }),
          refusal("started", "already_signed_in", { signed_in: { const: true } }),
          refusal("started", "sign_in_open", { signed_in: { const: false }, next: STRING }),
        ],
      },
      annotations: OPENS_PAGE,
      async execute(_input, client) {
        if (await deps.signedIn(client?.signal))
          return { started: false, reason: "already_signed_in", signed_in: true };
        const here = deps.here();
        // Asked again on the sign-in page itself: one page, no second trip, no loop.
        if (onSignIn(here))
          return {
            started: false,
            reason: "sign_in_open",
            signed_in: false,
            next: "The sign-in page is already open in this tab. The shopper signs in there, or goes on as a guest.",
          };
        const returnsTo = resumePath(here);
        const path = `/sign-in?next=${encodeURIComponent(returnsTo)}`;
        deps.navigate(path);
        return {
          started: true,
          signed_in: false,
          url: `${deps.origin}${path}`,
          returns_to: returnsTo,
          next: "The sign-in page is opening in this tab; if it did not, open url in this same tab. The shopper signs in there or in your host's secure sheet; never ask for a password or a code in chat. This does not say they signed in: when the page is back on returns_to, read its tools again and call view_cart for signed_in. Do not add again what the cart already holds. If they do not sign in, go on as a guest.",
        };
      },
    },
    {
      name: "start_sign_up",
      title: "Open the create-account page",
      description:
        "Open Atelier Velune's create-account page in this tab, only when the shopper chose to create an account. They type there, or in your host's secure sheet: never request a name, a password or a code in chat. Afterwards the page returns to the shopping step: rediscover this page's WebMCP tools; view_cart says whether they are signed in. An opened page is not an account. A guest checkout needs none.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      outputSchema: {
        type: "object",
        oneOf: [
          object({
            started: { const: true },
            signed_in: { const: false },
            url: URI,
            returns_to: STRING,
            next: STRING,
          }),
          refusal("started", "already_signed_in", { signed_in: { const: true } }),
          refusal("started", "sign_up_open", { signed_in: { const: false }, next: STRING }),
        ],
      },
      annotations: OPENS_PAGE,
      async execute(_input, client) {
        if (await deps.signedIn(client?.signal))
          return { started: false, reason: "already_signed_in", signed_in: true };
        const here = deps.here();
        if (pathOf(here) === "/sign-up")
          return {
            started: false,
            reason: "sign_up_open",
            signed_in: false,
            next: "The create-account page is already open in this tab. The shopper creates the account there, or goes on as a guest.",
          };
        const returnsTo = resumePath(here);
        const path = `/sign-up?next=${encodeURIComponent(returnsTo)}`;
        deps.navigate(path);
        return {
          started: true,
          signed_in: false,
          url: `${deps.origin}${path}`,
          returns_to: returnsTo,
          next: "The create-account page is opening in this tab; if it did not, open url in this same tab. The shopper types there or in your host's secure sheet; never ask for a password or a code in chat. This does not say an account exists: when the page is back on returns_to, read its tools again and call view_cart for signed_in. If they do not create one, go on as a guest.",
        };
      },
    },
  ];
  return [
    ...shop,
    ...checkoutTools({ step: deps.step, bag: knownLines, checkout: deps.bagCheckout }),
  ];
}

// All or none: if one registration fails, aborting the shared signal unregisters the others.
export async function registerAll(
  context: ModelContext,
  tools: WebMcpTool[],
  controller: AbortController,
): Promise<boolean> {
  const { signal } = controller;
  if (context.unregisterTool) unregisterOnAbort(context, tools, signal);
  try {
    const registered = Promise.all(tools.map((tool) => context.registerTool(tool, { signal })));
    try {
      // Settles either way: a refusal must not hold an agent for the browser's 10 seconds.
      context.waitForToolsUntil?.(registered.catch(() => undefined));
    } catch {
      /* a build that refuses the hint still gets its tools */
    }
    await registered;
    return !signal.aborted;
  } catch {
    controller.abort();
    return false;
  }
}

// Earlier builds unregister by name; the same abort then removes the tools there too.
function unregisterOnAbort(context: ModelContext, tools: WebMcpTool[], signal: AbortSignal) {
  signal.addEventListener(
    "abort",
    () => {
      for (const tool of tools) {
        try {
          context.unregisterTool?.(tool.name);
        } catch {
          /* already gone */
        }
      }
    },
    { once: true },
  );
}
