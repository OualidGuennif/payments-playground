// The Docs render on the server with every step as text, and Try it reaches only this origin's
// public documents and MCP tools/list.
// Spec: knowledge/components/adyen-agentic-commerce.md
import { afterEach, describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import DocPage from "../../app/docs/[topic]/page";
import Docs from "../../app/docs/page";
import { logFilters } from "../../server/back-office/back-office";
import { PLUGIN_ZIP_PATH, WEBMCP_PREFERENCE } from "../../server/mcp/widgets";
import { paymentHandler } from "../../server/ucp/ucp";
import { COMPARED, DOCS, MOVED, OVERVIEW_INTRO, PUBLIC_DOCUMENTS, type Step } from "./content";
import { send } from "./TryIt";

// What a reader sees: no tags, entities decoded, backticks gone the way Rich renders them.
const visible = (html: string) =>
  html
    .replace(/<[^>]+>/g, "")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
const plain = (text: string) => text.replaceAll("`", "");

function expectSteps(html: string, steps: Step[]) {
  const text = visible(html);
  for (const step of steps) {
    expect(text).toContain(step.label);
    expect(text).toContain(plain(step.text));
  }
  // The diagram draws each step once, numbered, and its text list holds each step once more.
  expect(html.match(/<li>/g)?.length ?? 0).toBeGreaterThanOrEqual(steps.length);
}

const page = async (topic: string) =>
  renderToStaticMarkup(await DocPage({ params: Promise.resolve({ topic }) }));

describe("Docs", () => {
  test("the Docs are the five flows, in the order a reader meets them, and nothing else", () => {
    expect(DOCS.map((d) => d.slug)).toEqual(["store", "lune", "webmcp", "mcp", "poppy"]);
  });

  test("the overview is its title, one sentence, the comparison and the endpoints", () => {
    const html = renderToStaticMarkup(Docs());
    const text = visible(html);
    expect(text).toContain("The 5 journeys");
    expect(text).toContain(OVERVIEW_INTRO);
    expect(COMPARED.map(([, label]) => label)).toEqual(["Driver", "Sign-in", "Payment"]);
    for (const doc of DOCS) {
      expect(html).toContain(`href="/docs/${doc.slug}"`);
      expect(text).toContain(doc.title);
      expect(text).toContain(plain(doc.short));
      for (const [key] of COMPARED) expect(text).toContain(plain(doc.compare[key]));
    }
    expect(text).toContain("Endpoints");
    // Nothing else: no diagram, glossary, demo tour, second list of the pages or boxed prose.
    expect(html).not.toContain("<svg");
    expect(html.match(/<h2/g)?.length).toBe(DOCS.length + 1);
    for (const gone of ["Words you will meet", "ten-minute demo", "In plain words", "side by side"])
      expect(text).not.toContain(gone);
  });

  test("a title is a name of at most four words", () => {
    const words = (title: string) => title.trim().split(/\s+/).length;
    for (const doc of DOCS) {
      expect(words(doc.title)).toBeLessThanOrEqual(4);
      for (const note of doc.notes) expect(words(note.title)).toBeLessThanOrEqual(4);
      for (const [, label] of COMPARED) expect(words(label)).toBeLessThanOrEqual(4);
    }
  });

  test("an earlier page's address goes to the page that took its subject", async () => {
    expect(MOVED).toEqual({ ucp: "mcp", "code-mode": "mcp", chatgpt: "mcp", adyen: "store" });
    for (const [from, to] of Object.entries(MOVED)) {
      expect(DOCS.some((d) => d.slug === to)).toBe(true);
      let digest = "";
      try {
        await page(from);
      } catch (error) {
        digest = String((error as { digest?: unknown }).digest);
      }
      expect(digest).toContain("NEXT_REDIRECT");
      expect(digest).toContain(`;/docs/${to};`);
    }
  });

  test("no page offers the plugin ZIP", async () => {
    const pages = [renderToStaticMarkup(Docs())];
    for (const doc of DOCS) pages.push(await page(doc.slug));
    for (const html of pages) {
      expect(html).not.toContain(PLUGIN_ZIP_PATH);
      expect(html.toLowerCase()).not.toContain(".zip");
      expect(html).not.toContain("download");
    }
  });

  test("the saved card handler's spec is a note of the MCP page, beside the retired handler's", async () => {
    expect(paymentHandler().spec.endsWith("/docs/mcp#saved-card-handler")).toBe(true);
    const html = await page("mcp");
    expect(html).toContain('id="saved-card-handler"');
    expect(html).toContain('id="network-token-handler"');
    const text = visible(html);
    expect(text).toContain("network_token_retired");
    // Code Mode lives on this page: its two tools, its box, and that no payment runs inside.
    expect(html).toContain('id="code-mode"');
    for (const word of ["/mcp/code", "search", "execute", "QuickJS"]) expect(text).toContain(word);
    expect(text).toContain("complete_checkout is refused inside it");
  });

  test("the WebMCP page tells a browser agent's use case with one capture, described", async () => {
    const html = await page("webmcp");
    expect(html).toContain('id="use-case"');
    expect(html.match(/<img /g)?.length).toBe(1);
    expect(html).toMatch(/<img [^>]*alt="[^"]{40,}"/);
    expect(html).toContain("<figcaption");
    // No other page shows a picture.
    for (const doc of DOCS)
      if (doc.slug !== "webmcp") expect(await page(doc.slug)).not.toContain("<img");
  });

  test("the Poppy page says who uses it here today", async () => {
    const html = await page("poppy");
    expect(html).toContain('id="today"');
    const text = visible(html);
    for (const word of ["Lune", "/mcp/code", "ChatGPT"]) expect(text).toContain(word);
  });

  test("every topic page renders on the server with all its steps as text", async () => {
    for (const doc of DOCS) {
      const html = renderToStaticMarkup(
        await DocPage({ params: Promise.resolve({ topic: doc.slug }) }),
      );
      expectSteps(html, doc.steps);
      expect(html).toContain("<svg");
      for (const channel of doc.channels)
        expect(html).toContain(`/back-office?tab=log&amp;channel=${channel}`);
    }
  });

  test("the WebMCP page says when the tools register, how to check, and the agents' sentence", async () => {
    const html = renderToStaticMarkup(
      await DocPage({ params: Promise.resolve({ topic: "webmcp" }) }),
    );
    const text = visible(html);
    // Word for word what the MCP servers and the plugin's skill say (src/server/mcp/widgets.ts).
    expect(text).toContain(WEBMCP_PREFERENCE);
    expect(text).toContain("await document.modelContext.getTools()");
    expect(text).toContain("with no click");
    for (const tool of [
      "search_catalog",
      "view_cart",
      "add_to_cart",
      "update_cart_item",
      "start_checkout",
      "start_sign_in",
      "start_sign_up",
      "resolve_cart",
      "begin_checkout",
      "prepare_payment",
      "get_checkout_status",
    ])
      expect(text).toContain(tool);
    expect(text).toContain("Register 17 tools");
    // The signal an agent gets when an action needs the account, and that no tool takes a secret.
    expect(text).toContain('next_action: "start_sign_in"');
    expect(text).toContain("no tool takes a password, a code or a cookie");
    // Since the checkout runs in the conversation, only the payment stays out of every tool.
    expect(text).toContain("The payment is no tool's");
    expect(text).toContain("none of them pays, and none takes a password or a card");
  });

  test("every page says its introduction before the diagram and its summary after, once", async () => {
    for (const doc of DOCS) {
      const html = await page(doc.slug);
      const text = visible(html);
      expect(text).toContain(plain(doc.intro));
      expect(doc.summary.length).toBeGreaterThan(1);
      expect(doc.summary.length).toBeLessThan(4);
      for (const line of doc.summary) expect(text).toContain(plain(line));
      const diagram = html.indexOf("<svg");
      expect(html.indexOf(">Summary<")).toBeGreaterThan(diagram);
      expect(html.indexOf("<h1")).toBeLessThan(diagram);
      // One statement of each thing: no second box that says the page again.
      expect(text).not.toContain("In plain words");
      expect(text).not.toContain("What to remember");
    }
  });

  test("the pages use no dashes as punctuation", () => {
    const all = [
      OVERVIEW_INTRO,
      ...DOCS.flatMap((d) => [
        d.short,
        d.intro,
        ...d.summary,
        ...Object.values(d.compare),
        ...d.steps.map((s) => s.text),
        ...d.notes.flatMap((n) => [n.title, ...n.body]),
      ]),
    ];
    for (const line of all) expect(line).not.toMatch(/[\u2013\u2014]| -- /);
  });

  // The Docs describe the store; the person who runs it is never their subject.
  test("no page names the store's owner", async () => {
    expect(renderToStaticMarkup(Docs())).not.toMatch(/\bowner\b/i);
    for (const doc of DOCS) expect(await page(doc.slug)).not.toMatch(/\bowner\b/i);
  });

  test("every step joins two different actors of its diagram", () => {
    for (const { actors, steps } of DOCS) {
      const ids = actors.map((a) => a.id);
      for (const s of steps) {
        expect(ids).toContain(s.from);
        expect(ids).toContain(s.to);
        expect(s.from).not.toBe(s.to);
      }
    }
  });

  test("every Back Office log link a page offers is a channel the Log filters by", () => {
    for (const doc of DOCS)
      for (const channel of doc.channels) expect(logFilters({ channel }).channel).toBe(channel);
  });

  test("Try it asks only for this origin's public documents or MCP tools/list", () => {
    for (const request of DOCS.flatMap((d) => d.tries)) {
      expect(request.path.startsWith("/")).toBe(true);
      expect(request.path.startsWith("//")).toBe(false);
      if (request.method === "GET")
        expect(PUBLIC_DOCUMENTS as readonly string[]).toContain(request.path);
      else {
        expect(request.method).toBe("POST");
        expect(request.path).toBe("/mcp");
        expect(request.body).toEqual({ method: "tools/list" });
      }
    }
  });
});

describe("Try it requests", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  test("go to a relative URL without cookies, and a POST carries only tools/list", async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      seen.push({ url, init });
      return new Response("{}");
    }) as typeof fetch;
    for (const request of DOCS.flatMap((d) => d.tries)) await send(request);
    expect(seen.length).toBeGreaterThan(0);
    for (const { url, init } of seen) {
      expect(url.startsWith("/")).toBe(true);
      expect(init.credentials).toBe("omit");
      if (init.method === "POST")
        expect(JSON.parse(String(init.body))).toEqual({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/list",
        });
      else expect(init.body).toBeUndefined();
    }
  });
});
