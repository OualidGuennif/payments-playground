// Spec: knowledge/components/adyen-agentic-commerce.md
// The widget inside an agent host: the collection as a carousel and the bag, in one script that
// both UI resources load (the body's data-view picks the first screen). Every text from the store
// goes in through textContent, every link and image must be on the store's own origin (an image
// may also come inline).
import { connect, type Host, type Theme } from "./bridge";
import {
  type Action,
  addCall,
  attemptFor,
  type BagLine,
  type BagView,
  bagView,
  type Call,
  type CatalogView,
  type Choice,
  capabilityOf,
  catalogView,
  chatLink,
  checkoutCall,
  choose,
  compositionOf,
  coloursOf,
  contextDataFor,
  contextFor,
  countOf,
  inBag,
  inlineImage,
  isOpen,
  money,
  type PayAttempt,
  offered,
  offersExpress,
  paidHeader,
  payCall,
  type PayStep,
  payStep,
  productPage,
  quantityCall,
  refreshCheckoutCall,
  searchCall,
  shopperNote,
  shownTotal,
  totalToSee,
  siteBagCall,
  siteBagCount,
  sizesOf,
  type UcpProduct,
  type Velune,
  variantFor,
  veluneContext,
  bagLabel,
  bagTab,
  owedStep,
  withMore,
} from "./logic";

type State = {
  view: "catalog" | "bag";
  query: string;
  catalog?: CatalogView;
  choices: Record<string, Choice>;
  bag?: BagView;
  instrument?: string;
  attempt?: PayAttempt;
  busy?: string;
  note?: { tone: "ok" | "bad" | "info"; text: string };
  // The variant a card just added, for its brief "Added to bag".
  added?: string;
  // In the store's own panel, Pay asks for a missing email there (ADR-020).
  store?: boolean;
  // And says who is shopping, so the checkout card leads with one action (ADR-021).
  velune?: Velune;
};

const STORE = document.querySelector('meta[name="store-origin"]')?.getAttribute("content") ?? "";
function onStore(url: string | undefined): url is string {
  if (!url || !STORE) return false;
  try {
    return new URL(url).origin === STORE;
  } catch {
    return false;
  }
}
const pictured = (url: string | undefined): url is string => onStore(url) || inlineImage(url);

type Child = Node | string | false | null | undefined;
type Attrs = Record<string, string | boolean | undefined | ((event: Event) => void)>;
function h(tag: string, attrs: Attrs = {}, ...children: Child[]): HTMLElement {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (typeof value === "function") el.addEventListener(key.slice(2), value);
    else if (value === true) el.setAttribute(key, "");
    else if (typeof value === "string") el.setAttribute(key, value);
  }
  for (const child of children) {
    if (child === false || child === null || child === undefined) continue;
    el.append(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return el;
}

const root = document.getElementById("app")!;
const state: State = {
  view: document.body.dataset.view === "bag" ? "bag" : "catalog",
  query: "",
  choices: {},
};

let host: Host;

// `stay`: a tap on the collection changed the bag, so the collection stays in view; a bag the
// agent shows, or any other answer, opens the bag.
function show(data: unknown, stay = false, more = false) {
  const capability = capabilityOf(data) ?? "";
  if (capability.startsWith("dev.ucp.shopping.catalog")) {
    const view = catalogView(data);
    if (view) {
      // "Show more" adds its page to the rail, which then keeps its place.
      state.catalog = more ? withMore(state.catalog, view) : view;
      keepRail = more;
      state.view = "catalog";
    }
  } else {
    const bag = bagView(data);
    if (bag) {
      state.bag = bag;
      if (!stay) state.view = "bag";
      if (!bag.instruments.some((i) => i.id === state.instrument))
        state.instrument = bag.instruments[0]?.id;
      // The bag's own paid header says it now: a note left from before would only blur it.
      if (bag.order) state.note = undefined;
    }
  }
  render();
}

// A refused call in the shopper's words: the store's own text is written for agents.
function refusal(data: unknown) {
  const messages =
    typeof data === "object" &&
    data !== null &&
    Array.isArray((data as { messages?: unknown }).messages)
      ? (data as { messages: { code?: unknown }[] }).messages
      : [];
  const code = messages.find((m) => typeof m.code === "string")?.code;
  return shopperNote(typeof code === "string" ? code : undefined) ?? "The store could not do that.";
}

// "Added to bag" is drawn only by the tap that added (its answer, then the end of busy), and its
// CSS shows it, then hides it. Any later draw, whatever causes it, leaves it out instead of
// starting it again, and no timer draws anything afterwards.
function flashAdded(variantId: string) {
  state.added = variantId;
  queueMicrotask(() => {
    state.added = undefined;
  });
}

// A button: the widget calls the tool and shows the answer itself. From the collection's cards
// (`stay`), the collection stays in view and the card that was added says so.
async function run(label: string, call: Call | undefined, stay?: { added?: string }, more = false) {
  if (!call || state.busy) return;
  state.busy = label;
  state.note = undefined;
  render();
  try {
    const result = await host.call(call.name, call.arguments, call.shown);
    if (call.name === "complete_checkout") state.attempt = undefined;
    if (result.isError) state.note = { tone: "bad", text: refusal(result.structuredContent) };
    show(result.structuredContent, stay !== undefined, more && !result.isError);
    if (!result.isError && stay?.added) flashAdded(stay.added);
    // Never "ready" beside a missing email: the bag's own line asks for it.
    if (
      !result.isError &&
      call.name === "create_checkout" &&
      !state.bag?.order &&
      !state.bag?.codes.includes("missing_buyer_email")
    )
      state.note = { tone: "info", text: "Checkout ready." };
    if (!result.isError && state.bag && call.name !== "search_catalog")
      host.tellModel(contextFor(state.bag), contextDataFor(state.bag));
  } catch (error) {
    // The attempt stays: the same checkout and card retry with the same key, never a second payment.
    state.note = { tone: "bad", text: error instanceof Error ? error.message : String(error) };
  } finally {
    state.busy = undefined;
    render();
  }
}

function act(action: Action, stay?: { added?: string }, more = false) {
  if (action.kind === "call") void run(action.label, action.call, stay, more);
}

// In the store's panel the bag in view takes its next step by itself (`owedStep`): each step is
// tried once, so a refusal leaves the bag and its own button, never a loop.
let owedDone = "";
function takeOwed() {
  if (!state.store || state.busy || state.view !== "bag") return;
  const owed = owedStep(STORE, state.bag, state.velune);
  if (!owed || owed.once === owedDone) return;
  owedDone = owed.once;
  if (owed.kind === "start") act(choose("Starting checkout", () => checkoutCall(owed.cartId)));
  else void open(owed.link);
}

async function open(url: string | undefined) {
  if (!onStore(url)) return;
  try {
    await host.open(url);
  } catch (error) {
    state.note = { tone: "bad", text: error instanceof Error ? error.message : String(error) };
    render();
  }
}

// --- header -----------------------------------------------------------------------------------

// The count last drawn on the Bag tab: it bumps only when the bag has just grown. A tap draws twice
// in one go (its answer, then the end of busy), so the bump holds until that code has run and no
// later draw, even under a host that throttles timers, bumps again.
let drawnCount = 0;
let bumping = false;

// The site's own pieces, in the store's panel, while the widget has no lines of its own: the Bag
// tab counts them, and opening it starts the cart from them (`siteBagCount`).
const sitePieces = () => (state.store ? siteBagCount(state.bag, state.velune) : 0);
function openSiteBag() {
  if (sitePieces() > 0) act(choose("Opening your bag", () => siteBagCall()));
}

function header() {
  const count = countOf(state.bag) || sitePieces();
  if (count > drawnCount) {
    bumping = true;
    queueMicrotask(() => {
      bumping = false;
    });
  }
  drawnCount = count;
  const grew = bumping;
  const tab = (view: State["view"], label: string, badge?: HTMLElement) =>
    h(
      "button",
      {
        type: "button",
        class: "tab",
        "aria-current": state.view === view ? "page" : undefined,
        onclick: () => {
          state.view = view;
          render();
          if (view === "bag") openSiteBag();
        },
      },
      label,
      badge,
    );
  const badge =
    count > 0
      ? h(
          "span",
          { class: grew ? "tally bump" : "tally", "aria-label": `${count} in your bag` },
          String(count),
        )
      : undefined;
  return h(
    "header",
    { class: "top" },
    h(
      "div",
      { class: "brand" },
      h("span", { class: "mark", "aria-hidden": "true" }, "AV"),
      h("span", { class: "name" }, "Atelier Velune"),
      // The store's own page already says it is a sandbox; another host needs the word (owner, 2026-11-30).
      state.store ? null : h("span", { class: "badge" }, "TEST"),
    ),
    h(
      "nav",
      { class: "tabs", "aria-label": "Store" },
      tab("catalog", "Collection"),
      tab(
        "bag",
        bagTab(state.bag, count),
        badge ??
          (state.bag?.order
            ? h("span", { class: "tally paid-tally", "aria-label": "paid" }, "✓")
            : undefined),
      ),
    ),
  );
}

// --- the collection ---------------------------------------------------------------------------

function search() {
  const input = h("input", {
    type: "search",
    name: "q",
    value: state.query,
    placeholder: "Trench, shirt, bag…",
    "aria-label": "Search the collection",
    maxlength: "200",
  }) as HTMLInputElement;
  // No <form>: a host frame sandboxed without allow-forms blocks the submission, and with it the
  // submit event, so the button and Enter start the search themselves.
  const submit = () => {
    state.query = input.value;
    act(choose("Searching", () => searchCall(input.value)));
  };
  input.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.isComposing) return;
    event.preventDefault();
    submit();
  });
  return h(
    "div",
    { class: "search", role: "search" },
    input,
    h(
      "button",
      { type: "button", class: "btn ghost", disabled: !!state.busy, onclick: submit },
      "Search",
    ),
  );
}

function pills(p: UcpProduct, choice: Choice, name: "colour" | "size") {
  const values = name === "colour" ? coloursOf(p) : sizesOf(p);
  if (values.length < 2) return null;
  const chosen = variantFor(p, choice);
  const current = chosen?.options?.find((o) => o.name === name);
  const currentKey = name === "colour" ? (current?.id ?? current?.label) : current?.label;
  return h(
    "div",
    {
      class: `pills ${name === "colour" ? "colours" : "sizes"}`,
      "data-pills": `${p.id}:${name}`,
      role: "group",
      "aria-label": name === "colour" ? "Colour" : "Size",
    },
    ...values.map((value) => {
      const key = name === "colour" ? (value.id ?? value.label) : value.label;
      return h(
        "button",
        {
          type: "button",
          class: "pill",
          "aria-pressed": key === currentKey ? "true" : "false",
          disabled: !offered(p, { ...choice, [name]: undefined }, name, key),
          onclick: () => {
            state.choices[p.id] = { ...state.choices[p.id], [name]: key };
            render();
          },
        },
        value.label,
      );
    }),
  );
}

// What the bag holds of a card's variant, stepped where it is: the collection stays in view. The
// bag's last piece stays, like on the Bag view (only the assistant empties a bag).
function stepper(bag: BagView, variantId: string, title: string, held: number) {
  const step = (by: 1 | -1, text: string, name: string) =>
    h(
      "button",
      {
        type: "button",
        class: "step",
        "aria-label": name,
        disabled: !!state.busy || (by > 0 ? held >= 10 : held === 1 && countOf(bag) === 1),
        onclick: () =>
          act(
            choose("Updating your bag", () => quantityCall(bag, variantId, held + by)),
            {
              added: by > 0 ? variantId : undefined,
            },
          ),
      },
      text,
    );
  return h(
    "div",
    { class: "stepper", role: "group", "aria-label": `${title} in your bag` },
    step(-1, "−", `One less ${title}`),
    h("span", { class: "held", "aria-live": "polite" }, String(held)),
    step(1, "+", `One more ${title}`),
  );
}

function card(p: UcpProduct) {
  const choice = state.choices[p.id] ?? {};
  const variant = variantFor(p, choice);
  const image = variant?.media?.[0]?.url ?? p.media?.[0]?.url;
  const available = variant !== undefined && variant.availability?.available !== false;
  const price = variant?.price ?? p.price_range?.min;
  const label = !available ? "Sold out" : "Add to bag";
  const held = variant ? inBag(state.bag, variant.id) : 0;
  const added = variant !== undefined && state.added === variant.id;
  const fabric = compositionOf(p);
  return h(
    "li",
    { class: "card" },
    // The picture sits in a frame of its own: Firefox spread a loaded image's own height over
    // every row of the card (owner's screen, 2026-12-01); the frame's 4:3 is all it sizes by.
    pictured(image)
      ? h(
          "div",
          { class: "pic" },
          h("img", {
            src: image,
            alt: variant?.title ?? p.title,
            width: "480",
            height: "480",
            loading: "lazy",
          }),
        )
      : h("div", { class: "noimg", "aria-hidden": "true" }),
    h("h3", {}, p.title),
    fabric ? h("p", { class: "fabric" }, fabric) : null,
    price ? h("p", { class: "price" }, money(price.amount, price.currency)) : null,
    pills(p, choice, "colour"),
    pills(p, choice, "size"),
    variant && state.bag && held > 0
      ? h(
          "div",
          { class: "slot" },
          stepper(state.bag, variant.id, p.title, held),
          added ? h("p", { class: "added", role: "status" }, "Added to bag") : null,
        )
      : h(
          "button",
          {
            type: "button",
            class: "btn",
            disabled: !available || !!state.busy,
            onclick: () => {
              if (!variant) return;
              act(
                choose("Adding to your bag", () => addCall(state.bag, variant.id)),
                {
                  added: variant.id,
                },
              );
            },
          },
          label,
        ),
    h(
      "button",
      {
        type: "button",
        class: "btn ghost details",
        onclick: () => void open(productPage(STORE, p.id, variant?.id)),
      },
      "View product details",
    ),
  );
}

function catalogScreen() {
  const view = state.catalog;
  // The rail's last card (owner, 2026-12-05): swiped to its end, the collection offers its next
  // page there, and the page joins the rail where the shopper is.
  const more = view?.hasNext
    ? h(
        "li",
        { class: "card more" },
        h(
          "button",
          {
            type: "button",
            class: "btn ghost",
            disabled: !!state.busy,
            onclick: () => {
              act(
                choose("Loading more", () => searchCall(state.query, view.cursor)),
                undefined,
                true,
              );
            },
          },
          "Show more",
        ),
      )
    : null;
  const pieces = countOf(state.bag) || sitePieces();
  // A payment made while the collection is in view says so here too (owner, 2026-12-05): the
  // shopper is not left to open the Bag tab to learn that the order went through.
  const paid = state.bag ? paidHeader(state.bag) : undefined;
  const orderUrl = state.bag?.order?.url;
  return h(
    "section",
    { "aria-label": "Collection" },
    paid
      ? h(
          "div",
          { class: "paid slim", role: "status" },
          h("span", { class: "tick", "aria-hidden": "true" }, "✓"),
          h(
            "div",
            {},
            h("p", { class: "paid-title" }, paid.title),
            h("p", { class: "muted" }, paid.detail),
          ),
          onStore(orderUrl)
            ? h(
                "button",
                { type: "button", class: "btn ghost", onclick: () => void open(orderUrl) },
                "View the order",
              )
            : null,
        )
      : null,
    search(),
    view?.products.length
      ? h("ul", { class: "rail" }, ...view.products.map(card), more)
      : h(
          "div",
          {},
          h("p", { class: "empty" }, "Nothing to show yet. Search the collection above."),
          h(
            "button",
            {
              type: "button",
              class: "btn ghost",
              disabled: !!state.busy,
              onclick: () => {
                act(choose("Loading collection", () => searchCall("")));
              },
            },
            "Show all items",
          ),
        ),
    // The bag in the middle, the count at the right (owner, 2026-11-30; the bag in place of
    // "More", 2026-12-05).
    view?.products.length
      ? h(
          "div",
          { class: "foot" },
          h(
            "button",
            {
              type: "button",
              class: "btn ghost",
              disabled: !!state.busy,
              onclick: () => {
                state.view = "bag";
                render();
                openSiteBag();
              },
            },
            bagLabel(pieces),
          ),
          view.total !== undefined
            ? h("p", { class: "count" }, `${view.products.length} of ${view.total} shown`)
            : null,
        )
      : null,
  );
}

// --- the bag ----------------------------------------------------------------------------------

function line(bag: BagView, l: BagLine) {
  const editable = isOpen(bag) && !bag.order;
  // The line's amount reads at the right of its title, the unit price under it when there are
  // several (owner, 2026-11-30); a paid line says its quantity there instead of on a row of its own.
  const unit = money(Math.round(l.amount / Math.max(1, l.quantity)), bag.currency);
  const detail = editable
    ? l.quantity > 1
      ? `${l.quantity} × ${unit}`
      : null
    : `Qty ${l.quantity}${l.quantity > 1 ? ` · ${unit} each` : ""}`;
  const step = (delta: number, text: string, aria: string) =>
    h(
      "button",
      {
        type: "button",
        class: "step",
        "aria-label": aria,
        disabled: !!state.busy || l.quantity + delta < 1 || l.quantity + delta > 10,
        onclick: () => {
          const quantity = l.quantity + delta;
          act(choose("Updating your bag", () => quantityCall(bag, l.variantId, quantity)));
        },
      },
      text,
    );
  return h(
    "li",
    { class: "line" },
    pictured(l.image)
      ? h("img", { src: l.image, alt: "", width: "56", height: "56" })
      : h("div", { class: "noimg small", "aria-hidden": "true" }),
    h(
      "div",
      { class: "what" },
      h(
        "div",
        { class: "head" },
        h("p", { class: "title" }, l.title),
        h("p", { class: "amount" }, money(l.amount, bag.currency)),
      ),
      detail ? h("p", { class: "muted" }, detail) : null,
    ),
    editable
      ? h(
          "div",
          { class: "qty" },
          step(-1, "−", `One less ${l.title}`),
          h("span", { "aria-live": "polite" }, String(l.quantity)),
          step(1, "+", `One more ${l.title}`),
          bag.lines.length > 1
            ? h(
                "button",
                {
                  type: "button",
                  class: "link",
                  disabled: !!state.busy,
                  onclick: () => {
                    act(choose("Updating your bag", () => quantityCall(bag, l.variantId, 0)));
                  },
                },
                "Remove",
              )
            : null,
        )
      : null,
  );
}

// The welcome tote: no stepper, no Remove; the store adds and removes it with the offer.
function giftLine(gift: BagLine) {
  return h(
    "li",
    { class: "line" },
    pictured(gift.image)
      ? h("img", { src: gift.image, alt: "", width: "56", height: "56" })
      : h("div", { class: "noimg small", "aria-hidden": "true" }),
    h(
      "div",
      { class: "what" },
      h(
        "div",
        { class: "head" },
        h("p", { class: "title" }, gift.title),
        h("p", { class: "amount ok" }, "Free"),
      ),
      h("p", { class: "muted ok" }, "With your welcome offer"),
    ),
  );
}

function totals(bag: BagView) {
  // The same words as the checkout page: "Delivery", and "Free" for nothing to pay.
  const row = (label: string, amount: number | undefined, strong = false, free = false) =>
    amount === undefined
      ? null
      : h(
          "div",
          { class: strong ? "row strong" : "row" },
          h("dt", {}, label),
          h("dd", {}, free && amount === 0 ? "Free" : money(amount, bag.currency)),
        );
  return h(
    "dl",
    { class: "totals" },
    row("Subtotal", bag.subtotal),
    bag.discount
      ? h(
          "div",
          { class: "row ok" },
          h("dt", {}, "Welcome offer (-5%)"),
          h("dd", {}, `-${money(bag.discount, bag.currency)}`),
        )
      : null,
    row("Delivery", bag.shipping, false, true),
    row("Total", bag.total, true),
  );
}

// The store's own panel: one primary action in the owner's order, then "Continue on website
// checkout", quieter and last. With no saved card to pay by, the bag shows two options at once,
// Checkout first (owner, 2026-12-03): "Checkout" (the checkout page, every method), OR, "Express
// payment" (the three wallets, drawn by the panel in the chat), a quieter button so the two are
// never taken for one another.
const LEAD: Record<PayStep, string> = {
  email: "",
  pay: "Pay with a card saved in your account",
  raise: "This is over your Personal Shopper's budget.",
  connect: "Let your Personal Shopper pay with your saved card, within a budget you set.",
  dropin: "",
  refresh: "Your saved cards are on their way to this checkout.",
  fix: "Fix what the store asks for above, then pay.",
};
const ACTION: Partial<Record<PayStep, string>> = {
  raise: "Raise budget & pay in chat",
  connect: "Allow & pay in chat",
};
// Both Pay buttons. The call carries the total drawn beside the one tapped: the store's panel pays
// nothing else (ask-agent spec, invariant 2), and no other host is sent it (`Host.call`).
function pay(bag: BagView, instrumentId: string) {
  act(
    choose("Paying on Adyen TEST", () => {
      state.attempt = attemptFor(state.attempt, bag.id, instrumentId);
      const call = payCall(bag, instrumentId, state.attempt.key);
      return call && { ...call, shown: shownTotal(bag) };
    }),
  );
}

function storeActions(bag: BagView, v: Velune) {
  const total = money(bag.total, bag.currency);
  const step = payStep(bag, v);
  const chosen = bag.instruments.find((i) => i.id === state.instrument) ?? bag.instruments[0];
  const button = (label: string, onclick: () => void) =>
    h("button", { type: "button", class: "btn", disabled: !!state.busy, onclick }, label);
  const link = chatLink(STORE, step, bag.id);
  // No card to pay by in the chat: "Checkout" here, the express wallets right under the card,
  // drawn by the panel with no button to press first (`takeOwed`).
  if (offersExpress(step))
    return h(
      "div",
      { class: "actions" },
      button("Checkout", () => void open(bag.continueUrl ?? `${STORE}/checkout/${bag.id}`)),
    );
  let primary: HTMLElement | null = null;
  if (step === "pay" && chosen) primary = button(`Pay ${total} in chat`, () => pay(bag, chosen.id));
  else if (step === "refresh")
    primary = button("Show my saved cards", () => {
      act(choose("Checking saved cards", () => refreshCheckoutCall(bag.id)));
    });
  else if (link) primary = button(ACTION[step] ?? `Pay ${total}`, () => void open(link));
  const left =
    step === "raise" && v.grantRemaining !== undefined
      ? ` ${money(v.grantRemaining, bag.currency)} left of ${money(v.grantLimit ?? v.grantRemaining, bag.currency)}.`
      : "";
  return h(
    "div",
    { class: "actions" },
    step === "pay"
      ? h(
          "fieldset",
          { class: "cards" },
          h("legend", {}, LEAD.pay),
          ...bag.instruments.map((i) =>
            h(
              "label",
              { class: "radio" },
              h("input", {
                type: "radio",
                name: "instrument",
                value: i.id,
                checked: i.id === chosen?.id,
                onchange: () => {
                  state.instrument = i.id;
                  render();
                },
              }),
              i.label,
            ),
          ),
        )
      : LEAD[step] || left
        ? h("p", { class: "muted" }, `${LEAD[step]}${left}`)
        : null,
    primary,
    onStore(bag.continueUrl)
      ? h(
          "button",
          { type: "button", class: "link quiet", onclick: () => void open(bag.continueUrl) },
          "Continue on website checkout",
        )
      : null,
  );
}

function payArea(bag: BagView) {
  const total = money(bag.total, bag.currency);
  if (bag.order)
    return h(
      "div",
      { class: "actions" },
      onStore(bag.order.url)
        ? h(
            "button",
            { type: "button", class: "btn", onclick: () => void open(bag.order?.url) },
            "View the order",
          )
        : null,
    );
  if (bag.kind === "cart")
    return h(
      "div",
      { class: "actions" },
      h(
        "button",
        {
          type: "button",
          class: "btn",
          disabled: !!state.busy || !bag.lines.length,
          onclick: () => {
            act(choose("Starting checkout", () => checkoutCall(bag.id)));
          },
        },
        bag.total ? `Checkout · ${money(bag.total, bag.currency)}` : "Checkout",
      ),
    );
  if (!isOpen(bag)) return null;
  if (state.store && state.velune) return storeActions(bag, state.velune);
  const over = bag.codes.includes("spend_limit_exceeded");
  const ready = bag.status === "ready_for_complete" && bag.instruments.length > 0;
  const chosen = bag.instruments.find((i) => i.id === state.instrument) ?? bag.instruments[0];
  return h(
    "div",
    { class: "actions" },
    ready
      ? h(
          "fieldset",
          { class: "cards" },
          h("legend", {}, "Pay with a card saved in your account"),
          ...bag.instruments.map((i) =>
            h(
              "label",
              { class: "radio" },
              h("input", {
                type: "radio",
                name: "instrument",
                value: i.id,
                checked: i.id === chosen?.id,
                onchange: () => {
                  state.instrument = i.id;
                  render();
                },
              }),
              i.label,
            ),
          ),
        )
      : h(
          "p",
          { class: "muted" },
          over
            ? "This is over the budget you gave the assistant. Approve it on the store, or raise the budget."
            : bag.status === "ready_for_complete"
              ? "No card is saved on your Atelier Velune account yet. Pay on the store checkout, or save a test card in your account and refresh."
              : bag.codes.includes("missing_buyer_email")
                ? "Add your email to continue to payment."
                : "Fix what the store asks for above, then pay.",
        ),
    ready && chosen
      ? h(
          "button",
          {
            type: "button",
            class: "btn",
            disabled: !!state.busy,
            onclick: () => pay(bag, chosen.id),
          },
          `Pay ${total}`,
        )
      : null,
    over && onStore(bag.manageUrl)
      ? h(
          "button",
          { type: "button", class: "btn ghost", onclick: () => void open(bag.manageUrl) },
          "Raise the budget",
        )
      : null,
    onStore(bag.continueUrl)
      ? h(
          "button",
          {
            type: "button",
            class: ready ? "btn ghost" : "btn",
            // The checkout page asks for a missing email itself.
            onclick: () => void open(bag.continueUrl),
          },
          over
            ? "Approve on the store"
            : ready
              ? "Open the store checkout"
              : `Pay ${total} on Atelier Velune`,
        )
      : null,
    !ready && !over && bag.status === "ready_for_complete" && STORE
      ? h(
          "button",
          {
            type: "button",
            class: "btn ghost",
            onclick: () => void open(`${STORE}/account#cards`),
          },
          "Save a test card",
        )
      : null,
    !ready && !over && bag.status === "ready_for_complete"
      ? h(
          "button",
          {
            type: "button",
            class: "btn ghost",
            disabled: !!state.busy,
            onclick: () => {
              act(choose("Checking saved cards", () => refreshCheckoutCall(bag.id)));
            },
          },
          "Refresh cards",
        )
      : null,
  );
}

function bagScreen() {
  const bag = state.bag;
  const pieces = sitePieces();
  // The site's bag could not be opened here (or the bag view came first): never "empty" while
  // the site holds pieces, and one tap tries again.
  if (pieces > 0)
    return h(
      "section",
      { "aria-label": "Bag" },
      h("p", { class: "empty" }, `Your bag holds ${pieces} ${pieces === 1 ? "piece" : "pieces"}.`),
      h(
        "button",
        { type: "button", class: "btn", disabled: !!state.busy, onclick: openSiteBag },
        "Show my bag",
      ),
    );
  if (!bag || !bag.lines.length)
    return h(
      "section",
      { "aria-label": "Bag" },
      h("p", { class: "empty" }, "Your bag is empty."),
      h(
        "button",
        {
          type: "button",
          class: "btn ghost",
          disabled: !!state.busy,
          onclick: () => {
            act(choose("Searching", () => searchCall("")));
          },
        },
        "Browse the collection",
      ),
    );
  const paid = paidHeader(bag);
  return h(
    "section",
    { "aria-label": "Bag" },
    paid
      ? h(
          "div",
          { class: "paid", role: "status" },
          h("span", { class: "tick", "aria-hidden": "true" }, "✓"),
          h(
            "div",
            {},
            h("p", { class: "paid-title" }, paid.title),
            h("p", { class: "muted" }, paid.detail),
          ),
        )
      : null,
    h(
      "ul",
      { class: "lines" },
      ...bag.lines.map((l) => line(bag, l)),
      bag.gift ? giftLine(bag.gift) : null,
    ),
    totals(bag),
    bag.problems.length && !bag.order
      ? h("ul", { class: "problems" }, ...bag.problems.map((p) => h("li", {}, p)))
      : null,
    payArea(bag),
  );
}

// --- render -----------------------------------------------------------------------------------

// What the shopper has had in view (ask-agent spec, invariant 2): the browser says it, never the
// data. From inside the frame the observer counts everything that can hide the Total row: another
// tab here, the frame's scroll, the panel minimised or scrolled away, a browser tab behind.
// Practically the whole row, since rounding can miss a strict 1.
const WHOLE_ROW = 0.9;
// A frame that loads draws the older bag for a moment before a newer collection takes its place:
// a total counts once it stayed.
const SEEN_MS = 500;
let seenBag: BagView | undefined;
let staying: number | undefined;
const totalRow = new IntersectionObserver(
  (entries) => {
    const last = entries.at(-1);
    // A row already replaced says nothing about the bag drawn now.
    if (!last?.target.isConnected) return;
    window.clearTimeout(staying);
    const bag = state.bag;
    const total = totalToSee(bag);
    if (!total || !last.isIntersecting || last.intersectionRatio < WHOLE_ROW) return;
    staying = window.setTimeout(() => {
      totalRow.disconnect();
      seenBag = bag;
      host.seen(total);
    }, SEEN_MS);
  },
  { threshold: WHOLE_ROW },
);
// Each draw makes a new row; a bag already told is not told again.
function watchTotal() {
  totalRow.disconnect();
  window.clearTimeout(staying);
  const row = root.querySelector(".totals .strong");
  if (row && state.bag !== seenBag && totalToSee(state.bag)) totalRow.observe(row);
}

// The view last drawn: a change of view slides in from its tab's side, any other render stays put.
// Like the Bag tab's bump, the slide holds only while the code that changed the view runs.
let drawnView = state.view;
let drawnCatalog: CatalogView | undefined;
let sliding: string | undefined;
// Set by "Show more": the rail then keeps its place though its answer is a new one.
let keepRail = false;

function render() {
  const screen = state.view === "catalog" ? catalogScreen() : bagScreen();
  if (state.view !== drawnView) {
    sliding = state.view === "bag" ? "slide-from-right" : "slide-from-left";
    queueMicrotask(() => {
      sliding = undefined;
    });
  }
  drawnView = state.view;
  if (sliding) screen.classList.add(sliding);
  // The rail is drawn anew on every tap; while it shows the same answer it keeps its place, or it
  // jumped back to its first card and hid the card just tapped (owner's iPhone, 2026-11-30). A new
  // answer (a search, More, the agent's next carousel) starts at its first card.
  const rail = root.querySelector<HTMLElement>(".rail");
  const left = rail && (state.catalog === drawnCatalog || keepRail) ? rail.scrollLeft : undefined;
  keepRail = false;
  // Each card's colour and size line keeps its place the same way: a size chosen at the end of a
  // swiped line stays in view.
  const chips = new Map(
    [...root.querySelectorAll<HTMLElement>(".pills[data-pills]")].map((row) => [
      row.dataset.pills,
      row.scrollLeft,
    ]),
  );
  root.replaceChildren(
    header(),
    screen,
    h(
      "p",
      { class: `note ${state.note?.tone ?? ""}`, role: "status", "aria-live": "polite" },
      state.busy ? `${state.busy}…` : (state.note?.text ?? ""),
    ),
  );
  drawnCatalog = state.catalog;
  watchTotal();
  const drawn = root.querySelector<HTMLElement>(".rail");
  if (drawn && left !== undefined) {
    drawn.scrollLeft = left;
    for (const row of root.querySelectorAll<HTMLElement>(".pills[data-pills]"))
      row.scrollLeft = chips.get(row.dataset.pills) ?? 0;
  }
  // After the draw, never inside it: the step draws again.
  queueMicrotask(takeOwed);
}

function setTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
}

host = connect({
  result: show,
  theme: setTheme,
  store: (velune) => {
    state.store = true;
    state.velune = veluneContext(velune) ?? state.velune;
    render();
  },
});
render();
