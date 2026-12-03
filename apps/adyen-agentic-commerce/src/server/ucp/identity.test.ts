// UCP identity linking: the profile's hard gate, 401 identity_required and 403 insufficient_scope
// with UCP bodies and Bearer challenges, UCP scope names next to the legacy ones, and UCP's
// search filters.
// Spec: knowledge/components/adyen-agentic-commerce.md
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { handle } from "../api";
import { PRODUCTS, productById } from "../catalog/catalog";
import { cardAlias } from "../commerce/commerce";
import { put } from "../core/db";
import { ADVERTISED_SCOPES, grants } from "../oauth/oauth";
import { freshStore, MCP, ORIGIN, randomIp, TestAgent } from "../testing/agent";
import { ucpAgent } from "../testing/platform";
import { HARD_GATES } from "./ucp";

const SOCKS = "velune-rib-socks-oat-one-size";
const ALIAS = cardAlias("TEST_STORED_VISA_1111");
const CART = "dev.ucp.shopping.cart:manage";
const CHECKOUT = "dev.ucp.shopping.checkout:manage";
const ORDERS = "dev.ucp.shopping.order:read";
const UCP_NAMES = [CART, CHECKOUT, "ucp:pay", ORDERS, "profile"];
// UCP 2026-08-25 identity_linking.json, $defs.scope_token.
const SCOPE_TOKEN =
  /^[a-z](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9_-]*[a-z0-9_])?)+:[a-z][a-z0-9_]*$/;

let agent: TestAgent;

beforeAll(async () => {
  agent = await TestAgent.start("Identity agent");
});
afterAll(() => agent.stop());
beforeEach(() => {
  freshStore();
  agent.accessToken = "";
  agent.ip = randomIp();
});

function rest(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  return handle(
    new Request(`${ORIGIN}/ucp/v1${path}`, {
      method,
      headers: {
        "content-type": "application/json",
        "ucp-agent": ucpAgent(),
        "request-id": crypto.randomUUID(),
        "x-forwarded-for": randomIp(),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
}

const bearer = (token = agent.accessToken) => ({ authorization: `Bearer ${token}` });
const mutation = (headers: Record<string, string> = {}) => ({
  "idempotency-key": crypto.randomUUID(),
  ...headers,
});
const lines = (...ids: string[]) => ids.map((id) => ({ item: { id }, quantity: 1 }));
const codes = (body: { messages?: { code: string }[] }) => (body.messages ?? []).map((m) => m.code);

// A paid order placed by `agent` over MCP; the token must allow checkout and pay.
async function placeOrder() {
  const { content: created } = await agent.tool("create_checkout", {
    meta: { "idempotency-key": crypto.randomUUID() },
    checkout: { line_items: lines(SOCKS) },
  });
  const { content } = await agent.tool("complete_checkout", {
    meta: { "idempotency-key": crypto.randomUUID() },
    id: created.id,
    checkout: { payment: { instruments: [{ id: ALIAS, handler_id: "saved_card", type: "card" }] } },
  });
  expect(content.status).toBe("completed");
  return content.order.id as string;
}

describe("discovery", () => {
  test("the profile lists identity linking with only the hard gate, as a UCP scope token", async () => {
    const profile = await (await handle(new Request(`${ORIGIN}/.well-known/ucp`))).json();
    const [linking] = profile.ucp.capabilities["dev.ucp.common.identity_linking"];
    expect(linking.spec).toEndWith("/specification/common/identity-linking/");
    expect(linking.schema).toEndWith("/schemas/common/identity_linking.json");
    const scopes = Object.keys(linking.config.scopes);
    expect(scopes).toEqual([...HARD_GATES]);
    for (const scope of scopes) {
      expect(scope).toMatch(SCOPE_TOKEN);
      expect(linking.config.scopes[scope].description.plain.length).toBeGreaterThan(0);
    }
    for (const [name, [entry]] of Object.entries<{ spec: string }[]>(
      profile.ucp.capabilities,
    ).filter(([name]) => name.startsWith("dev.ucp.shopping."))) {
      expect(`${name} ${entry!.spec}`).toContain("/specification/shopping/");
    }
  });

  test("the OAuth metadata offers the UCP names, the hard gate among them, and no legacy name", async () => {
    const metadata = await (
      await handle(new Request(`${ORIGIN}/.well-known/oauth-authorization-server`))
    ).json();
    expect(metadata.scopes_supported).toEqual(ADVERTISED_SCOPES);
    expect(metadata.scopes_supported).toEqual(expect.arrayContaining([...HARD_GATES]));
    expect(metadata.scopes_supported).not.toContain("ucp:checkout");
    expect(metadata.scopes_supported).not.toContain("ucp:orders");
    for (const scope of metadata.scopes_supported.filter((s: string) => s.startsWith("dev.")))
      expect(scope).toMatch(SCOPE_TOKEN);
  });
});

describe("401 and 403", () => {
  test("an order without a token is 401 identity_required, challenged without an error", async () => {
    const response = await rest("GET", "/orders/ord_anything");
    expect(response.status).toBe(401);
    const body = await response.json();
    expect(Object.keys(body).sort()).toEqual(["messages", "ucp"]);
    expect(body.ucp.status).toBe("error");
    expect(codes(body)).toEqual(["identity_required"]);
    const challenge = response.headers.get("www-authenticate")!;
    expect(challenge).toStartWith(`Bearer realm="${ORIGIN}"`);
    expect(challenge).toContain(
      `resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource"`,
    );
    expect(challenge).not.toContain("error=");
  });

  test("an invalid token on REST is 401 identity_required with error=invalid_token", async () => {
    const response = await rest("POST", "/catalog/search", { query: "" }, bearer("at_forged"));
    expect(response.status).toBe(401);
    expect(codes(await response.json())).toEqual(["identity_required"]);
    const challenge = response.headers.get("www-authenticate")!;
    expect(challenge).toContain(`realm="${ORIGIN}"`);
    expect(challenge).toContain('error="invalid_token"');
  });

  test("on /mcp an invalid token is 401 with the realm and a JSON-RPC error -32000", async () => {
    const response = await agent.mcp("tools/list", {}, { token: "at_forged" });
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe(-32000);
    expect(response.body.error.data.code).toBe("identity_required");
    expect(response.headers.get("www-authenticate")).toContain(`realm="${ORIGIN}"`);
    expect(response.headers.get("www-authenticate")).toContain('error="invalid_token"');
    const anonymous = await handle(
      new Request(MCP, {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": randomIp() },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: "get_order", arguments: { id: "ord_x" } },
        }),
      }),
    );
    // No token is no failure by itself (ADR-031): the challenge comes from the tool that needs
    // an account, and names where to sign in.
    expect(anonymous.status).toBe(401);
    const challenge = anonymous.headers.get("www-authenticate")!;
    expect(challenge).toContain(`realm="${ORIGIN}"`);
    expect(challenge).toContain(`/.well-known/oauth-protected-resource/mcp"`);
  });

  test("a token without the order scope is 403 naming exactly that scope", async () => {
    await agent.signIn({ ask: `${CART} ${CHECKOUT}`, scopes: [CART, CHECKOUT] });
    const response = await rest("GET", "/orders/ord_anything", undefined, bearer());
    expect(response.status).toBe(403);
    expect(codes(await response.json())).toEqual(["insufficient_scope"]);
    const challenge = response.headers.get("www-authenticate")!;
    expect(challenge).toContain('error="insufficient_scope"');
    expect(challenge).toContain(`scope="${ORDERS}"`);
    expect(challenge).toContain(`realm="${ORIGIN}"`);
  });

  test("completing without the checkout scope is 403 naming the checkout scope", async () => {
    await agent.signIn({ ask: `${CART} ${ORDERS}`, scopes: [CART, ORDERS] });
    const response = await rest(
      "POST",
      "/checkout-sessions/chk_anything/complete",
      { payment: { instruments: [{ id: ALIAS, handler_id: "saved_card", type: "card" }] } },
      mutation(bearer()),
    );
    expect(response.status).toBe(403);
    expect(response.headers.get("www-authenticate")).toContain(`scope="${CHECKOUT}"`);
  });

  test("a 403 is not kept by idempotency: the same key runs once a better token is sent", async () => {
    await agent.signIn({ ask: CART, scopes: [CART] });
    const key = crypto.randomUUID();
    const body = { line_items: lines(SOCKS) };
    const refused = await rest("POST", "/checkout-sessions", body, {
      "idempotency-key": key,
      ...bearer(),
    });
    expect(refused.status).toBe(403);
    await agent.signIn({ ask: CHECKOUT, scopes: [CHECKOUT] });
    const created = await rest("POST", "/checkout-sessions", body, {
      "idempotency-key": key,
      ...bearer(),
    });
    expect(created.status).toBe(201);
  });

  test("an agent reads only orders it placed: a shopper's own order is not found", async () => {
    await agent.signIn({ ask: ORDERS, scopes: [ORDERS] });
    put("checkouts", "chk_shopper", { id: "chk_shopper" });
    put("orders", "ord_shopper", { id: "ord_shopper", checkoutId: "chk_shopper" });
    const response = await rest("GET", "/orders/ord_shopper", undefined, bearer());
    expect(response.status).toBe(404);
  });
});

describe("scope names", () => {
  test("UCP names end to end: cart, checkout, pay, then the order over REST", async () => {
    await agent.signIn({ ask: UCP_NAMES.join(" "), scopes: UCP_NAMES });
    expect(agent.scope.split(" ").sort()).toEqual([...UCP_NAMES].sort());
    const cart = await rest("POST", "/carts", { line_items: lines(SOCKS) }, mutation(bearer()));
    expect(cart.status).toBe(201);
    const orderId = await placeOrder();
    const order = await rest("GET", `/orders/${orderId}`, undefined, bearer());
    expect(order.status).toBe(200);
    const body = await order.json();
    expect(body.id).toBe(orderId);
    // profile was granted, so the buyer is shown.
    expect(body.buyer).toBeDefined();
  });

  test("a cart-only token manages carts and nothing else", async () => {
    await agent.signIn({ ask: CART, scopes: [CART] });
    const cart = await rest("POST", "/carts", { line_items: lines(SOCKS) }, mutation(bearer()));
    expect(cart.status).toBe(201);
    const checkout = await rest(
      "POST",
      "/checkout-sessions",
      { line_items: lines(SOCKS) },
      mutation(bearer()),
    );
    expect(checkout.status).toBe(403);
  });

  test("the legacy names still work and grant exactly what they stand for", async () => {
    await agent.signIn({
      ask: "ucp:checkout ucp:pay ucp:orders",
      scopes: ["ucp:checkout", "ucp:pay", "ucp:orders"],
    });
    const cart = await rest("POST", "/carts", { line_items: lines(SOCKS) }, mutation(bearer()));
    expect(cart.status).toBe(201);
    const orderId = await placeOrder();
    const order = await rest("GET", `/orders/${orderId}`, undefined, bearer());
    expect(order.status).toBe(200);
    // profile was not granted: no buyer.
    expect((await order.json()).buyer).toBeUndefined();
  });
});

describe("signals and filters", () => {
  test("an anonymous open checkout says signing in is optional; a signed-in one does not", async () => {
    const anonymous = await (
      await rest("POST", "/checkout-sessions", { line_items: lines(SOCKS) }, mutation())
    ).json();
    const info = anonymous.messages.find((m: { code: string }) => m.code === "identity_optional");
    expect(info).toEqual(expect.objectContaining({ type: "info" }));
    await agent.signIn();
    const signedIn = await (
      await rest("POST", "/checkout-sessions", { line_items: lines(SOCKS) }, mutation(bearer()))
    ).json();
    expect(codes(signedIn)).not.toContain("identity_optional");
  });

  test("search reads UCP's categories (any of) and price range; the old category still works", async () => {
    const ids = async (filters: unknown) => {
      const body = await (
        await rest("POST", "/catalog/search", { query: "", filters, pagination: { limit: 50 } })
      ).json();
      return (body.products as { id: string }[]).map((p) => p.id).sort();
    };
    const of = (pick: (p: (typeof PRODUCTS)[number]) => boolean) =>
      PRODUCTS.filter(pick)
        .map((p) => p.id)
        .sort();
    expect(await ids({ categories: ["bags"] })).toEqual(of((p) => p.category === "bags"));
    expect(await ids({ categories: ["bags", "accessories"] })).toEqual(
      of((p) => p.category === "bags" || p.category === "accessories"),
    );
    expect(await ids({ category: "bags" })).toEqual(of((p) => p.category === "bags"));
    const priced = await ids({ price: { min: 5000, max: 15000 } });
    expect(priced.length).toBeGreaterThan(0);
    expect(priced).toEqual(of((p) => p.price >= 5000 && p.price <= 15000));
    for (const id of priced) expect(productById(id)!.price).toBeGreaterThanOrEqual(5000);
  });
});

// UCP's protocol errors over MCP: the HTTP status first, a JSON-RPC error -32000 naming the code,
// the same challenge as REST, and no tool result.
describe("MCP", () => {
  const signedOut = async () => {
    agent.accessToken = "";
    agent.delegation = await agent.makeDelegation();
  };

  test("a token without the order scope is 403 with the REST challenge, not a tool result", async () => {
    await agent.signIn({ ask: `${CART} ${CHECKOUT}`, scopes: [CART, CHECKOUT] });
    const r = await agent.mcp("tools/call", { name: "get_order", arguments: { id: "ord_x" } });
    expect(r.status).toBe(403);
    expect(r.body.result).toBeUndefined();
    expect(r.body.id).toBe(1);
    expect(r.body.error.code).toBe(-32000);
    expect(r.body.error.data.code).toBe("insufficient_scope");
    const challenge = r.headers.get("www-authenticate")!;
    expect(challenge).toContain('error="insufficient_scope"');
    expect(challenge).toContain(`scope="${ORDERS}"`);
    expect(challenge).toContain(`/.well-known/oauth-protected-resource/mcp"`);
  });

  test("a 403 on MCP is not kept by idempotency: the same key runs once a better token is sent", async () => {
    await agent.signIn({ ask: CART, scopes: [CART] });
    const args = {
      meta: { "idempotency-key": crypto.randomUUID() },
      checkout: { line_items: lines(SOCKS) },
    };
    const refused = await agent.mcp("tools/call", { name: "create_checkout", arguments: args });
    expect(refused.status).toBe(403);
    await agent.signIn({ ask: CHECKOUT, scopes: [CHECKOUT] });
    const created = await agent.mcp("tools/call", { name: "create_checkout", arguments: args });
    expect(created.status).toBe(200);
    expect(created.body.result.structuredContent.id).toStartWith("chk_");
  });

  test("past the limit, MCP answers 429 with Retry-After and data.retry_after", async () => {
    await agent.signIn();
    let limited: Awaited<ReturnType<TestAgent["mcp"]>> | undefined;
    for (let i = 0; i < 300 && !limited; i++) {
      const r = await agent.mcp("ping");
      if (r.status === 429) limited = r;
    }
    expect(limited?.body.error.code).toBe(-32000);
    expect(limited?.body.error.data.retry_after).toBeGreaterThan(0);
    expect(limited?.headers.get("retry-after")).toBe(String(limited?.body.error.data.retry_after));
  });

  test("an invalid Session on REST is a UCP error body, unrecoverable", async () => {
    const jwt = await agent.session(`${ORIGIN}/ucp/v1/catalog/search`, "GET");
    const response = await rest(
      "POST",
      "/catalog/search",
      { query: "" },
      { "poppy-version": "1.0", "poppy-session": jwt },
    );
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.ucp.status).toBe("error");
    expect(body.messages).toEqual([
      expect.objectContaining({ code: "invalid_session", severity: "unrecoverable" }),
    ]);
  });

  test("signed out with a verified Session, a PAP agent shops as a guest", async () => {
    await signedOut();
    expect((await agent.mcp("tools/list")).status).toBe(200);
    const { content } = await agent.tool("create_checkout", {
      meta: { "idempotency-key": crypto.randomUUID() },
      checkout: { line_items: lines(SOCKS), buyer: { email: "guest@example.com" } },
    });
    expect(content.status).toBe("ready_for_complete");
    expect(codes(content)).toContain("identity_optional");
    // No account, so no saved card is offered.
    expect(content.payment?.instruments ?? []).toEqual([]);
  });

  test("signed out, an order needs sign-in: 401 with a challenge without error", async () => {
    await signedOut();
    const r = await agent.mcp("tools/call", { name: "get_order", arguments: { id: "ord_x" } });
    expect(r.status).toBe(401);
    expect(r.body.error.data.code).toBe("identity_required");
    const challenge = r.headers.get("www-authenticate")!;
    expect(challenge).toContain(`realm="${ORIGIN}"`);
    expect(challenge).not.toContain("error=");
  });

  // A generic MCP client: no token, no Session (ADR-031).
  const guest = (method: string, params: Record<string, unknown> = {}) =>
    agent.mcp(method, params, { omitHeaders: ["poppy-session", "poppy-version"], token: null });
  const guestTool = async (name: string, args: Record<string, unknown>) =>
    (await guest("tools/call", { name, arguments: args })).body.result;

  test("MCP, a guest: without a token or a Session it connects, lists the tools and fills a bag", async () => {
    await signedOut();
    const hello = await guest("initialize", { protocolVersion: "2025-06-18" });
    expect([hello.status, hello.body.result.serverInfo.name]).toEqual([200, "atelier-velune-ucp"]);
    const listed = await guest("tools/list");
    expect([listed.status, listed.headers.get("www-authenticate")]).toEqual([200, null]);
    expect(listed.body.result.tools.map((t: { name: string }) => t.name)).toContain(
      "search_catalog",
    );
    expect((await guest("resources/list")).status).toBe(200);
    const found = await guestTool("search_catalog", { catalog: { query: "socks" } });
    expect(found.structuredContent.products.length).toBeGreaterThan(0);
    const cart = await guestTool("create_cart", { cart: { line_items: lines(SOCKS) } });
    expect(cart.structuredContent.id).toStartWith("cart_");
    const checkout = await guestTool("create_checkout", {
      checkout: { cart_id: cart.structuredContent.id, buyer: { email: "guest@example.com" } },
    });
    expect(checkout.structuredContent.status).toBe("ready_for_complete");
    expect(codes(checkout.structuredContent)).toContain("identity_optional");
    expect(checkout.structuredContent.continue_url).toContain(checkout.structuredContent.id);
    // No account, so no saved card is offered.
    expect(checkout.structuredContent.payment?.instruments ?? []).toEqual([]);
  });

  test("a guest's limits: no order, no saved card, no Code Mode", async () => {
    await signedOut();
    const order = await guest("tools/call", { name: "get_order", arguments: { id: "ord_x" } });
    expect([order.status, order.body.error.data.code]).toEqual([401, "identity_required"]);
    expect(order.headers.get("www-authenticate")).not.toContain("error=");
    const checkout = await guestTool("create_checkout", {
      checkout: { line_items: lines(SOCKS), buyer: { email: "guest@example.com" } },
    });
    // A saved card asks an account and ucp:pay: the guest is told to sign in, and nothing is paid.
    const paid = await guest("tools/call", {
      name: "complete_checkout",
      arguments: {
        id: checkout.structuredContent.id,
        checkout: {
          payment: { instruments: [{ id: ALIAS, handler_id: "saved_card", type: "card" }] },
        },
      },
    });
    expect([paid.status, paid.body.error.data.code]).toEqual([401, "identity_required"]);
    const after = await guestTool("get_checkout", { id: checkout.structuredContent.id });
    expect(after.structuredContent.status).toBe("ready_for_complete");
    const code = await handle(
      new Request(`${ORIGIN}/mcp/code`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": randomIp() },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      }),
    );
    expect(code.status).toBe(401);
    expect(code.headers.get("www-authenticate")).toContain("/mcp/code");
  });

  test("a guest's idempotency key is honoured only as a UUID: guests share one scope", async () => {
    await signedOut();
    const make = async (key: string) =>
      (
        await guestTool("create_cart", {
          meta: { "idempotency-key": key },
          cart: { line_items: lines(SOCKS) },
        })
      ).structuredContent.id as string;
    const uuid = crypto.randomUUID();
    expect(await make(uuid)).toBe(await make(uuid));
    // A key anyone could send replays nothing: two calls, two carts.
    expect(await make("retry-1")).not.toBe(await make("retry-1"));
  });

  test("a signed-out idempotent answer belongs to the Session's User ID", async () => {
    await signedOut();
    const key = crypto.randomUUID();
    const create = (sub: string) =>
      agent.mcp(
        "tools/call",
        {
          name: "create_checkout",
          arguments: { meta: { "idempotency-key": key }, checkout: { line_items: lines(SOCKS) } },
        },
        { session: { claims: { sub } } },
      );
    const first = (await create("user-a")).body.result.structuredContent.id;
    expect((await create("user-a")).body.result.structuredContent.id).toBe(first);
    expect((await create("user-b")).body.result.structuredContent.id).not.toBe(first);
  });
});

// ADR-031, decision 4: a host that speaks ChatGPT's contract (an openai/ key in params._meta) is
// refused with a tool error carrying the challenge; any other caller keeps the HTTP status.
describe("the shape of a refusal", () => {
  const HOST = {
    "openai/subject": "anon-user-1",
    "openai/session": "anon-conversation-1",
  };
  const call = (
    name: string,
    args: Record<string, unknown>,
    opts: { hosted?: boolean; token?: string | null } = {},
  ) =>
    agent.mcp(
      "tools/call",
      { name, arguments: args, ...(opts.hosted ? { _meta: HOST } : {}) },
      { omitHeaders: ["poppy-session", "poppy-version"], token: opts.token },
    );
  const challengeOf = (r: Awaited<ReturnType<typeof call>>) =>
    r.body.result._meta["mcp/www_authenticate"] as string[];

  test("no token where an account is needed: a tool error with the challenge for the host, HTTP 401 for others", async () => {
    const hosted = await call("get_order", { id: "ord_x" }, { hosted: true, token: null });
    expect([hosted.status, hosted.headers.get("www-authenticate")]).toEqual([200, null]);
    expect(hosted.body.error).toBeUndefined();
    expect(hosted.body.result.isError).toBe(true);
    expect(hosted.body.result.structuredContent).toBeUndefined();
    expect(hosted.body.result.content).toEqual([
      { type: "text", text: "Sign in to read the orders your agent placed" },
    ]);
    const [challenge, ...rest] = challengeOf(hosted);
    expect(rest).toEqual([]);
    expect(challenge).toStartWith("Bearer ");
    expect(challenge).toContain(
      `resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/mcp"`,
    );
    expect(challenge).toContain('error="insufficient_scope"');
    expect(challenge).toContain(`scope="${ORDERS}"`);
    expect(challenge).toContain('error_description="Sign in to read the orders your agent placed"');

    const plain = await call("get_order", { id: "ord_x" }, { token: null });
    expect([plain.status, plain.body.error.data.code]).toEqual([401, "identity_required"]);
    expect(plain.body.result).toBeUndefined();
    expect(plain.headers.get("www-authenticate")).not.toContain("error=");
  });

  test("a missing scope: the same tool error for the host, HTTP 403 for others", async () => {
    await agent.signIn({
      ask: `${CART} ${CHECKOUT}`,
      scopes: [CART, CHECKOUT],
    });
    const hosted = await call("get_order", { id: "ord_x" }, { hosted: true });
    expect([hosted.status, hosted.body.result.isError]).toEqual([200, true]);
    expect(challengeOf(hosted)[0]).toContain(`scope="${ORDERS}"`);
    const plain = await call("get_order", { id: "ord_x" });
    expect([plain.status, plain.body.error.data.code]).toEqual([403, "insufficient_scope"]);
    expect(plain.headers.get("www-authenticate")).toContain(`scope="${ORDERS}"`);
  });

  test("an invalid token is HTTP 401 invalid_token for the host too, on every method", async () => {
    for (const method of ["initialize", "tools/list", "tools/call"]) {
      const r = await agent.mcp(
        method,
        { name: "search_catalog", arguments: {}, _meta: HOST },
        {
          omitHeaders: ["poppy-session", "poppy-version"],
          token: "not-a-token",
        },
      );
      expect([method, r.status]).toEqual([method, 401]);
      expect(r.headers.get("www-authenticate")).toContain('error="invalid_token"');
      expect(r.body.result).toBeUndefined();
    }
  });

  test("neither shape is kept by idempotency: the same key runs once a better token is sent", async () => {
    await agent.signIn({ ask: CART, scopes: [CART] });
    const args = {
      meta: { "idempotency-key": crypto.randomUUID() },
      checkout: { line_items: lines(SOCKS) },
    };
    const refused = await call("create_checkout", args, { hosted: true });
    expect([refused.status, refused.body.result.isError]).toEqual([200, true]);
    expect(challengeOf(refused)[0]).toContain(`scope="${CHECKOUT}"`);
    await agent.signIn({ ask: CHECKOUT, scopes: [CHECKOUT] });
    const created = await call("create_checkout", args, { hosted: true });
    expect(created.body.result.isError).toBe(false);
    expect(created.body.result.structuredContent.id).toStartWith("chk_");
  });

  test("the host's keys change no right, no price and no owner", async () => {
    const make = async (hosted: boolean) =>
      (
        await call(
          "create_checkout",
          {
            checkout: {
              line_items: lines(SOCKS),
              buyer: { email: "guest@example.com" },
            },
          },
          { hosted, token: null },
        )
      ).body.result.structuredContent;
    const [withKeys, without] = [await make(true), await make(false)];
    expect(withKeys.totals).toEqual(without.totals);
    expect(withKeys.status).toBe(without.status);
    expect(withKeys.payment?.instruments ?? []).toEqual([]);
    // A guest that claims to be someone reads the other guest's checkout as any holder of its id
    // does, and no order, profile or saved card.
    const read = await call("get_checkout", { id: without.id }, { hosted: true, token: null });
    expect(read.body.result.structuredContent.id).toBe(without.id);
    expect(read.body.result.structuredContent.buyer).toBeUndefined();
    const claimed = await agent.mcp(
      "tools/call",
      {
        name: "get_profile",
        arguments: {},
        _meta: {
          ...HOST,
          "openai/subject": "the-owner",
          "openai/profile": true,
        },
      },
      { omitHeaders: ["poppy-session", "poppy-version"], token: null },
    );
    expect(claimed.body.result.isError).toBe(true);
    expect(claimed.body.result.structuredContent).toBeUndefined();
  });

  // The spec's acceptance check: a host that speaks ChatGPT's contract, from a guest's first
  // call to a paid order, signing in only when a tool asks and for what it asks.
  test("a stand-in host: a guest fills a bag, signs in for the saved card, then for the order", async () => {
    const guest = { hosted: true, token: null };
    const hello = await agent.mcp(
      "initialize",
      { protocolVersion: "2025-06-18", _meta: HOST },
      { omitHeaders: ["poppy-session", "poppy-version"], token: null },
    );
    expect([hello.status, hello.headers.get("www-authenticate")]).toEqual([200, null]);
    const cart = (await call("create_cart", { cart: { line_items: lines(SOCKS) } }, guest)).body
      .result.structuredContent;
    const checkout = (
      await call(
        "create_checkout",
        { checkout: { cart_id: cart.id, buyer: { email: "guest@example.com" } } },
        guest,
      )
    ).body.result.structuredContent;
    expect(checkout.continue_url).toContain(checkout.id);

    const card = { handler_id: "saved_card", type: "card" };
    const asked = await call(
      "complete_checkout",
      { id: checkout.id, checkout: { payment: { instruments: [card] } } },
      guest,
    );
    expect([asked.status, asked.body.result.isError]).toEqual([200, true]);
    expect(challengeOf(asked)[0]).toContain(`scope="${CHECKOUT} ucp:pay"`);
    expect(asked.body.result.content[0].text).toBe("Sign in to pay with a saved card");

    await agent.signIn({
      ask: `${CHECKOUT} ucp:pay`,
      scopes: [CHECKOUT, "ucp:pay"],
      spendLimitEur: 50,
    });
    // The account takes the guest's checkout and sees its own saved card on it.
    const mine = (await call("get_checkout", { id: checkout.id }, { hosted: true })).body.result
      .structuredContent;
    const [saved] = mine.payment.instruments;
    const paid = (
      await call(
        "complete_checkout",
        {
          meta: { "idempotency-key": crypto.randomUUID() },
          id: checkout.id,
          checkout: { payment: { instruments: [{ ...card, id: saved.id }] } },
        },
        { hosted: true },
      )
    ).body.result.structuredContent;
    expect(paid.status).toBe("completed");

    const refused = await call("get_order", { id: paid.order.id }, { hosted: true });
    expect(refused.body.result.isError).toBe(true);
    expect(challengeOf(refused)[0]).toContain(`scope="${ORDERS}"`);
    await agent.signIn({ ask: ORDERS, scopes: [ORDERS] });
    const order = await call("get_order", { id: paid.order.id }, { hosted: true });
    expect(order.body.result.structuredContent.id).toBe(paid.order.id);
    // Two consents, one agent on the account.
    const [grant, ...others] = grants();
    expect(others).toEqual([]);
    expect(grant?.scopes).toEqual([CHECKOUT, "ucp:pay", ORDERS]);
  });

  test("get_profile: the signed-in account's opaque id, name and email, with the profile scope only", async () => {
    const guest = await call("get_profile", {}, { token: null });
    expect([guest.status, guest.body.error.data.code]).toEqual([401, "identity_required"]);
    await agent.signIn({ ask: CART, scopes: [CART] });
    const narrow = await call("get_profile", {});
    expect([narrow.status, narrow.body.error.data.code]).toEqual([403, "insufficient_scope"]);
    expect(narrow.headers.get("www-authenticate")).toContain('scope="profile"');
    const asked = await call("get_profile", {}, { hosted: true });
    expect(challengeOf(asked)[0]).toContain('scope="profile"');
    await agent.signIn({ ask: `${CART} profile`, scopes: [CART, "profile"] });
    const first = (await call("get_profile", {}, { hosted: true })).body.result;
    expect(first.isError).toBe(false);
    expect(Object.keys(first.structuredContent).sort()).toEqual(["email", "id", "name"]);
    expect(first.structuredContent.id).toMatch(/^acct_[0-9a-f]{32}$/);
    expect(first.structuredContent.email).toEndWith("@example.com");
    expect(JSON.parse(first.content[0].text)).toEqual(first.structuredContent);
    expect((await call("get_profile", {})).body.result.structuredContent).toEqual(
      first.structuredContent,
    );
  });

  // Production, 2026-12-03: ChatGPT never sent get_profile while it listed oauth2 alone, so the
  // challenge below was never read. Listing noauth is a notice; the refusal stays the store's.
  test("a tool that always needs an account lists noauth and still refuses a guest with the challenge", async () => {
    const { tools } = (
      await agent.mcp(
        "tools/list",
        {},
        { omitHeaders: ["poppy-session", "poppy-version"], token: null },
      )
    ).body.result;
    for (const [name, args, scope] of [
      ["get_order", { id: "ord_x" }, "dev.ucp.shopping.order:read"],
      ["get_profile", {}, "profile"],
    ] as const) {
      const listed = tools.find((t: { name: string }) => t.name === name).securitySchemes;
      expect([name, listed]).toEqual([
        name,
        [{ type: "noauth" }, { type: "oauth2", scopes: [scope] }],
      ]);
      const hosted = await call(name, args, { hosted: true, token: null });
      expect([name, hosted.status, hosted.body.result.isError]).toEqual([name, 200, true]);
      expect(hosted.body.result.structuredContent).toBeUndefined();
      const [challenge] = challengeOf(hosted);
      expect(challenge).toContain("resource_metadata=");
      expect(challenge).toContain('error="insufficient_scope"');
      expect(challenge).toContain(`scope="${scope}"`);
      expect(challenge).toContain("error_description=");
      const other = await call(name, args, { token: null });
      expect([name, other.status]).toEqual([name, 401]);
      expect(other.headers.get("www-authenticate")).toContain("resource_metadata=");
    }
  });
});
