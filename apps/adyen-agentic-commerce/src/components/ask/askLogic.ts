// Spec: knowledge/components/ask-agent.md
// The panel's pure parts, tested without a browser: reading the answer stream, the words shown
// while it runs, which messages and widgets are drawn, and the MCP Apps host's replies to a widget.

import { SEASON_EDITS } from "../../lib/seasonal";
import { isWelcomeGiftVariantId, type SeasonId, seasonFor } from "../../lib/seasons";
import { openablePage } from "../../lib/storePages";
import { SHOWN_META } from "../../widgets/bridge";

type Json = Record<string, unknown>;
const record = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

export type Widget = { resourceUri: string; structuredContent: unknown };
export type AskMessage = {
  role: "shopper" | "assistant" | "note";
  text: string;
  widgets: Widget[];
  // The store page an assistant answer asked to open (spec invariant 21).
  page?: string;
  at: number;
};
export type Mode = "normal" | "strict";

// During a voice call, the page of the newest voiced answer since the call began (`after` is the
// newest message's time then) that was not opened yet; `seen` marks every such answer, so an
// older one never opens later and nothing opens twice.
export function voicePage(
  messages: AskMessage[],
  after: number,
  opened: ReadonlySet<number>,
): { page?: string; seen: number[] } {
  const fresh = messages.filter(
    (m) => m.role === "assistant" && m.page && m.at > after && !opened.has(m.at),
  );
  return { page: fresh.at(-1)?.page, seen: fresh.map((m) => m.at) };
}
// The voice icon: on a page that has the panel, when the server offers voice, and never on a
// locked conversation, whose view a refused message marks locked before it is read again.
export const voiceShown = (shown: boolean, view: SessionView | undefined) =>
  shown && view?.state !== "locked" && Boolean(view?.voice.available);

export type SessionView = {
  available: boolean;
  state: "active" | "ended" | "locked" | "none";
  reason?: string;
  endsAt?: number;
  mode?: Mode;
  signedIn: boolean;
  accountEmail?: string;
  connected: boolean;
  // ADR-021: what the checkout card needs to lead with the right action.
  cardCount?: number;
  grant?: { id: string; spendLimit: number; spent: number; remaining: number } | null;
  stepUpRequired?: boolean;
  webauthn?: boolean;
  voice: { available: boolean; unlocked: boolean };
  messages: AskMessage[];
};

// The store's panel tells its widget who is shopping, so the checkout card leads with one action
// (ADR-021, decision 5). Counts and amounts only, never a card or an email.
export type VeluneContext = {
  signedIn: boolean;
  connected: boolean;
  cardCount: number;
  grantRemaining?: number;
  grantLimit?: number;
  bagCount?: number;
  express?: string;
};
// `bagCount`: the pieces in the site's bag, so the widget's Bag tab is never "empty" beside them.
// `express`: the checkout whose wallets the panel shows under the card, which then drops its two
// buttons.
export function veluneOf(
  view: SessionView | undefined,
  bagCount = 0,
  express?: string,
): VeluneContext {
  const live = view?.state === "active" || view?.state === "none";
  const grant = live && view?.connected ? view.grant : undefined;
  return {
    signedIn: Boolean(view?.signedIn),
    connected: Boolean(live && view?.connected),
    cardCount: view?.signedIn ? (view.cardCount ?? 0) : 0,
    ...(grant ? { grantRemaining: grant.remaining, grantLimit: grant.spendLimit } : {}),
    ...(bagCount > 0 ? { bagCount } : {}),
    ...(express ? { express } : {}),
  };
}
export type StreamEvent =
  | { type: "stage"; stage: string }
  | { type: "tool"; name: string; phase: "start" | "end"; label?: string }
  | { type: "final"; text: string; widgets: Widget[]; page?: string; mode: Mode; endsAt: number }
  | { type: "error"; error: string };

// Server-sent events from a fetch body: complete blocks are returned, the unfinished tail is kept.
export function parseEvents(buffer: string): { events: StreamEvent[]; rest: string } {
  const events: StreamEvent[] = [];
  const blocks = buffer.split("\n\n");
  const rest = blocks.pop() ?? "";
  for (const block of blocks) {
    let type = "";
    const data: string[] = [];
    for (const line of block.split("\n")) {
      if (line.startsWith("event:")) type = line.slice(6).trim();
      else if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
    }
    if (!["stage", "tool", "final", "error"].includes(type)) continue;
    try {
      const parsed: unknown = JSON.parse(data.join("\n"));
      if (record(parsed)) events.push({ ...parsed, type } as StreamEvent);
    } catch {
      // A torn or foreign block is skipped; the stream's final or error still settles the turn.
    }
  }
  return { events, rest };
}

// Progress only: the shopper sees that a stage runs, never what it decided.
export function stageLabel(stage: string): string {
  if (stage === "agent") return "Thinking…";
  if (stage === "output") return "Finishing…";
  return "Reading your message…";
}

const ENDED: Record<string, string> = {
  time: "This conversation reached its time limit.",
  idle: "This conversation ended after a quiet while.",
  messages: "This conversation reached its message limit.",
  budget: "This conversation reached its limit.",
  signed_out: "You signed out, so this conversation ended.",
  other_customer: "Another account signed in, so this conversation ended.",
  ended_by_shopper: "You ended this conversation.",
  ended_by_console: "The store ended this conversation.",
};
export const endedText = (reason: string | undefined) =>
  (reason && ENDED[reason]) || "This conversation has ended.";

// Widget taps leave a transcript note for the owner; the shopper already saw the tap.
export const shownMessages = (messages: AskMessage[]) =>
  messages.filter((m) => m.role !== "note" || !m.text.startsWith("Widget:"));

// One widget of a kind per message: a second carousel in the same answer replaces the first.
export const distinctWidgets = (widgets: Widget[]) => [
  ...new Map(widgets.map((w) => [w.resourceUri, w])).values(),
];

export const widgetName = (uri: string) =>
  uri.includes("cart-checkout") ? "Your bag" : "The collection";
export const widgetLine = (uri: string) =>
  uri.includes("cart-checkout") ? "Bag shown" : "Collection shown";

export const CAROUSEL_URI = "ui://widget/product-carousel-v2.html";
export const BAG_URI = "ui://widget/cart-checkout-v2.html";
const CATALOG_TOOLS = new Set(["search_catalog", "get_product", "lookup_catalog"]);
// Which view a tool's answer belongs to, for the widget's own taps.
export const widgetOfTool = (name: string) => (CATALOG_TOOLS.has(name) ? CAROUSEL_URI : BAG_URI);

export type Fed = Widget & { at: number };

// The conversation's one widget: it sits under the newest message that showed one, loads the
// first resource the conversation showed (both run the same script), and is fed the newest
// collection and the newest bag, whether the agent or a tap brought them, oldest first, so it
// ends on the newest view. `at` stays on each item: with the kind it names the item across
// reloads of the transcript, which give new objects for the same data.
export function oneWidget(
  messages: AskMessage[],
  taps: Fed[],
): { home: number; uri: string; feed: Fed[] } | undefined {
  let home = -1;
  let uri: string | undefined;
  const fed: Fed[] = [];
  messages.forEach((m, i) => {
    for (const w of distinctWidgets(m.widgets)) {
      home = i;
      uri ??= w.resourceUri;
      fed.push({ ...w, at: m.at });
    }
  });
  if (home < 0 || !uri) return undefined;
  const newest = new Map<string, Fed>();
  for (const w of [...fed, ...taps]) {
    const known = newest.get(w.resourceUri);
    if (!known || w.at >= known.at) newest.set(w.resourceUri, w);
  }
  const feed = [...newest.values()].sort((a, b) => a.at - b.at);
  return { home, uri, feed };
}
export const fedKey = (item: Fed) => `${item.resourceUri}@${item.at}`;

// The widget's "Show more" asks the collection for the page after a cursor and adds it to its
// rail (owner, 2026-12-05). The panel keeps the same rail, the pages joined with a product
// listed once, under the newest page's cursor and count: a reload then shows what the shopper
// had loaded and goes on from there, never the last page alone.
export function asksNextPage(name: string, args: unknown): boolean {
  if (name !== "search_catalog" || !record(args) || !record(args.catalog)) return false;
  const page = args.catalog.pagination;
  return record(page) && typeof page.cursor === "string" && page.cursor !== "";
}
export function joinedCatalog(shown: unknown, page: unknown): unknown {
  if (!record(shown) || !record(page)) return page;
  if (!Array.isArray(shown.products) || !Array.isArray(page.products)) return page;
  const id = (p: unknown) => (record(p) && typeof p.id === "string" ? p.id : undefined);
  const seen = new Set(shown.products.map(id));
  const added = page.products.filter((p) => !seen.has(id(p)));
  return { ...page, products: [...shown.products, ...added] };
}

// The widget's taps outlive a reload in this tab (owner, 2026-11-30): a bag paid in the chat stays
// paid, and the site's bag never takes back what was just bought from the older transcript. Only
// the two widgets' feeds are kept, without the buyer block, which nothing here reads.
export const TAPS_KEY = "velune-ask-taps";
const KEPT_URIS = new Set([BAG_URI, CAROUSEL_URI]);
const keptTap = (t: unknown): t is Fed =>
  record(t) &&
  typeof t.resourceUri === "string" &&
  KEPT_URIS.has(t.resourceUri) &&
  typeof t.at === "number" &&
  Number.isFinite(t.at) &&
  record(t.structuredContent);
export function tapsToKeep(taps: Fed[]): string {
  return JSON.stringify(
    taps.filter(keptTap).map(({ resourceUri, at, structuredContent }) => {
      const { buyer: _buyer, ...kept } = structuredContent as Json;
      return { resourceUri, at, structuredContent: kept };
    }),
  );
}
export function keptTaps(raw: string | null): Fed[] {
  if (!raw) return [];
  try {
    const list: unknown = JSON.parse(raw);
    return Array.isArray(list) ? list.filter(keptTap) : [];
  } catch {
    return [];
  }
}

// The checkout the newest bag shows, when the store still needs a receipt email for it.
export function receiptNeeded(feed: Widget[]): string | undefined {
  const bag = feed.filter((w) => w.resourceUri === BAG_URI).at(-1)?.structuredContent;
  if (!record(bag) || typeof bag.id !== "string" || !bag.id.startsWith("chk_")) return undefined;
  if (bag.status === "completed" || bag.status === "canceled") return undefined;
  const messages = Array.isArray(bag.messages) ? bag.messages : [];
  return messages.some((m) => record(m) && m.code === "missing_buyer_email") ? bag.id : undefined;
}

const CHANGEABLE = new Set(["incomplete", "requires_escalation", "ready_for_complete"]);

// The newest bag's checkout while it can still change, with its subtotal and total: what the
// express wallets were priced with.
export function deliveryCheckout(
  feed: Widget[],
): { id: string; subtotal?: number; total?: number } | undefined {
  const bag = feed.filter((w) => w.resourceUri === BAG_URI).at(-1)?.structuredContent;
  if (!record(bag) || typeof bag.id !== "string" || !bag.id.startsWith("chk_")) return undefined;
  if (typeof bag.status !== "string" || !CHANGEABLE.has(bag.status)) return undefined;
  const totals = Array.isArray(bag.totals) ? bag.totals : [];
  const amount = (type: string) => {
    const line = totals.find((t) => record(t) && t.type === type);
    return record(line) && typeof line.amount === "number" ? line.amount : undefined;
  };
  return { id: bag.id, subtotal: amount("subtotal"), total: amount("total") };
}

// The checkout, total and currency this tab's newest bag shows: a message says them, so a saved
// card pays only what the shopper has on screen (spec invariant 2).
export function shownBag(
  feed: Widget[],
): { id: string; total: number; currency: string } | undefined {
  const bag = feed.filter((w) => w.resourceUri === BAG_URI).at(-1)?.structuredContent;
  if (!record(bag) || typeof bag.id !== "string" || !bag.id.startsWith("chk_")) return undefined;
  const totals = Array.isArray(bag.totals) ? bag.totals : [];
  const total = totals.find((t) => record(t) && t.type === "total")?.amount;
  return typeof total === "number" && typeof bag.currency === "string"
    ? { id: bag.id, total, currency: bag.currency }
    : undefined;
}

// A tap's request, sent again once, unchanged, after the proof a chat payment needs (ADR-021): it
// still says the total its button showed. No answer means the shopper gave no proof.
export async function sendTap<T extends { status: number; error?: string }>(
  body: Json,
  post: (body: Json) => Promise<T>,
  stepUp?: () => Promise<boolean>,
): Promise<T | undefined> {
  const answer = await post(body);
  if (answer.status !== 401 || answer.error !== "step_up_required") return answer;
  return (await stepUp?.()) ? post(body) : undefined;
}

export type BagLine = { variantId: string; quantity: number };
export type SiteBag = { lines: BagLine[]; checkoutId?: string; paid: boolean; key: string };

// What the site's bag becomes when the widget's newest bag changes: its lines while open, nothing
// once paid; a canceled bag changes nothing. `key` tells a new bag from one already followed.
export function siteBagOf(feed: Widget[]): SiteBag | undefined {
  const bag = feed.filter((w) => w.resourceUri === BAG_URI).at(-1)?.structuredContent;
  if (!record(bag) || typeof bag.id !== "string" || bag.status === "canceled") return undefined;
  const checkoutId = bag.id.startsWith("chk_") ? bag.id : undefined;
  const paid = bag.status === "completed";
  const lines = paid
    ? []
    : (Array.isArray(bag.line_items) ? bag.line_items : []).flatMap((l) =>
        record(l) &&
        record(l.item) &&
        typeof l.item.id === "string" &&
        // The welcome offer's tote is the store's gift, never a line the site's bag can order.
        !isWelcomeGiftVariantId(l.item.id) &&
        Number.isInteger(l.quantity) &&
        (l.quantity as number) > 0
          ? [{ variantId: l.item.id, quantity: l.quantity as number }]
          : [],
      );
  return { lines, checkoutId, paid, key: JSON.stringify([bag.id, paid, lines]) };
}

// One bag per browser: the widget's first cart (it had no bag of its own) joins the site's lines,
// quantities summed per variant, at most 10 a line. Line items of another shape are left alone.
export function joinSiteBag(site: BagLine[], lineItems: unknown): Json[] | undefined {
  if (!Array.isArray(lineItems)) return undefined;
  const joined = new Map<string, number>();
  const add = (id: string, quantity: number) =>
    joined.set(id, Math.min(10, (joined.get(id) ?? 0) + quantity));
  for (const l of site)
    if (Number.isInteger(l.quantity) && l.quantity > 0 && !isWelcomeGiftVariantId(l.variantId))
      add(l.variantId, l.quantity);
  for (const raw of lineItems) {
    if (!record(raw) || !record(raw.item) || typeof raw.item.id !== "string") return undefined;
    if (!Number.isInteger(raw.quantity) || (raw.quantity as number) < 1) return undefined;
    add(raw.item.id, raw.quantity as number);
  }
  return [...joined].map(([id, quantity]) => ({ item: { id }, quantity }));
}

// The checkout card's actions in the store's own panel (ADR-020, ADR-021): each `#velune-…` link
// acts in the chat, never on another page. Any other path is a page. Express payment draws the
// three wallets in the chat itself (owner, 2026-12-02); no payment sheet opens over the chat.
export type ChatAction =
  | { kind: "express" | "save-card"; checkoutId: string }
  | { kind: "budget"; mode: "connect" | "raise"; checkoutId: string };
const CHAT_ACTION = /#velune-(express|save-card)\?checkoutId=(chk_[\w-]{1,80})$/;
const BUDGET_ACTION = /#velune-budget\?mode=(connect|raise)&checkoutId=(chk_[\w-]{1,80})$/;
export function chatAction(path: string): ChatAction | undefined {
  const budget = BUDGET_ACTION.exec(path);
  if (budget)
    return { kind: "budget", mode: budget[1] as "connect" | "raise", checkoutId: budget[2] ?? "" };
  const action = CHAT_ACTION.exec(path);
  if (!action) return undefined;
  return { kind: action[1] as "express" | "save-card", checkoutId: action[2] ?? "" };
}
// The express wallets in the chat follow the bag in view, which asks for them by itself (owner,
// 2026-12-05: no button to press first, so no Back either). One checkout's wallets give way to
// another's except while their payment is under way: that one is never torn down.
export const expressShown = (open: string | undefined, asked: string, paying: boolean): string =>
  open && paying ? open : asked;
// What those wallets were priced with, as the newest bag says it: an Adyen session is priced once,
// so the wallets are drawn again, on a new session, when their checkout's lines or total change.
// Nothing while the newest bag is another checkout's, or theirs is paying, paid or closed: the
// last price stands, and a payment under way is never torn down.
export function expressPrice(feed: Widget[], checkoutId: string): string | undefined {
  const open = deliveryCheckout(feed);
  if (open?.id !== checkoutId) return undefined;
  return JSON.stringify([open.total, siteBagOf(feed)?.lines ?? []]);
}

// The bag the panel restored can be older than its checkout: a delivery chosen on the checkout's
// page reloads that page, and the panel with it. The first time a checkout's wallets are asked
// for after a load the panel reads the checkout again, once, so the bag and the wallets carry the
// store's price; later asks, which each fresh bag makes, read nothing.
export function firstExpressAsk(read: Set<string>, checkoutId: string): boolean {
  if (read.has(checkoutId)) return false;
  read.add(checkoutId);
  return true;
}

export const sameLines = (a: BagLine[], b: BagLine[]) =>
  a.length === b.length &&
  a.every((l, i) => l.variantId === b[i]?.variantId && l.quantity === b[i]?.quantity);

// The sizes a widget may ask for: never a zero-height frame, never one taller than the panel.
export const clampHeight = (height: unknown) =>
  typeof height === "number" && Number.isFinite(height)
    ? Math.min(900, Math.max(120, Math.ceil(height)))
    : undefined;

// The store's own pages only, as a path the panel's router can open in place.
export function storePath(url: unknown, origins: string[]): string | undefined {
  if (typeof url !== "string") return undefined;
  try {
    const parsed = new URL(url);
    // A path the parser collapsed to "//" would leave the store once the router reads it.
    if (!origins.includes(parsed.origin) || parsed.pathname.startsWith("//")) return undefined;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return undefined;
  }
}

// Chromium refuses an opaque-origin frame's requests to a loopback store, so the host hands the
// widget the store's own pictures as data URLs. `load` gets a path on this page's origin; a picture
// it cannot load, or one past the cap, keeps its address. The cap holds a whole collection the
// shopper loaded with "Show more" (a picture per variant), which a reload feeds in one piece.
const ART = /^\/api\/art\/[\w-]+\.svg$/;
export const MAX_INLINE_IMAGES = 512;
export async function inlineImages(
  data: unknown,
  storeOrigin: string,
  load: (path: string) => Promise<string | undefined>,
): Promise<unknown> {
  const found = new Map<string, string>();
  const visit = (v: unknown) => {
    if (typeof v === "string") {
      const path = v.startsWith(`${storeOrigin}/`) ? v.slice(storeOrigin.length) : "";
      if (ART.test(path) && found.size < MAX_INLINE_IMAGES) found.set(v, path);
    } else if (Array.isArray(v)) v.forEach(visit);
    else if (record(v)) Object.values(v).forEach(visit);
  };
  visit(data);
  if (!found.size) return data;
  const loaded = new Map<string, string>();
  await Promise.all(
    [...found].map(async ([url, path]) => {
      const inline = await load(path).catch(() => undefined);
      if (inline) loaded.set(url, inline);
    }),
  );
  const swap = (v: unknown): unknown => {
    if (typeof v === "string") return loaded.get(v) ?? v;
    if (Array.isArray(v)) return v.map(swap);
    if (record(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swap(x)]));
    return v;
  };
  return swap(data);
}

// Light Markdown (the agent's prompt asks for it) as data, drawn by React: no HTML is ever parsed.
// `at` is where a piece starts in the text (or its line), a stable key for React.
export type Inline =
  | { kind: "text" | "strong" | "em" | "code"; text: string; at: number }
  | { kind: "link"; text: string; href: string; at: number };
export type Item = { at: number; inline: Inline[] };
export type Block =
  | { kind: "p"; at: number; inline: Inline[] }
  | { kind: "h"; at: number; inline: Inline[] }
  | { kind: "ul" | "ol"; at: number; items: Item[] };

// A link opens in place only to a page open_page may open (spec invariant 21): another site, a
// protocol-relative "//" or "/\", dot segments that collapse into one, the owner's pages, a query
// the list does not name and any other scheme stay plain text.
export const linkPath = (href: string, origin: string) => openablePage(href, origin);

const INLINE =
  /`([^`\n]+)`|\[([^\]\n]+)\]\(\s*<?([^)\s>]+)>?\s*\)|\*\*([^*\n]+)\*\*|(?<![\w*])\*([^*\n]+)\*(?![\w*])|(?<!\w)_([^_\n]+)_(?!\w)|(https?:\/\/[^\s<>()]*[^\s<>().,;:!?'"])/g;

export function inlines(text: string, origin: string): Inline[] {
  const out: Inline[] = [];
  const link = (label: string, href: string, at: number): Inline => {
    const path = linkPath(href, origin);
    return path ? { kind: "link", text: label, href: path, at } : { kind: "text", text: label, at };
  };
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    const at = m.index;
    if (at > last) out.push({ kind: "text", text: text.slice(last, at), at: last });
    if (m[1] !== undefined) out.push({ kind: "code", text: m[1], at });
    else if (m[2] !== undefined && m[3] !== undefined) out.push(link(m[2], m[3], at));
    else if (m[4] !== undefined) out.push({ kind: "strong", text: m[4], at });
    else if (m[5] !== undefined || m[6] !== undefined)
      out.push({ kind: "em", text: m[5] ?? m[6] ?? "", at });
    else if (m[7] !== undefined) out.push(link(m[7], m[7], at));
    last = at + m[0].length;
  }
  if (last < text.length) out.push({ kind: "text", text: text.slice(last), at: last });
  return out;
}

export function blocks(text: string, origin: string): Block[] {
  const out: Block[] = [];
  let paragraph: { at: number; lines: string[] } | undefined;
  let list: { kind: "ul" | "ol"; at: number; items: Item[] } | undefined;
  const flushParagraph = () => {
    if (paragraph)
      out.push({
        kind: "p",
        at: paragraph.at,
        inline: inlines(paragraph.lines.join("\n"), origin),
      });
    paragraph = undefined;
  };
  const flushList = () => {
    if (list) out.push(list);
    list = undefined;
  };
  text
    .replace(/\r\n/g, "\n")
    .split("\n")
    .forEach((line, at) => {
      const bullet = /^\s*[-*•]\s+(.*)$/.exec(line);
      const numbered = /^\s*\d{1,3}[.)]\s+(.*)$/.exec(line);
      const heading = /^\s*#{1,6}\s+(.*)$/.exec(line);
      const item = bullet ?? numbered;
      if (item) {
        flushParagraph();
        const kind = bullet ? "ul" : "ol";
        if (list && list.kind !== kind) flushList();
        list ??= { kind, at, items: [] };
        list.items.push({ at, inline: inlines(item[1] ?? "", origin) });
      } else if (heading) {
        flushParagraph();
        flushList();
        out.push({ kind: "h", at, inline: inlines(heading[1] ?? "", origin) });
      } else if (!line.trim()) {
        flushParagraph();
        flushList();
      } else {
        flushList();
        paragraph ??= { at, lines: [] };
        paragraph.lines.push(line);
      }
    });
  flushParagraph();
  flushList();
  return out;
}

export const HOST_PROTOCOL = "2026-01-26";
export type ToolAnswer = { result?: unknown; error?: string };
export type HostDeps = {
  // `shown`: the total the widget drew beside the Pay button that was tapped.
  call(name: string, args: Json, shown?: unknown): Promise<ToolAnswer>;
  open(url: unknown): boolean;
  theme(): "light" | "dark";
  resize(height: number): void;
  initialized(): void;
  // The shopper's state for the checkout card; absent, the widget keeps its links.
  velune?(): VeluneContext | undefined;
};

const failure = (id: unknown, code: number, message: string) => ({
  jsonrpc: "2.0",
  id,
  error: { code, message },
});

// One message from the widget frame: the JSON-RPC answer to post back, or undefined for a
// notification. Only the requests the panel host offers are answered with a result.
export async function hostReply(message: unknown, deps: HostDeps): Promise<Json | undefined> {
  if (!record(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string")
    return undefined;
  const params = record(message.params) ? message.params : {};
  const { id } = message;
  const isRequest = typeof id === "number" || typeof id === "string";
  switch (message.method) {
    case "ui/notifications/initialized":
      deps.initialized();
      return undefined;
    case "ui/notifications/size-changed": {
      const height = clampHeight(params.height);
      if (height) deps.resize(height);
      return undefined;
    }
  }
  if (!isRequest) return undefined;
  const ok = (result: Json) => ({ jsonrpc: "2.0", id, result });
  switch (message.method) {
    case "ui/initialize": {
      const velune = deps.velune?.();
      return ok({
        protocolVersion: HOST_PROTOCOL,
        hostInfo: { name: "atelier-velune-ask", version: "1.0.0" },
        hostCapabilities: { openLinks: {}, serverTools: {} },
        // veluneHost: the widget runs in the store's own panel, so Pay asks for the email here.
        hostContext: {
          theme: deps.theme(),
          displayMode: "inline",
          platform: "web",
          veluneHost: true,
          ...(velune ? { velune } : {}),
        },
      });
    }
    case "tools/call": {
      const name = params.name;
      if (typeof name !== "string") return failure(id, -32602, "A tool name is needed.");
      const args = record(params.arguments) ? params.arguments : {};
      const shown = record(params._meta) ? params._meta[SHOWN_META] : undefined;
      const answer = await deps.call(name, args, ...(shown === undefined ? [] : [shown]));
      if (record(answer.result)) return ok(answer.result);
      return failure(id, -32000, answer.error ?? "The store could not do that.");
    }
    // ui/message is not offered: a widget never writes to the agent (spec invariant 17).
    case "ui/open-link":
      return deps.open(params.url) ? ok({}) : failure(id, -32000, "Only the store's pages open.");
    case "ui/update-model-context":
      // The agent reads the bag through get_cart; a widget's summary is not needed.
      return ok({});
    default:
      return failure(id, -32601, "Not offered by this host.");
  }
}

// The voice call's data channel: captions and the call's start and end, nothing else is read.
export type VoiceEvent =
  | { kind: "started" }
  | { kind: "caption"; who: "you" | "assistant"; delta: string }
  | { kind: "closed"; reason?: string };

export function voiceEvent(raw: unknown): VoiceEvent | undefined {
  let event: unknown;
  try {
    event = JSON.parse(String(raw));
  } catch {
    return undefined;
  }
  if (!record(event) || typeof event.type !== "string") return undefined;
  if (event.type === "session.started") return { kind: "started" };
  if (event.type === "session.closed")
    return { kind: "closed", reason: typeof event.reason === "string" ? event.reason : undefined };
  if (typeof event.delta !== "string") return undefined;
  if (event.type === "session.input_transcript.delta")
    return { kind: "caption", who: "you", delta: event.delta };
  if (event.type === "session.output_transcript.delta")
    return { kind: "caption", who: "assistant", delta: event.delta };
  return undefined;
}

export type MicrophonePermission = "granted" | "denied" | "prompt" | undefined;

// Why the microphone did not start, in words the shopper can act on. Each getUserMedia error
// name is one cause; "blocked for this site" is said only when the browser reports the site's
// permission as denied, so a system setting or a missing or busy microphone is never sent to the
// site's settings. `capable` is false where the page has no microphone API at all (an insecure
// page or an in-app browser).
export function microphoneProblem(
  error: string | undefined,
  permission: MicrophonePermission,
  capable: boolean,
): string {
  if (!capable)
    return "This browser gives the page no microphone. Open the store in Safari, Chrome, Firefox or Edge, then try again.";
  switch (error) {
    case "NotAllowedError":
    case "SecurityError":
      if (permission === "denied")
        return "The microphone is blocked for this site. Allow it in the site's settings in your browser, then try again.";
      if (permission === "granted")
        return "Your system keeps the browser from the microphone. Allow the browser in the system's privacy settings, then try again.";
      return "The microphone was not allowed. Try again and allow it when the browser asks; if it does not ask, allow the browser in the system's privacy settings.";
    case "NotFoundError":
    case "OverconstrainedError":
      return "No microphone was found. Connect one, then try again.";
    case "NotReadableError":
    case "AbortError":
      return "The microphone could not start; another app may be using it. Close that app, then try again.";
    default:
      return "The microphone could not start. Check the browser's and the system's microphone settings, then try again.";
  }
}

export type Caption = { who: "you" | "assistant"; text: string };
const CAPTION_MAX = 180;

// One line per speaker turn: a delta from the same speaker extends it, the other speaker starts anew.
export function nextCaption(previous: Caption | undefined, who: Caption["who"], delta: string) {
  const text = previous?.who === who ? previous.text + delta : delta.trimStart();
  return { who, text: text.length > CAPTION_MAX ? `…${text.slice(-CAPTION_MAX)}` : text };
}

export const clockText = (seconds: number) => {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

// The panel is closed, open, or minimised to a bar that keeps the answer, the voice call and the
// widget running (spec Panel).
export type PanelState = "closed" | "open" | "minimised";

// The site header's Ask button never stops anything: it opens a closed or minimised panel and
// minimises an open one.
export const launcherNext = (state: PanelState): PanelState =>
  state === "open" ? "minimised" : "open";

// After the agent opens a page, the panel steps aside below 1024 px so the page shows; from 1024
// px it is docked beside the page and stays.
export const afterPage = (state: PanelState, docks: boolean): PanelState =>
  state === "open" && !docks ? "minimised" : state;

// Below 1024 px a product or checkout page the shopper opens shows whole: the sheet steps aside
// to its minimised pill. From 1024 px the rail sits beside the page and stays open.
export const afterNavigation = (state: PanelState, docks: boolean, path: string): PanelState =>
  state === "open" && !docks && /^\/(products|checkout)\//.test(path) ? "minimised" : state;

// The panel's `data-sheet` (globals.css). A minimised panel is a bar even when it was made bigger
// before: an open or wide sheet holds the page still on a phone, a bar never does.
export const sheetOf = (state: PanelState, wide: boolean): "open" | "wide" | "minimised" =>
  state === "minimised" ? "minimised" : wide ? "wide" : "open";

// Cmd+K or Ctrl+K: a closed or minimised panel opens on the composer; an open one takes the
// composer's focus first, and minimises when the composer already had it.
export function shortcutNext(
  state: PanelState,
  composerFocused: boolean,
): { state: PanelState; focus: boolean } {
  if (state !== "open") return { state: "open", focus: true };
  return composerFocused ? { state: "minimised", focus: false } : { state: "open", focus: true };
}

// What the page is, in the panel's header, and the questions worth one tap there; the shop's
// third question follows the season.
export function pageHelp(
  path: string,
  season: SeasonId = seasonFor().id,
): { context: string; chips: string[] } {
  if (path.startsWith("/products/"))
    return {
      context: "Here to help with this piece",
      chips: ["Does it run true to size?", "What goes with it?", "Show me the other colours"],
    };
  if (path.startsWith("/checkout/"))
    return {
      context: "Questions on delivery or payment?",
      chips: ["Which delivery is fastest?", "Can I return it?", "Is the payment real?"],
    };
  if (path === "/cart")
    return {
      context: "Let's finish your bag",
      chips: ["What goes with my bag?", "How far from free delivery?", "Check out my bag"],
    };
  if (path === "/shop")
    return {
      context: "Ask for a style, a size or a budget",
      chips: ["What's new?", "A gift under €100", SEASON_EDITS[season].chip],
    };
  return {
    context: "Stylist & shop assistant",
    chips: [
      "Show me the collection",
      "What goes with the wide-leg wool trousers?",
      "Find me a gift for a weekend away",
    ],
  };
}

export const savedState = (value: string | null): PanelState =>
  value === "1" ? "open" : value === "min" ? "minimised" : "closed";

// The start of the last answer, as plain words for the minimised bar.
export function preview(messages: AskMessage[]): string | undefined {
  const last = messages.filter((m) => m.role === "assistant").at(-1);
  if (!last) return undefined;
  return last.text
    .replace(/\[([^\]\n]+)\]\([^)\n]*\)/g, "$1")
    .replace(/[*_`#>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
}

export type ListSize = { scrollHeight: number; clientHeight: number };
export type ListScroll = ListSize & { scrollTop: number };

// Whether a reader at the end of the conversation is still there after a scroll event. A scroll
// that comes with a change of size (a widget's frame taking its height, the keyboard) is the
// layout's, fired before the list follows the new end, and leaves the reader where they were.
export function stillAtEnd(box: ListScroll, wasAtEnd: boolean, before: ListSize): boolean {
  const near = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
  const resized =
    box.scrollHeight !== before.scrollHeight || box.clientHeight !== before.clientHeight;
  return near || (resized && wasAtEnd);
}
