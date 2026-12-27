// Spec: knowledge/operations/build-and-test.md
// The Personal Shopper's panel and its widget as built, on doubles of /api/ask: no model and no
// Adyen call. The widget's frame itself (`/api/ask/widget-frame`) is the store's own.
import { expect, type Page, type Route } from "@playwright/test";

type Json = Record<string, unknown>;
type Shown = { id: string; total: number; currency: string };

const CHECKOUT = "chk_e2e_shown";
const SOCKS = "velune-rib-socks-oat-one-size";
const BAG_URI = "ui://widget/cart-checkout-v2.html";
const COLLECTION_URI = "ui://widget/product-carousel-v2.html";

/** An open checkout a connected shopper can pay with a saved card, at this total. */
const bagAt = (total: number, quantity = 1): Json => ({
  ucp: { capabilities: { "dev.ucp.shopping.checkout": [] } },
  id: CHECKOUT,
  status: "ready_for_complete",
  currency: "EUR",
  line_items: [
    {
      id: "line_1",
      item: { id: SOCKS, title: "Rib socks", price: 1200 },
      quantity,
      totals: [{ type: "total", amount: 1200 * quantity }],
    },
  ],
  totals: [
    { type: "subtotal", amount: 1200 * quantity },
    { type: "fulfillment", amount: total - 1200 * quantity },
    { type: "total", amount: total },
  ],
  payment: {
    instruments: [
      { id: "card_e2e", handler_id: "saved_card", display: { brand: "visa", last_digits: "1111" } },
    ],
  },
});

const collection: Json = {
  ucp: { capabilities: { "dev.ucp.shopping.catalog.search": [] } },
  products: [
    {
      id: "velune-rib-socks",
      title: "Rib socks",
      variants: [{ id: SOCKS, title: "Rib socks", price: { amount: 1200, currency: "EUR" } }],
    },
  ],
};

export const widgets = {
  bag: (total: number, quantity?: number) => ({
    resourceUri: BAG_URI,
    structuredContent: bagAt(total, quantity),
  }),
  collection: { resourceUri: COLLECTION_URI, structuredContent: collection },
};

export type Reply = { text: string; widgets?: Json[] };

/** The conversation's doubles, set before the page loads. `sent` holds the total each typed message
 * named, `facts` the one each `/voice/facts` named (undefined: none). */
export async function doubleAsk(page: Page) {
  const messages: Json[] = [];
  const sent: (number | undefined)[] = [];
  const facts: (number | undefined)[] = [];
  let reply: Reply = { text: "Ok" };
  let tapped: Json | undefined;
  let clock = Date.now() - 60_000;
  const say = (role: string, text: string, shownWidgets: Json[] = []) => {
    clock += 1;
    messages.push({ role, text, widgets: shownWidgets, at: clock });
  };
  const totalOf = (route: Route) => {
    const body = route.request().postDataJSON() as { shown?: Shown };
    return body.shown?.id === CHECKOUT ? body.shown.total : undefined;
  };

  await page.route("**/api/ask/session", (route) =>
    route.fulfill({
      json: {
        available: true,
        state: "active",
        mode: "normal",
        endsAt: Date.now() + 1_800_000,
        signedIn: true,
        connected: true,
        cardCount: 1,
        grant: { id: "grant_e2e", spendLimit: 50_000, spent: 0, remaining: 50_000 },
        voice: { available: true, unlocked: true },
        messages,
      },
    }),
  );
  await page.route("**/api/ask/messages", (route) => {
    sent.push(totalOf(route));
    say("shopper", (route.request().postDataJSON() as { text: string }).text);
    say("assistant", reply.text, reply.widgets);
    const final = {
      text: reply.text,
      widgets: reply.widgets ?? [],
      mode: "normal",
      endsAt: Date.now() + 1_800_000,
    };
    return route.fulfill({
      contentType: "text/event-stream",
      body: `event: final\ndata: ${JSON.stringify(final)}\n\n`,
    });
  });
  await page.route("**/api/ask/widget", (route) =>
    route.fulfill({ json: { result: { structuredContent: tapped } } }),
  );
  await page.route("**/api/ask/voice/facts", (route) => {
    facts.push(totalOf(route));
    return route.fulfill({ json: { ok: true } });
  });
  // A call that keeps connecting is a call to the panel, with no microphone and no connection.
  await page.addInitScript(() => {
    if (navigator.mediaDevices)
      navigator.mediaDevices.getUserMedia = () => new Promise<MediaStream>(() => {});
  });

  // What the widget tells the panel it has seen in view, as the panel receives it.
  await page.addInitScript(() => {
    const told: unknown[] = [];
    Object.assign(window, { e2eTold: told });
    window.addEventListener("message", ({ data }) => {
      if (data?.method === "velune/notifications/total-in-view") told.push(data.params?.total);
    });
  });
  const told = () => page.evaluate(() => (window as unknown as { e2eTold: number[] }).e2eTold);

  const panel = page.locator("#ask-panel");
  const frame = panel.frameLocator("iframe");
  const total = frame.locator(".totals .row.strong dd");
  const euros = (amount: number) => `€${(amount / 100).toFixed(2)}`;

  return {
    sent,
    facts,
    frame,
    /** The next tap in the widget is answered with this checkout. */
    answerTap: (amount: number, quantity: number) => {
      tapped = bagAt(amount, quantity);
    },
    /** What an earlier or a voiced turn left in the conversation, read at the panel's next look. */
    hear: ({ text, widgets: shown }: Reply) => say("assistant", text, shown),
    /** Typed and sent, then answered: the answer's text shows in the panel, or on its bar. */
    say: async (text: string, answer: Reply) => {
      reply = answer;
      await panel.getByLabel("Message your Personal Shopper").fill(text);
      await panel.getByRole("button", { name: "Send" }).click();
      await expect(panel.getByText(answer.text).filter({ visible: true })).toBeVisible();
    },
    open: async () => {
      await page.getByRole("button", { name: "Open the conversation" }).click();
      await expect(panel).toHaveAttribute("data-sheet", "open");
    },
    minimise: async () => {
      await panel.getByRole("button", { name: "Minimise your Personal Shopper" }).click();
      await expect(panel).toHaveAttribute("data-sheet", "minimised");
    },
    call: () => panel.getByRole("button", { name: "Talk with your Personal Shopper" }).click(),
    /** The widget drew this total, whether or not the shopper can see it. */
    drawn: (amount: number) => expect(total).toHaveText(euros(amount)),
    /** Every total the widget said was in view, in order. */
    told,
    /** The Total row is in view with this amount, and the panel heard it. */
    inView: async (amount: number) => {
      await expect(total).toHaveText(euros(amount));
      await expect(total).toBeInViewport({ ratio: 0.9 });
      await expect.poll(async () => (await told()).at(-1)).toBe(amount);
    },
  };
}
