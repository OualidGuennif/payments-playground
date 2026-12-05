import { test } from "bun:test";
import { assertEquals } from "../../testing/assert.ts";
import { Elysia } from "elysia";
import { contentSecurityPolicy as agenticPolicy } from "../../apps/adyen-agentic-commerce/src/lib/csp.ts";
import { serveSecurely, visitorShopperReference } from "./base-api.ts";
import {
  basicAuthChallenge,
  contentSecurityPolicy,
  CookieJar,
  ensureSession,
  rateLimiter,
  requestOrigin,
  SECURITY_HEADERS,
  SESSION_MAX_AGE_SECONDS,
  shopperIp,
  signedValue,
} from "./security.ts";

const PUBLIC_ORIGIN = "http://127.0.0.1:8001";
const OPTIONS = { config: { signingSecret: "test-secret", publicOrigin: PUBLIC_ORIGIN } };

function request(url: string, origin?: string): Request {
  return new Request(url, { method: "POST", headers: origin ? { origin } : {} });
}

test("requestOrigin follows the browser when it is on the app's own host", () => {
  // `next dev` alone serves on its default port while .env still names dev:digital's.
  assertEquals(
    requestOrigin(request("http://localhost:5173/api/x", "http://localhost:5173"), PUBLIC_ORIGIN),
    "http://localhost:5173",
  );
  assertEquals(
    requestOrigin(request("http://127.0.0.1:8001/api/x", "http://localhost:8001"), PUBLIC_ORIGIN),
    "http://localhost:8001",
  );
});

test("requestOrigin falls back to PUBLIC_ORIGIN for a foreign or missing Origin", () => {
  assertEquals(
    requestOrigin(request("http://localhost:5173/api/x", "https://evil.example"), PUBLIC_ORIGIN),
    PUBLIC_ORIGIN,
  );
  assertEquals(requestOrigin(request("http://localhost:5173/api/x"), PUBLIC_ORIGIN), PUBLIC_ORIGIN);
  assertEquals(
    requestOrigin(request("http://localhost:5173/api/x", "null"), PUBLIC_ORIGIN),
    PUBLIC_ORIGIN,
  );
});

// The connection's address, as a server that knows it passes it.
function connection(hostname: string): string {
  return hostname;
}

function forwardedFor(value: string): Request {
  return new Request("http://localhost:5173/api/x", { headers: { "x-forwarded-for": value } });
}

function behindCloudflare(address: string, forwarded?: string): Request {
  const headers: Record<string, string> = { "cf-connecting-ip": address };
  if (forwarded) headers["x-forwarded-for"] = forwarded;
  return new Request("http://localhost:5173/api/x", { headers });
}

// On Render, Cloudflare writes CF-Connecting-IP over any copy the caller sent and appends to
// X-Forwarded-For, so the first X-Forwarded-For entry is whatever the caller chose.
test("shopperIp never takes a forged first X-Forwarded-For entry", () => {
  assertEquals(
    shopperIp(
      behindCloudflare("198.51.100.4", "203.0.113.7, 198.51.100.4"),
      connection("10.0.0.9"),
    ),
    "198.51.100.4",
  );
  // Without Cloudflare's header, the entry the nearest proxy appended, over its connection.
  assertEquals(
    shopperIp(forwardedFor("203.0.113.7, 198.51.100.4"), connection("10.0.0.9")),
    "198.51.100.4",
  );
  assertEquals(shopperIp(forwardedFor("2001:db8::1")), "2001:db8::1");
});

test("shopperIp takes Cloudflare's address when there is no X-Forwarded-For", () => {
  assertEquals(shopperIp(behindCloudflare("2001:db8::5"), connection("10.0.0.9")), "2001:db8::5");
  assertEquals(shopperIp(behindCloudflare("<script>", "198.51.100.9")), "198.51.100.9");
});

test("the rate limit counts the caller, not a forged first entry", () => {
  const limit = rateLimiter(3);
  const caller = "198.51.100.4";
  for (let i = 0; i < 3; i += 1) {
    assertEquals(limit(behindCloudflare(caller, `203.0.113.${i}, ${caller}`)), undefined);
  }
  assertEquals(limit(behindCloudflare(caller, `203.0.113.9, ${caller}`))?.status, 429);
});

test("the rate limit never charges a victim named in the first entry", () => {
  const limit = rateLimiter(3);
  const forged = () => behindCloudflare("198.51.100.4", "192.0.2.77, 198.51.100.4");
  for (let i = 0; i < 4; i += 1) limit(forged());
  assertEquals(limit(forged())?.status, 429);
  assertEquals(limit(behindCloudflare("192.0.2.77", "192.0.2.77")), undefined);
});

test("the rate limit keys Cloudflare's address alone; no usable header is one local client", () => {
  const limit = rateLimiter(1);
  assertEquals(limit(behindCloudflare("198.51.100.4")), undefined);
  assertEquals(limit(behindCloudflare("198.51.100.5")), undefined);
  const local = rateLimiter(1);
  assertEquals(local(request("http://localhost:5173/api/x")), undefined);
  assertEquals(local(forwardedFor("not-an-ip"))?.status, 429);
});

test("shopperIp falls back to the connection, unwrapping IPv4-mapped addresses", () => {
  assertEquals(
    shopperIp(request("http://localhost:5173/api/x"), connection("192.0.2.4")),
    "192.0.2.4",
  );
  assertEquals(shopperIp(forwardedFor("::ffff:192.0.2.5")), "192.0.2.5");
  assertEquals(shopperIp(forwardedFor("not-an-ip"), connection("::1")), "::1");
});

test("shopperIp gives nothing for a non-IP connection name or a forged non-IP", () => {
  assertEquals(
    shopperIp(request("http://localhost:5173/api/x"), connection("localhost")),
    undefined,
  );
  assertEquals(shopperIp(forwardedFor("<script>")), undefined);
  assertEquals(shopperIp(request("http://localhost:5173/api/x")), undefined);
});

test("CSRF still rejects a cross-origin POST that carries a valid token", async () => {
  const app = serveSecurely(
    new Elysia().post("/api/x", () => ({ ok: true })),
    OPTIONS,
  );
  const headers = { cookie: "adyen_csrf=token", "x-csrf-token": "token" };

  const sameOrigin = await app(
    new Request("http://localhost:5173/api/x", {
      method: "POST",
      headers: { ...headers, origin: "http://localhost:5173" },
    }),
  );
  assertEquals(sameOrigin.status, 200);

  const crossOrigin = await app(
    new Request("http://localhost:5173/api/x", {
      method: "POST",
      headers: { ...headers, origin: "https://evil.example" },
    }),
  );
  assertEquals(crossOrigin.status, 403);
});

test("Basic Auth, when configured, challenges every path but the health checks", () => {
  process.env.PLAYGROUND_BASIC_AUTH_USER = "user";
  process.env.PLAYGROUND_BASIC_AUTH_PASSWORD = "pass";
  try {
    const challenge = basicAuthChallenge(new Request("http://localhost/back-office"));
    assertEquals(challenge?.status, 401);
    assertEquals(challenge?.headers.get("www-authenticate"), 'Basic realm="Adyen TEST Playground"');
    const wrong = new Request("http://localhost/", {
      headers: { authorization: `Basic ${btoa("user:nope")}` },
    });
    assertEquals(basicAuthChallenge(wrong)?.headers.has("www-authenticate"), true);
    const right = new Request("http://localhost/", {
      headers: { authorization: `Basic ${btoa("user:pass")}` },
    });
    assertEquals(basicAuthChallenge(right), undefined);
    assertEquals(basicAuthChallenge(new Request("http://localhost/healthz")), undefined);
  } finally {
    delete process.env.PLAYGROUND_BASIC_AUTH_USER;
    delete process.env.PLAYGROUND_BASIC_AUTH_PASSWORD;
  }
  assertEquals(basicAuthChallenge(new Request("http://localhost/back-office")), undefined);
});

test("a rejected POST issues no cookies, so it cannot replace bootstrap's CSRF token", async () => {
  const app = serveSecurely(
    new Elysia().get("/api/bootstrap", () => ({ ok: true })).post("/api/x", () => ({ ok: true })),
    OPTIONS,
  );

  const rejected = await app(new Request("http://127.0.0.1:8001/api/x", { method: "POST" }));
  assertEquals(rejected.status, 403);
  assertEquals(rejected.headers.getSetCookie(), []);

  const bootstrap = await app(new Request("http://127.0.0.1:8001/api/bootstrap"));
  const issued = bootstrap.headers.getSetCookie().map((cookie) => cookie.split(";")[0]);
  assertEquals(
    issued.some((cookie) => cookie.startsWith("adyen_csrf=")),
    true,
  );
  assertEquals(
    issued.some((cookie) => cookie.startsWith("adyen_session=")),
    true,
  );
});

const DAY_MS = 24 * 60 * 60 * 1000;

function withCookies(cookies: string[]): Request {
  return new Request("http://127.0.0.1:8001/api/x", { headers: { cookie: cookies.join("; ") } });
}

/** The name=value pairs a jar issued, as a browser would send them back. */
function pairs(jar: CookieJar): string[] {
  return jar.issued.map((cookie) => cookie.split(";")[0]);
}

test("a visitor session keeps its id for 30 days from its minting, then is replaced", async () => {
  const minted = Date.parse("2026-11-01T00:00:00Z");
  const first = new CookieJar(withCookies([]));
  const session = await ensureSession(withCookies([]), first, "test-secret", minted);
  const cookie = first.issued.find((line) => line.startsWith("adyen_session="));
  assertEquals(cookie?.includes(`Max-Age=${SESSION_MAX_AGE_SECONDS}`), true);
  assertEquals(cookie?.includes("HttpOnly"), true);
  assertEquals(SESSION_MAX_AGE_SECONDS, 30 * 24 * 60 * 60);

  // The same request asking again gets the session it was just given, with no second cookie.
  assertEquals((await ensureSession(withCookies([]), first, "test-secret", minted)).id, session.id);

  const visit = async (at: number) => {
    const request = withCookies(pairs(first));
    const jar = new CookieJar(request);
    const again = await ensureSession(request, jar, "test-secret", at);
    return { id: again.id, replaced: jar.issued.some((c) => c.startsWith("adyen_session=")) };
  };
  assertEquals(await visit(minted + 29 * DAY_MS), { id: session.id, replaced: false });
  const late = await visit(minted + 30 * DAY_MS);
  assertEquals(late.replaced, true);
  assertEquals(late.id === session.id, false);
});

test("a tampered, foreign or undated session cookie gets a new session", async () => {
  const now = Date.parse("2026-11-28T12:00:00Z");
  const id = "0b6f6c1e-5a0f-4f0e-9c56-0a2b1c3d4e5f";
  const good = await signedValue("test-secret", `${id}:${now}`);
  const [encoded, signature] = good.split(".");
  const forgedId = btoa(`9d2c7a44-1b3e-4c5d-8e6f-7a8b9c0d1e2f:${now}`).replaceAll("=", "");
  const cases = {
    "another id under the same signature": `${forgedId}.${signature}`,
    "a signature cut short": `${encoded}.${signature.slice(0, -2)}`,
    "another server's secret": await signedValue("another-secret", `${id}:${now}`),
    "no minting time, as before ADR-026": await signedValue("test-secret", id),
    "a minting time that is not a number": await signedValue("test-secret", `${id}:soon`),
    "a third part": await signedValue("test-secret", `${id}:${now}:1`),
  };
  for (const [name, value] of Object.entries(cases)) {
    const request = withCookies([`adyen_session=${value}`]);
    const jar = new CookieJar(request);
    const session = await ensureSession(request, jar, "test-secret", now);
    assertEquals(session.id === id, false, name);
    assertEquals(
      jar.issued.some((cookie) => cookie.startsWith("adyen_session=")),
      true,
      name,
    );
  }
  // The untouched cookie is the control: it is the one case that keeps its session.
  const request = withCookies([`adyen_session=${good}`]);
  assertEquals((await ensureSession(request, new CookieJar(request), "test-secret", now)).id, id);
});

test("a visitor keeps one shopper reference, and a browser without their cookie gets another", async () => {
  const app = serveSecurely(
    new Elysia().get("/api/shopper", async ({ request }) => ({
      // Asked twice, as a route and the builder under it may: one request, one reference.
      first: await visitorShopperReference(OPTIONS, request),
      second: await visitorShopperReference(OPTIONS, request),
    })),
    OPTIONS,
  );
  const ask = async (cookies: string[]) => {
    const response = await app(
      new Request("http://127.0.0.1:8001/api/shopper", { headers: { cookie: cookies.join("; ") } }),
    );
    const issued = response.headers.getSetCookie().map((cookie) => cookie.split(";")[0]);
    return { body: (await response.json()) as { first: string; second: string }, issued };
  };

  const visit = await ask([]);
  assertEquals(visit.body.first, visit.body.second);
  assertEquals(/^shopper-[0-9a-f]{32}$/.test(visit.body.first), true);
  const session = visit.issued.filter((cookie) => cookie.startsWith("adyen_session="));
  assertEquals(session.length, 1);

  const back = await ask(session);
  assertEquals(back.body.first, visit.body.first);
  assertEquals(
    back.issued.some((cookie) => cookie.startsWith("adyen_session=")),
    false,
  );

  const stranger = await ask([]);
  assertEquals(stranger.body.first === visit.body.first, false);
  const tampered = await ask([`${session[0].slice(0, -3)}abc`]);
  assertEquals(tampered.body.first === visit.body.first, false);
});

test("the Content-Security-Policy is Adyen's recommended list plus what the pages need (ADR-035)", () => {
  const policy = contentSecurityPolicy(false);
  const directive = (name: string) =>
    policy
      .split("; ")
      .find((d) => d.startsWith(`${name} `))
      ?.slice(name.length + 1);
  assertEquals(directive("default-src"), "'self'");
  // Adyen's script hosts, the app's own origin and inline scripts, Apple's SDK and the sandbox
  // Click to Pay SDKs; no eval.
  assertEquals(
    directive("script-src"),
    "'self' 'unsafe-inline' *.adyen.com pay.google.com *.payments-amazon.com *.paypal.com *.ratepay.com *.cash.app applepay.cdn-apple.com sandbox.src.mastercard.com sandbox-assets.secure.checkout.visa.com",
  );
  assertEquals(directive("style-src"), "'self' 'unsafe-inline' *.cash.app");
  assertEquals(directive("font-src"), "'self' cash-f.squarecdn.com applepay.cdn-apple.com");
  // Open on purpose: nobody can list every issuer's 3D Secure host (ADR-005's lesson).
  for (const open of ["frame-src", "connect-src", "form-action"])
    assertEquals(directive(open), "*");
  assertEquals(directive("img-src"), "* data: blob:");
  assertEquals(directive("base-uri"), "'self'");
  assertEquals(directive("object-src"), "'none'");
  assertEquals(directive("frame-ancestors"), "'none'");
  assertEquals(policy.includes("unsafe-eval"), false);
});

test("only next dev may evaluate code, and every answer carries the policy", () => {
  assertEquals(contentSecurityPolicy(true).includes("'unsafe-eval'"), true);
  assertEquals(
    contentSecurityPolicy(true).replace(" 'unsafe-eval'", ""),
    contentSecurityPolicy(false),
  );
  assertEquals(SECURITY_HEADERS["Content-Security-Policy"], contentSecurityPolicy());
});

test("the agentic app, which builds without this package, sends the same policy", () => {
  assertEquals(agenticPolicy(false), contentSecurityPolicy(false));
  assertEquals(agenticPolicy(true), contentSecurityPolicy(true));
});
