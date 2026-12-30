// Customer accounts (ADR-015): password and passkey sign-in, the session cookie, the limits on
// failures, agents that act for the account that approved them, and the web channel.
// Spec: knowledge/components/adyen-agentic-commerce.md
import { createECDH } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, setSystemTime, test } from "bun:test";
import { backOfficeView, handle } from "../api";
import { SESSIONS_PER_MINUTE } from "./account-api";
import { type Checkout, sessionIdForReference } from "../commerce/commerce";
import {
  CHAT_PAY_FRESH_SECONDS,
  type Customer,
  customerFromCookies,
  isSessionFresh,
  type Passkey,
  SESSIONS_PER_CUSTOMER,
  SIGNINS_MAX,
  signUp as signUpFrom,
  touchSessionConfirmation,
  trackedFailureKeys,
} from "./customers";
import { database, get, list, put } from "../core/db";
import { grants } from "../oauth/oauth";
import { SoftAuthenticator } from "../testing/authenticator";
import { fake } from "../testing/fake-adyen";
import {
  freshStore,
  GUEST_FORM,
  ORIGIN,
  randomIp,
  signUpCustomer,
  TestAgent,
} from "../testing/agent";
import { ucpAgent } from "../testing/platform";
import { sha256 } from "../core/util";

const SOCKS = "velune-rib-socks-oat-one-size";
const PASSWORD = "correct horse battery";
// The tests' public origin is 127.0.0.1, which WebAuthn refuses as an RP ID; passkeys use localhost.
const PASSKEY_ORIGIN = "http://localhost:8003";

type Call = { body?: unknown; cookie?: string; ip?: string; headers?: Record<string, string> };
async function call(method: string, path: string, opts: Call = {}) {
  const headers: Record<string, string> = {
    "x-forwarded-for": opts.ip ?? randomIp(),
    ...(opts.body !== undefined ? { "content-type": "application/json" } : {}),
    ...(opts.cookie ? { cookie: opts.cookie } : {}),
    ...opts.headers,
  };
  const response = await handle(
    new Request(`${ORIGIN}${path}`, {
      method,
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    }),
  );
  const text = await response.text();
  let body: Record<string, any> = {};
  try {
    body = JSON.parse(text);
  } catch {
    /* an empty or plain answer */
  }
  return { status: response.status, headers: response.headers, body };
}

const cookieOf = (headers: Headers) => headers.get("set-cookie")?.split(";")[0] ?? "";
const signIn = (email: string, password: string, ip?: string) =>
  call("POST", "/api/session", { body: { email, password }, ip });

beforeEach(() => freshStore());

const CHECK = "/api/session/check-email";
const STORE_PAGE = { "x-velune-check": "1", "sec-fetch-site": "same-origin", origin: ORIGIN };
const check = (email: unknown, ip?: string, headers: Record<string, string> = STORE_PAGE) =>
  call("POST", CHECK, { body: { email }, ip, headers });

describe("the email check (ADR-020)", () => {
  test("the email check answers only whether an account exists, never fast", async () => {
    await signUpCustomer("ada@example.com");
    const started = performance.now();
    const unknown = await check("nobody@example.com");
    expect(performance.now() - started).toBeGreaterThanOrEqual(44);
    expect(unknown.status).toBe(200);
    expect(unknown.body).toEqual({ exists: false });
    expect(Object.keys(unknown.body)).toEqual(["exists"]);
    expect(unknown.headers.get("cache-control")).toBe("no-store");
    const known = await check("  Ada@Example.COM ");
    expect(known.status).toBe(200);
    expect(known.body).toEqual({ exists: true });
    expect(Object.keys(known.body)).toEqual(["exists"]);
    // Sign-in still tells nothing: the same refusal for an unknown email and a wrong password.
    const wrong = await signIn("ada@example.com", "wrong password here");
    const missing = await signIn("nobody@example.com", "wrong password here");
    expect([wrong.status, wrong.body]).toEqual([missing.status, missing.body]);
  });

  test("the email check refuses another site and a request without its header", async () => {
    await signUpCustomer("ada@example.com");
    const refused: Record<string, string>[] = [
      {},
      { "x-velune-check": "0", "sec-fetch-site": "same-origin" },
      { "x-velune-check": "1", "sec-fetch-site": "cross-site" },
      { "x-velune-check": "1", "sec-fetch-site": "same-site" },
      { "x-velune-check": "1", origin: "https://attacker.example" },
    ];
    for (const headers of refused) {
      const answer = await check("ada@example.com", undefined, headers);
      expect([answer.status, answer.body.error]).toEqual([403, "forbidden"]);
      expect(answer.body.exists).toBeUndefined();
    }
    expect((await check("ada@example.com")).body).toEqual({ exists: true });
  });

  test("the email check refuses a malformed email or body with 400 invalid_email", async () => {
    for (const email of ["", "   ", "not-an-email", "a@b", 42, null, `${"a".repeat(250)}@x.io`]) {
      const answer = await check(email);
      expect([answer.status, answer.body.error]).toEqual([400, "invalid_email"]);
    }
    const extra = await call("POST", CHECK, {
      body: { email: "ada@example.com", name: "Ada" },
      headers: STORE_PAGE,
    });
    expect(extra.status).toBe(400);
    const notJson = await handle(
      new Request(`${ORIGIN}${CHECK}`, {
        method: "POST",
        headers: { ...STORE_PAGE, "content-type": "text/plain", "x-forwarded-for": randomIp() },
        body: "ada@example.com",
      }),
    );
    expect(notJson.status).toBe(400);
  });

  test("the email check allows 15 per address per 15 minutes and keeps the email masked", async () => {
    await signUpCustomer("ada@example.com");
    const ip = randomIp();
    for (let i = 0; i < 15; i++) {
      // Malformed bodies count too: the allowance is spent before the body is read.
      const answer = await check(i % 2 ? "ada@example.com" : "bad", ip);
      expect([200, 400]).toContain(answer.status);
    }
    const limited = await check("ada@example.com", ip);
    expect([limited.status, limited.body.error]).toEqual([429, "rate_limited"]);
    const retry = Number(limited.headers.get("retry-after"));
    expect(retry).toBeGreaterThan(14 * 60);
    expect(retry).toBeLessThanOrEqual(15 * 60);
    expect((await check("ada@example.com")).status).toBe(200);
    const trace = JSON.stringify(database().query("select * from trace").all());
    expect(trace).toContain("/api/session/check-email");
    expect(trace).not.toContain("ada@example.com");
    expect(trace).toContain("a•••@example.com");
  });
});

describe("accounts", () => {
  test("sign-up starts a session: HttpOnly, SameSite=Lax, 7 days, stored only as its SHA-256", async () => {
    const created = await call("POST", "/api/customers", {
      body: { email: "Ada@Example.com", password: PASSWORD, name: "Ada" },
    });
    expect(created.status).toBe(200);
    expect(created.body.customer).toEqual({ email: "ada@example.com", name: "Ada" });
    const header = created.headers.get("set-cookie")!;
    expect(header).toContain("HttpOnly");
    expect(header).toContain("SameSite=Lax");
    expect(header).toContain("Path=/");
    expect(header).toContain(`Max-Age=${7 * 24 * 3600}`);
    // A loopback http origin keeps no __Host- or Secure cookie; https gets both (see the spec).
    expect(header.startsWith("velune_session=")).toBe(true);
    const token = cookieOf(created.headers).split("=")[1]!;
    const dump = JSON.stringify(
      database().query("select data from docs where collection like 'customer%'").all(),
    );
    expect(dump).not.toContain(token);
    expect(dump).not.toContain(PASSWORD);
    expect(dump).toContain(sha256(token));
    expect(dump).toContain("$argon2id$");
    const me = await call("GET", "/api/session", { cookie: cookieOf(created.headers) });
    expect(me.body.customer.email).toBe("ada@example.com");
  });

  test("a taken email is 409, a short or long password 400, a bad email 400", async () => {
    await signUpCustomer("ada@example.com");
    const taken = await call("POST", "/api/customers", {
      body: { email: "ADA@example.com", password: PASSWORD },
    });
    expect([taken.status, taken.body.error]).toEqual([409, "email_taken"]);
    for (const password of ["short", "x".repeat(129)]) {
      const weak = await call("POST", "/api/customers", {
        body: { email: "bob@example.com", password },
      });
      expect([weak.status, weak.body.error]).toEqual([400, "weak_password"]);
    }
    const bad = await call("POST", "/api/customers", {
      body: { email: "not-an-email", password: PASSWORD },
    });
    expect(bad.status).toBe(400);
    expect(list<Customer>("customers")).toHaveLength(1);
  });

  test("an unknown email and a wrong password get the same 401 invalid_login", async () => {
    await signUpCustomer("ada@example.com");
    const wrong = await signIn("ada@example.com", "wrong password here");
    const unknown = await signIn("nobody@example.com", PASSWORD);
    expect(wrong).toMatchObject({ status: 401, body: { error: "invalid_login" } });
    expect(unknown).toMatchObject({ status: 401, body: wrong.body });
    expect(wrong.headers.get("set-cookie")).toBeNull();
    const right = await signIn("ada@example.com", PASSWORD);
    expect(right.status).toBe(200);
    expect(customerFromCookies(cookieOf(right.headers))?.email).toBe("ada@example.com");
  });

  test("ten failures from one address refuse it, the right password included", async () => {
    await signUpCustomer("ada@example.com");
    const ip = randomIp();
    for (let i = 0; i < 10; i++) await signIn("ada@example.com", `wrong ${i} password`, ip);
    const blocked = await signIn("ada@example.com", PASSWORD, ip);
    expect(blocked.status).toBe(429);
    expect(blocked.body.error).toBe("too_many_attempts");
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(blocked.headers.get("set-cookie")).toBeNull();
  });

  test("a burst of wrong passwords sent at once meets the same limit; right ones never count", async () => {
    await signUpCustomer("ada@example.com");
    const ip = randomIp();
    for (let i = 0; i < 15; i++)
      expect((await signIn("ada@example.com", PASSWORD, ip)).status).toBe(200);
    const burst = await Promise.all(
      Array.from({ length: 30 }, (_, i) => signIn("ada@example.com", `wrong ${i} password`, ip)),
    );
    const statuses = burst.map((answer) => answer.status);
    expect(statuses.filter((s) => s === 401)).toHaveLength(10);
    expect(statuses.filter((s) => s === 429)).toHaveLength(20);
    expect((await signIn("ada@example.com", PASSWORD, ip)).status).toBe(429);
  });

  test("ten failures on one account from many addresses refuse that account", async () => {
    await signUpCustomer("ada@example.com");
    await signUpCustomer("bob@example.com");
    for (let i = 0; i < 10; i++) await signIn("ada@example.com", `wrong ${i} password`);
    expect((await signIn("ada@example.com", PASSWORD)).status).toBe(429);
    expect((await signIn("bob@example.com", PASSWORD)).status).toBe(200);
  });

  test("right passwords count too: thirty sign-ins per address and /64 a quarter hour", async () => {
    await signUpCustomer("ada@example.com");
    for (let i = 0; i < SIGNINS_MAX; i++)
      expect((await signIn("ada@example.com", PASSWORD, `2001:db8:51::${i + 1}`)).status).toBe(200);
    const refused = await signIn("ada@example.com", PASSWORD, "2001:db8:51::ffff");
    expect(refused).toMatchObject({ status: 429, body: { error: "too_many_attempts" } });
    expect(refused.headers.get("set-cookie")).toBeNull();
    expect((await signIn("ada@example.com", PASSWORD, "2001:db8:52::1")).status).toBe(200);
  });

  test("an account keeps its twenty newest sessions", async () => {
    await signUpCustomer("ada@example.com");
    const cookies: string[] = [];
    for (let i = 0; i <= SESSIONS_PER_CUSTOMER; i++)
      cookies.push(cookieOf((await signIn("ada@example.com", PASSWORD)).headers));
    const signedIn = cookies.filter((cookie) => customerFromCookies(cookie)?.email);
    expect(signedIn).toEqual(cookies.slice(-SESSIONS_PER_CUSTOMER));
    expect(customerFromCookies(cookies[0] ?? "")).toBeUndefined();
  });

  test("a sign-in's email is never a key held in memory, however long", async () => {
    await signUpCustomer("ada@example.com");
    const before = trackedFailureKeys();
    const ip = randomIp();
    for (const email of [
      "x".repeat(200_000),
      `${"y".repeat(300)}@example.com`,
      "nobody@example.com",
    ])
      expect((await signIn(email, "wrong password here", ip)).status).toBe(401);
    // The address's own two counters (its failures, its attempts: F51), nothing per email.
    expect(trackedFailureKeys()).toBe(before + 2);
  });

  test("a flood of new addresses never frees a locked account for more guesses", async () => {
    await signUpCustomer("ada@example.com");
    for (let i = 0; i < 10; i++) await signIn("ada@example.com", `wrong ${i} password`);
    expect((await signIn("ada@example.com", PASSWORD)).status).toBe(429);
    // A taken email's sign-up hashes nothing and answers 409 at once: each new address only adds
    // its own counter, until the memory's 10,000 are full and the oldest give way.
    for (let i = 0; i < 10_050; i++)
      await signUpFrom(
        { email: "ada@example.com", password: PASSWORD },
        `10.${i >> 16}.${(i >> 8) & 255}.${i & 255}`,
      ).catch(() => undefined);
    expect(trackedFailureKeys()).toBeLessThanOrEqual(10_000);
    expect((await signIn("ada@example.com", PASSWORD)).status).toBe(429);
  });

  test("a browser the account signed in on still signs in once strangers used up its tries", async () => {
    await signUpCustomer("ada@example.com");
    await signUpCustomer("bob@example.com");
    const deviceOf = (headers: Headers) =>
      headers
        .getSetCookie()
        .map((line) => line.split(";")[0]!)
        .find((pair) => pair.startsWith("velune_device=")) ?? "";
    const from = (cookie: string, email: string, password: string) =>
      call("POST", "/api/session", { body: { email, password }, cookie });
    const ada = deviceOf((await signIn("ada@example.com", PASSWORD)).headers);
    const bob = deviceOf((await signIn("bob@example.com", PASSWORD)).headers);
    expect(ada).not.toBe("");
    for (let i = 0; i < 10; i++) await signIn("ada@example.com", `wrong ${i} password`);
    // A new browser meets the account's count, and so does another account's browser.
    expect((await signIn("ada@example.com", PASSWORD)).status).toBe(429);
    expect((await from(bob, "ada@example.com", PASSWORD)).status).toBe(429);
    const known = await from(ada, "ada@example.com", PASSWORD);
    expect(known.status).toBe(200);
    // The same token comes back, so the browser keeps its own count.
    expect(deviceOf(known.headers)).toBe(ada);
    // That count still holds: ten wrong passwords refuse the known browser too, from any address.
    for (let i = 0; i < 10; i++) await from(ada, "ada@example.com", `wrong ${i} password`);
    expect((await from(ada, "ada@example.com", PASSWORD)).status).toBe(429);
  });

  test("a browser that switches accounts keeps one token, and the accounts keep their other browsers", async () => {
    await signUpCustomer("ada@example.com");
    await signUpCustomer("bob@example.com");
    const deviceOf = (headers: Headers) =>
      headers
        .getSetCookie()
        .map((line) => line.split(";")[0] ?? "")
        .find((pair) => pair.startsWith("velune_device=")) ?? "";
    const from = (cookie: string, email: string, password: string) =>
      call("POST", "/api/session", { body: { email, password }, cookie });
    const phone = deviceOf((await signIn("ada@example.com", PASSWORD)).headers);
    const laptop = deviceOf((await signIn("ada@example.com", PASSWORD)).headers);
    expect(laptop).not.toBe(phone);
    // More switches than an account keeps browsers: each must reuse the laptop's one token.
    for (let i = 0; i < 12; i++) {
      expect(deviceOf((await from(laptop, "bob@example.com", PASSWORD)).headers)).toBe(laptop);
      expect(deviceOf((await from(laptop, "ada@example.com", PASSWORD)).headers)).toBe(laptop);
    }
    // A token this server never gave is replaced, not taken as a known browser.
    expect(
      deviceOf((await from("velune_device=made-up", "ada@example.com", PASSWORD)).headers),
    ).not.toBe("velune_device=made-up");
    for (let i = 0; i < 10; i++) await signIn("ada@example.com", `wrong ${i} password`);
    expect((await signIn("ada@example.com", PASSWORD)).status).toBe(429);
    expect((await from(phone, "ada@example.com", PASSWORD)).status).toBe(200);
    expect((await from(laptop, "ada@example.com", PASSWORD)).status).toBe(200);
    expect((await from(laptop, "bob@example.com", PASSWORD)).status).toBe(200);
  });

  test("an account's failure count leaves the database once its window ends", async () => {
    await signUpCustomer("ada@example.com");
    await signUpCustomer("bob@example.com");
    const idOf = (email: string) =>
      list<{ id: string; email: string }>("customers").find((c) => c.email === email)?.id ?? "";
    const ada = `account:${idOf("ada@example.com")}`;
    await signIn("ada@example.com", "wrong password one");
    expect(get("signin_failures", ada)).toBeDefined();
    try {
      setSystemTime(new Date(Date.now() + 16 * 60_000));
      // Any later count clears those whose window ended.
      await signIn("bob@example.com", "wrong password one");
      expect(get("signin_failures", ada)).toBeUndefined();
      expect(get("signin_failures", `account:${idOf("bob@example.com")}`)).toBeDefined();
    } finally {
      setSystemTime();
    }
  });

  test("strangers' failed sign-ins never refuse a password confirmation from a browser the account signed in on", async () => {
    await signUpCustomer("ada@example.com");
    // The browser keeps both cookies its sign-in set: the session and its own token.
    const cookies = (await signIn("ada@example.com", PASSWORD)).headers
      .getSetCookie()
      .map((line) => line.split(";")[0]!)
      .join("; ");
    const session = cookies.split("; ").find((pair) => pair.startsWith("velune_session="))!;
    for (let i = 0; i < 10; i++) await signIn("ada@example.com", `wrong ${i} password`);
    expect((await signIn("ada@example.com", PASSWORD)).status).toBe(429);
    const confirm = (cookie: string, password: string) =>
      call("POST", "/api/passkeys/register/options", { cookie, body: { confirm: { password } } });
    expect((await confirm(cookies, PASSWORD)).status).toBe(200);
    // The session alone, as a thief who took only it would send it, meets the account's count.
    expect((await confirm(session, PASSWORD)).status).toBe(429);
    // The browser's own count still holds: ten wrong confirmations refuse its right one.
    for (let i = 0; i < 10; i++)
      expect((await confirm(cookies, `wrong ${i} password`)).status).toBe(401);
    expect((await confirm(cookies, PASSWORD)).status).toBe(429);
  });

  test("sign-out deletes the session; an expired session reads as signed out", async () => {
    const { cookie } = await signUpCustomer();
    expect((await call("GET", "/api/account", { cookie })).status).toBe(200);
    const out = await call("DELETE", "/api/session", { cookie });
    expect(out.headers.get("set-cookie")).toContain("Max-Age=0");
    expect(await call("GET", "/api/account", { cookie })).toMatchObject({
      status: 401,
      body: { error: "sign_in_required" },
    });

    const again = (await signUpCustomer()).cookie;
    const id = sha256(again.split("=")[1]!);
    put("customer_sessions", id, {
      ...get<Record<string, unknown>>("customer_sessions", id)!,
      expiresAt: 1,
    });
    expect(customerFromCookies(again)).toBeUndefined();
  });

  // ADR-021: a chat payment needs a sign-in or a step-up under an hour old; anything older, or a
  // session stored before the timestamps existed, is not fresh.
  test("session freshness: an hour after the last proof, legacy sessions never", async () => {
    const { cookie } = await signUpCustomer();
    const id = sha256(cookie.split("=")[1]!);
    const now = Math.floor(Date.now() / 1000);
    expect(isSessionFresh(cookie, now)).toBe(true);
    expect(isSessionFresh(cookie, now + CHAT_PAY_FRESH_SECONDS + 1)).toBe(false);
    touchSessionConfirmation(cookie, now + 2 * CHAT_PAY_FRESH_SECONDS);
    expect(isSessionFresh(cookie, now + 2 * CHAT_PAY_FRESH_SECONDS + 60)).toBe(true);
    const {
      createdAt: _c,
      confirmedAt: _d,
      ...legacy
    } = get<Record<string, unknown>>("customer_sessions", id)!;
    put("customer_sessions", id, legacy);
    expect(customerFromCookies(cookie)).toBeDefined();
    expect(isSessionFresh(cookie, now)).toBe(false);
    expect(isSessionFresh(null, now)).toBe(false);
  });

  test("every account route needs the session; a bearer token is not one", async () => {
    const agent = await TestAgent.start("Bearer only");
    try {
      await agent.signIn();
      const bearer = { authorization: `Bearer ${agent.accessToken}` };
      for (const [method, path] of [
        ["GET", "/api/account"],
        ["POST", "/api/account/card-session"],
        ["POST", "/api/passkeys/register/options"],
      ] as const) {
        const answer = await call(method, path, { headers: bearer });
        expect([path, answer.status, answer.body.error]).toEqual([path, 401, "sign_in_required"]);
      }
    } finally {
      agent.stop();
    }
  });
});

// The authenticator behind STORED_BY_14_1_0: a P-256 key whose private scalar is the byte 01
// repeated, so no private key is written here, and a credential ID of the byte 02 repeated.
async function storedAuthenticator() {
  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey("01".repeat(32), "hex");
  const point = ecdh.getPublicKey();
  const jwk = {
    kty: "EC",
    crv: "P-256",
    x: point.subarray(1, 33).toString("base64url"),
    y: point.subarray(33).toString("base64url"),
  };
  const ecdsa = { name: "ECDSA", namedCurve: "P-256" };
  const d = ecdh.getPrivateKey().toString("base64url");
  const keys = {
    publicKey: await crypto.subtle.importKey("jwk", jwk, ecdsa, true, ["verify"]),
    privateKey: await crypto.subtle.importKey("jwk", { ...jwk, d }, ecdsa, true, ["sign"]),
  };
  return SoftAuthenticator.restore(PASSKEY_ORIGIN, keys, new Uint8Array(16).fill(2));
}

// The row the store wrote when that authenticator registered with @simplewebauthn/server 14.1.0,
// copied from the database before the upgrade; only customerId is left out.
const STORED_BY_14_1_0 = {
  id: "AgICAgICAgICAgICAgICAg",
  publicKey:
    "pQECAyYgASFYIG_wO5SSQc4drdQ1GeaWDgqFtBppoFwygQOqK84VlMoWIlggPE91OlW_AdxT9sCwx-7ni0DG_30lqW4igrmJzvccFEo",
  counter: 1,
  transports: ["internal"],
  createdAt: "2026-12-30T12:53:25.138Z",
};

describe("passkeys", () => {
  async function register(cookie: string, authenticator: SoftAuthenticator) {
    const options = await call("POST", "/api/passkeys/register/options", {
      cookie,
      body: { confirm: { password: PASSWORD } },
    });
    expect(options.status).toBe(200);
    const response = await authenticator.register(options.body.options);
    return call("POST", "/api/passkeys/register/verify", {
      cookie,
      body: { challengeId: options.body.challengeId, response },
    });
  }
  async function passkeySignIn(authenticator: SoftAuthenticator) {
    const options = await call("POST", "/api/passkeys/login/options", {});
    const response = await authenticator.login(options.body.options);
    return call("POST", "/api/passkeys/login/verify", {
      body: { challengeId: options.body.challengeId, response },
    });
  }
  const counterStored = () => list<Passkey>("passkeys").map((passkey) => passkey.counter);

  test("a passkey registered while signed in then signs in alone; its challenge is used once", async () => {
    const { cookie } = await signUpCustomer("ada@example.com");
    const authenticator = await SoftAuthenticator.create(PASSKEY_ORIGIN);
    const registered = await register(cookie, authenticator);
    expect(registered.status).toBe(200);
    expect(registered.body.passkeys).toHaveLength(1);
    const stored = JSON.stringify(list("passkeys"));
    expect(stored).toContain(authenticator.id);

    const options = await call("POST", "/api/passkeys/login/options", {});
    const response = await authenticator.login(options.body.options, "localhost");
    const body = { challengeId: options.body.challengeId, response };
    const signedIn = await call("POST", "/api/passkeys/login/verify", { body });
    expect(signedIn.status).toBe(200);
    expect(customerFromCookies(cookieOf(signedIn.headers))?.email).toBe("ada@example.com");
    const replay = await call("POST", "/api/passkeys/login/verify", { body });
    expect([replay.status, replay.body.error]).toEqual([401, "invalid_passkey"]);
  });

  test("registering needs a session, and a login challenge cannot register", async () => {
    expect((await call("POST", "/api/passkeys/register/options", {})).status).toBe(401);
    const { cookie } = await signUpCustomer();
    const authenticator = await SoftAuthenticator.create(PASSKEY_ORIGIN);
    const login = await call("POST", "/api/passkeys/login/options", {});
    const response = await authenticator.register({
      challenge: login.body.options.challenge,
      rp: { id: "localhost" },
    });
    const wrong = await call("POST", "/api/passkeys/register/verify", {
      cookie,
      body: { challengeId: login.body.challengeId, response },
    });
    expect([wrong.status, wrong.body.error]).toEqual([401, "invalid_passkey"]);
    expect(list("passkeys")).toHaveLength(0);
  });

  test("one client keeps at most twenty passkey sign-in starts; another client still starts one", async () => {
    // Thirty addresses of one IPv6 /64, each within its own rate: one client to the store (F44).
    const starts: string[] = [];
    for (let i = 1; i <= 30; i++) {
      const start = await call("POST", "/api/passkeys/login/options", {
        ip: `2001:db8:7:7::${i.toString(16)}`,
      });
      expect(start.status).toBe(200);
      starts.push(start.body.challengeId);
    }
    const stored = new Set(list<{ id: string }>("webauthn_challenges").map((row) => row.id));
    expect(starts.filter((id) => stored.has(id))).toEqual(starts.slice(10));
    // The oldest gave way: its sign-in is refused as expired, the newest are kept.
    const gone = await call("POST", "/api/passkeys/login/verify", {
      body: { challengeId: starts[0], response: {} },
    });
    expect([gone.status, gone.body.error]).toEqual([401, "invalid_passkey"]);
    expect(
      (await call("POST", "/api/passkeys/login/options", { ip: "198.51.100.20" })).status,
    ).toBe(200);
  });

  test("a key signed for another site, or unknown here, signs no one in", async () => {
    const { cookie } = await signUpCustomer();
    const authenticator = await SoftAuthenticator.create(PASSKEY_ORIGIN);
    await register(cookie, authenticator);
    const options = await call("POST", "/api/passkeys/login/options", {});
    const elsewhere = await authenticator.login(options.body.options, "evil.example");
    const refused = await call("POST", "/api/passkeys/login/verify", {
      body: { challengeId: options.body.challengeId, response: elsewhere },
    });
    expect([refused.status, refused.headers.get("set-cookie")]).toEqual([401, null]);

    const stranger = await SoftAuthenticator.create(PASSKEY_ORIGIN);
    const again = await call("POST", "/api/passkeys/login/options", {});
    const unknown = await call("POST", "/api/passkeys/login/verify", {
      body: {
        challengeId: again.body.challengeId,
        response: await stranger.login(again.body.options, "localhost"),
      },
    });
    expect(unknown.status).toBe(401);
  });

  test("a session alone cannot add a passkey: the password or an existing passkey confirms it", async () => {
    const { cookie } = await signUpCustomer();
    const options = (body?: unknown) =>
      call("POST", "/api/passkeys/register/options", { cookie, body });
    const refused = await options();
    expect([refused.status, refused.body.error]).toEqual([401, "confirmation_required"]);
    const wrong = await options({ confirm: { password: "not the password" } });
    expect([wrong.status, wrong.body.error]).toEqual([401, "invalid_login"]);
    const first = await SoftAuthenticator.create(PASSKEY_ORIGIN);
    expect((await register(cookie, first)).status).toBe(200);
    const confirmOptions = await call("POST", "/api/account/confirm/options", { cookie });
    const confirm = {
      challengeId: confirmOptions.body.challengeId,
      response: await first.login(confirmOptions.body.options),
    };
    const second = await options({ confirm });
    expect(second.status).toBe(200);
    expect(second.body.challengeId).toEqual(expect.any(String));
    expect(list("passkeys")).toHaveLength(1);
  });

  test("an account removes its own passkeys only", async () => {
    const ada = await signUpCustomer();
    const bob = await signUpCustomer();
    const authenticator = await SoftAuthenticator.create(PASSKEY_ORIGIN);
    await register(ada.cookie, authenticator);
    const path = `/api/passkeys/${authenticator.id}`;
    expect((await call("DELETE", path, { cookie: bob.cookie })).status).toBe(404);
    expect(list("passkeys")).toHaveLength(1);
    expect((await call("DELETE", path, { cookie: ada.cookie })).body.passkeys).toEqual([]);
  });

  // Synced passkeys (iCloud Keychain, Google Password Manager) never count: always 0.
  test("a passkey whose counter stays 0 registers and signs in again and again", async () => {
    const { cookie } = await signUpCustomer();
    const authenticator = await SoftAuthenticator.create(PASSKEY_ORIGIN);
    authenticator.behaviour = { counter: 0 };
    expect((await register(cookie, authenticator)).status).toBe(200);
    expect((await passkeySignIn(authenticator)).status).toBe(200);
    expect((await passkeySignIn(authenticator)).status).toBe(200);
    expect(counterStored()).toEqual([0]);
  });

  test("a passkey whose counter goes back signs no one in, and the stored counter stays", async () => {
    const { cookie } = await signUpCustomer();
    const authenticator = await SoftAuthenticator.create(PASSKEY_ORIGIN);
    authenticator.behaviour = { counter: 5 };
    expect((await register(cookie, authenticator)).status).toBe(200);
    expect(counterStored()).toEqual([5]);
    authenticator.behaviour = { counter: 3 };
    const refused = await passkeySignIn(authenticator);
    expect([refused.status, refused.body.error]).toEqual([401, "invalid_passkey"]);
    expect(refused.headers.get("set-cookie")).toBeNull();
    expect(counterStored()).toEqual([5]);
    authenticator.behaviour = { counter: 6 };
    expect((await passkeySignIn(authenticator)).status).toBe(200);
  });

  const FRAMED = { frame: { crossOrigin: true, topOrigin: "https://other.example" } };

  test("a passkey made inside another site's page is refused, and none is stored", async () => {
    const { cookie } = await signUpCustomer();
    const authenticator = await SoftAuthenticator.create(PASSKEY_ORIGIN);
    authenticator.behaviour = FRAMED;
    const refused = await register(cookie, authenticator);
    expect([refused.status, refused.body.error]).toEqual([401, "invalid_passkey"]);
    expect(list("passkeys")).toHaveLength(0);
    authenticator.behaviour = {};
    expect((await register(cookie, authenticator)).status).toBe(200);
  });

  test("a passkey used inside another site's page signs no one in", async () => {
    const { cookie } = await signUpCustomer();
    const authenticator = await SoftAuthenticator.create(PASSKEY_ORIGIN);
    expect((await register(cookie, authenticator)).status).toBe(200);
    authenticator.behaviour = FRAMED;
    const refused = await passkeySignIn(authenticator);
    expect([refused.status, refused.body.error]).toEqual([401, "invalid_passkey"]);
    expect(refused.headers.get("set-cookie")).toBeNull();
    authenticator.behaviour = {};
    expect((await passkeySignIn(authenticator)).status).toBe(200);
  });

  test("a confirmation signed without verifying the user is refused", async () => {
    const { cookie } = await signUpCustomer();
    const authenticator = await SoftAuthenticator.create(PASSKEY_ORIGIN);
    expect((await register(cookie, authenticator)).status).toBe(200);
    const confirmWith = async (userVerified: boolean) => {
      const options = await call("POST", "/api/account/confirm/options", { cookie });
      authenticator.behaviour = { userVerified };
      const response = await authenticator.login(options.body.options);
      const confirm = { challengeId: options.body.challengeId, response };
      return call("POST", "/api/passkeys/register/options", { cookie, body: { confirm } });
    };
    const refused = await confirmWith(false);
    expect([refused.status, refused.body.error]).toEqual([401, "invalid_passkey"]);
    expect((await confirmWith(true)).status).toBe(200);
  });

  test("a passkey stored by @simplewebauthn/server 14.1.0 still signs in", async () => {
    await signUpCustomer("ada@example.com");
    const customerId = list<Customer>("customers")[0]!.id;
    put<Passkey>("passkeys", STORED_BY_14_1_0.id, { ...STORED_BY_14_1_0, customerId });
    const authenticator = await storedAuthenticator();
    expect(authenticator.id).toBe(STORED_BY_14_1_0.id);
    authenticator.behaviour = { counter: STORED_BY_14_1_0.counter + 1 };
    const signedIn = await passkeySignIn(authenticator);
    expect(signedIn.status).toBe(200);
    expect(customerFromCookies(cookieOf(signedIn.headers))?.email).toBe("ada@example.com");
  });

  test("an ES384 passkey registers and signs in twice", async () => {
    const { cookie } = await signUpCustomer();
    const authenticator = await SoftAuthenticator.create(PASSKEY_ORIGIN, "ES384");
    expect((await register(cookie, authenticator)).status).toBe(200);
    expect((await passkeySignIn(authenticator)).status).toBe(200);
    expect((await passkeySignIn(authenticator)).status).toBe(200);
  });
});

// A UCP REST call with no token: what any caller holding an id can send.
async function rest(method: string, path: string, body?: unknown) {
  const answer = await handle(
    new Request(`${ORIGIN}/ucp/v1${path}`, {
      method,
      headers: {
        "content-type": "application/json",
        "ucp-agent": ucpAgent(),
        "request-id": crypto.randomUUID(),
        "x-forwarded-for": randomIp(),
        ...(method === "GET" ? {} : { "idempotency-key": crypto.randomUUID() }),
      },
      body: body ? JSON.stringify(body) : undefined,
    }),
  );
  return { status: answer.status, body: await answer.json() };
}

describe("agents act for an account", () => {
  let agent: TestAgent;
  beforeAll(async () => {
    agent = await TestAgent.start("Account agent");
  });
  afterAll(() => agent.stop());
  beforeEach(() => {
    agent.ip = randomIp();
    agent.customerCookie = "";
  });

  test("consent or a device code without a signed-in customer grants nothing", async () => {
    const { requestId } = await agent.authorize();
    const back = await agent.decide(requestId!, { cookie: "" });
    expect(back.pathname).toBe("/sign-in");
    expect(back.searchParams.get("next")).toBe(`/consent/${requestId}`);
    expect(grants()).toHaveLength(0);

    const verify = await handle(
      new Request(`${ORIGIN}/oauth/device/verify`, {
        method: "POST",
        body: new URLSearchParams({ user_code: "BCDF-GHJK" }),
      }),
    );
    const location = new URL(verify.headers.get("location")!);
    expect(location.pathname).toBe("/sign-in");
    expect(location.searchParams.get("next")).toBe("/device?user_code=BCDF-GHJK");

    // The same request, once signed in, is still there to approve.
    const approved = await agent.decide(requestId!);
    expect(approved.searchParams.get("code")).toBeTruthy();
    const [grant] = grants();
    expect(grant!.customerId).toBe(customerFromCookies(agent.customerCookie)!.id);
  });

  test("a grant without an account, made before accounts, authenticates nothing", async () => {
    await agent.signIn();
    const [grant] = grants();
    put("grants", grant!.id, { ...grant!, customerId: undefined });
    const answer = await agent.mcp("tools/list");
    expect(answer.status).toBe(401);
  });

  test("the agent sees the cards of its own account, looked up by that account's reference", async () => {
    await agent.signIn();
    const customer = customerFromCookies(agent.customerCookie)!;
    const { content } = await agent.tool("create_checkout", {
      checkout: { line_items: [{ item: { id: SOCKS }, quantity: 1 }] },
    });
    expect(content.payment.instruments).toHaveLength(1);
    expect(fake.lookups).toContain(customer.id);
    expect(fake.lookups.every((ref) => ref === customer.id)).toBe(true);
  });

  test("an account's agent takes a cart or checkout made without a token, never the contact a guest left on it", async () => {
    await agent.signIn();
    expect(agent.scope).toContain("profile");
    const account = customerFromCookies(agent.customerCookie)!;
    const guest = {
      email: "ada@example.com",
      first_name: "Ada",
      last_name: "Lovelace",
      phone_number: "+33612345678",
    };
    const line_items = [{ item: { id: SOCKS }, quantity: 1 }];
    const PII = /ada@example|Ada|Lovelace|612345678/;
    // A cart: its lines come along, its contact does not.
    const cart = await rest("POST", "/carts", { line_items, buyer: guest });
    const fromCart = await agent.tool("create_checkout", { checkout: { cart_id: cart.body.id } });
    expect(fromCart.content.line_items).toHaveLength(1);
    expect(JSON.stringify(fromCart.content)).not.toMatch(PII);
    expect(get<Checkout>("checkouts", fromCart.content.id)?.buyer).toBeUndefined();
    // A checkout, a contact typed at its link included: paying it makes it the account's, with
    // the account's contact on the checkout, the answer and the order.
    const open = await rest("POST", "/checkout-sessions", { line_items, buyer: guest });
    const seen = await agent.tool("get_checkout", { id: open.body.id });
    expect(JSON.stringify(seen.content)).not.toMatch(PII);
    const paid = await agent.tool("complete_checkout", {
      id: open.body.id,
      checkout: { payment: { instruments: [{ id: seen.content.payment.instruments[0].id }] } },
    });
    expect(paid.content.status).toBe("completed");
    const stored = get<Checkout>("checkouts", open.body.id)!;
    expect([stored.customerId, stored.buyer]).toEqual([account.id, undefined]);
    const order = get<{ buyer?: { email?: string } }>("orders", paid.content.order.id)!;
    expect(order.buyer?.email).toBe(account.email);
    const again = await agent.tool("get_checkout", { id: open.body.id });
    expect(JSON.stringify([paid.content, again.content, order])).not.toMatch(PII);
    // F32: a contact under the account's email, typed with no token, is no proof of the account:
    // anyone may type any email. It is dropped like any other guest's.
    const own = { ...guest, email: account.email.toUpperCase() };
    const mine = await rest("POST", "/checkout-sessions", { line_items, buyer: own });
    const kept = await agent.tool("complete_checkout", {
      id: mine.body.id,
      checkout: { payment: { instruments: [{ id: seen.content.payment.instruments[0].id }] } },
    });
    expect(kept.content.status).toBe("completed");
    expect(get<Checkout>("checkouts", mine.body.id)?.buyer).toBeUndefined();
    expect(JSON.stringify(kept.content)).not.toMatch(/Lovelace|612345678/);
  });

  test("a checkout an account took on the site is out of another account's agent's reach", async () => {
    const created = await rest("POST", "/checkout-sessions", {
      line_items: [{ item: { id: SOCKS }, quantity: 1 }],
    });
    const bob = await signUpCustomer();
    const claim = await call("POST", `/api/checkouts/${created.body.id}/claim`, {
      cookie: bob.cookie,
      body: {},
    });
    expect(claim.status).toBe(200);
    await agent.signIn();
    for (const [tool, args] of [
      ["get_checkout", {}],
      ["update_checkout", { checkout: { line_items: [{ item: { id: SOCKS }, quantity: 2 }] } }],
      ["complete_checkout", { checkout: { payment: { instruments: [] } } }],
      ["cancel_checkout", {}],
    ] as const)
      expect([tool, (await agent.tool(tool, { id: created.body.id, ...args })).isError]).toEqual([
        tool,
        true,
      ]);
    const kept = get<Checkout>("checkouts", created.body.id)!;
    expect([kept.customerId, kept.phase, kept.buyer?.email]).toEqual([
      customerFromCookies(bob.cookie)!.id,
      "open",
      bob.email,
    ]);
    // Without a token the id still reads its lines and status, and no buyer.
    const read = await rest("GET", `/checkout-sessions/${created.body.id}`);
    expect([read.status, read.body.buyer]).toEqual([200, undefined]);
  });

  test("one agent client signed in for two accounts keeps their checkouts and orders apart", async () => {
    await agent.signIn();
    const { content } = await agent.tool("create_checkout", {
      checkout: { line_items: [{ item: { id: SOCKS }, quantity: 1 }] },
    });
    const paid = await agent.tool("complete_checkout", {
      id: content.id,
      checkout: { payment: { instruments: [{ id: content.payment.instruments[0].id }] } },
    });
    const orderId = paid.content.order.id;
    const order = get<Record<string, unknown>>("orders", orderId)!;
    expect(order.customerId).toBe(customerFromCookies(agent.customerCookie)!.id);
    expect(order.channel).toBe("agent");

    agent.customerCookie = (await signUpCustomer()).cookie;
    await agent.signIn();
    expect((await agent.tool("get_checkout", { id: content.id })).isError).toBe(true);
    expect((await agent.tool("get_order", { id: orderId })).isError).toBe(true);
  });

  test("one agent client's Idempotency-Key never replays one account's answer to another", async () => {
    const create = () =>
      agent.tool("create_checkout", {
        meta: { "idempotency-key": "shared-key-1" },
        checkout: { line_items: [{ item: { id: SOCKS }, quantity: 1 }] },
      });
    await agent.signIn();
    const first = (await create()).content;
    expect((await create()).content.id).toBe(first.id);
    agent.customerCookie = (await signUpCustomer()).cookie;
    await agent.signIn();
    const second = (await create()).content;
    expect(second.id).not.toBe(first.id);
    expect(JSON.stringify(second)).not.toContain(first.id);
  });

  test("an account keeps seeing, and can revoke, an old agent however many grants came since", async () => {
    await agent.signIn();
    const [grant] = grants();
    for (let i = 0; i < 205; i++)
      put("grants", `grant_other_${i}`, { id: `grant_other_${i}`, customerId: "cus_someone_else" });
    const account = await call("GET", "/api/account", { cookie: agent.customerCookie });
    expect(account.body.agents.map((a: { id: string }) => a.id)).toEqual([grant!.id]);
    const revoked = await call("POST", `/api/account/grants/${grant!.id}`, {
      cookie: agent.customerCookie,
      body: { revoked: true },
    });
    expect(revoked.status).toBe(200);
    expect(get<{ revoked: boolean }>("grants", grant!.id)!.revoked).toBe(true);
  });

  test("another account cannot change this account's agents", async () => {
    await agent.signIn();
    const [grant] = grants();
    const other = await signUpCustomer();
    const changed = await call("POST", `/api/account/grants/${grant!.id}`, {
      cookie: other.cookie,
      body: { revoked: true },
    });
    expect(changed.status).toBe(404);
    expect(grants()[0]!.revoked).toBe(false);
    const own = await call("GET", "/api/account", { cookie: agent.customerCookie });
    expect(own.body.agents.map((a: { id: string }) => a.id)).toEqual([grant!.id]);
    expect((await call("GET", "/api/account", { cookie: other.cookie })).body.agents).toEqual([]);
  });
});

describe("web channel", () => {
  const checkoutBody = {
    lines: [{ variantId: SOCKS, quantity: 1 }],
    email: "ada@example.com",
    ...GUEST_FORM,
  };

  test("the browser API ignores a bearer token; the checkout is web and the session's", async () => {
    const agent = await TestAgent.start("Browser bearer");
    try {
      await agent.signIn();
      const ada = await signUpCustomer();
      const created = await call("POST", "/api/checkouts", {
        cookie: ada.cookie,
        headers: { authorization: `Bearer ${agent.accessToken}` },
        body: checkoutBody,
      });
      const checkout = get<Checkout>("checkouts", created.body.id)!;
      expect(checkout.channel).toBe("web");
      expect(checkout.clientId).toBeUndefined();
      expect(checkout.grantId).toBeUndefined();
      expect(checkout.customerId).toBe(customerFromCookies(ada.cookie)!.id);
      // And the protocol side does not reach it.
      expect((await agent.tool("get_checkout", { id: checkout.id })).isError).toBe(true);
    } finally {
      agent.stop();
    }
  });

  test("a shopper's checkout made before channels existed stays out of the protocol's reach", async () => {
    const { body } = await call("POST", "/api/checkouts", { body: checkoutBody });
    const { channel: _, ...legacy } = get<Checkout>("checkouts", body.id)!;
    put("checkouts", body.id, legacy);
    const answer = await handle(
      new Request(`${ORIGIN}/ucp/v1/checkout-sessions/${body.id}`, {
        headers: {
          "ucp-agent": ucpAgent(),
          "request-id": crypto.randomUUID(),
          "x-forwarded-for": randomIp(),
        },
      }),
    );
    expect(answer.status).toBe(404);
  });

  test("the buyer and saved cards show only to the checkout's own signed-in customer", async () => {
    const ada = await signUpCustomer();
    const bob = await signUpCustomer();
    const { body } = await call("POST", "/api/checkouts", {
      cookie: ada.cookie,
      body: checkoutBody,
    });
    const path = `/api/checkouts/${body.id}`;
    expect((await call("GET", path, { cookie: ada.cookie })).body.buyer.email).toBe(
      "ada@example.com",
    );
    expect((await call("GET", path, { cookie: bob.cookie })).body.buyer).toBeUndefined();
    expect((await call("GET", path)).body.buyer).toBeUndefined();

    const owner = await call("POST", `${path}/session`, { cookie: ada.cookie });
    expect(owner.body.storedCards).toBe(true);
    expect(fake.sessions.at(-1)!.shopperReference).toBe(customerFromCookies(ada.cookie)!.id);
    const stranger = await call("POST", `${path}/session`, { cookie: bob.cookie });
    expect(stranger.body.storedCards).toBe(false);
    expect(fake.sessions.at(-1)!.shopperReference).toBeUndefined();
  });

  test("a guest's checkout shows its buyer masked to whoever holds its link, and pays as a guest", async () => {
    const { body } = await call("POST", "/api/checkouts", { body: checkoutBody });
    // The link is all a guest's checkout asks for, so it never gives the contact back in full.
    const read = await call("GET", `/api/checkouts/${body.id}`);
    expect(read.body.buyer).toEqual({
      email: "a•••@example.com",
      first_name: "A•••",
      last_name: "L•••",
      phone_number: "•••78",
    });
    expect(JSON.stringify(read.body)).not.toMatch(/ada@example|Lovelace|612345678/);
    // The store itself keeps it whole: the order and the receipt need it.
    expect(get<Checkout>("checkouts", body.id)?.buyer?.email).toBe("ada@example.com");
    const session = await call("POST", `/api/checkouts/${body.id}/session`);
    expect(session.body.storedCards).toBe(false);
    expect(fake.sessions.at(-1)!.shopperReference).toBeUndefined();
  });

  test("an account that takes a guest's checkout brings its own contact and reads none of the guest's", async () => {
    // Anyone may open an account, so signing in must not turn a link into the guest's contact.
    for (const take of ["session", "express-session", "claim"]) {
      const { body } = await call("POST", "/api/checkouts", { body: checkoutBody });
      const path = `/api/checkouts/${body.id}`;
      const mallory = await signUpCustomer();
      const taken = await call("POST", `${path}/${take}`, { cookie: mallory.cookie, body: {} });
      expect([take, taken.status]).toEqual([take, 200]);
      const read = await call("GET", path, { cookie: mallory.cookie });
      expect(read.body.buyer).toEqual({ email: mallory.email, first_name: "Test shopper" });
      const stored = get<Checkout>("checkouts", body.id)!;
      expect(stored.customerId).toBe(customerFromCookies(mallory.cookie)!.id);
      expect(JSON.stringify([taken.body, read.body, stored.buyer])).not.toMatch(
        /ada@example|Ada|Lovelace|612345678|12 34 56 78/,
      );
    }
    // F32: a guest contact under an account's email is no proof of that account, since sign-up
    // confirms no email: whoever made the account brings its own contact, and the rest is asked.
    const ada = await signUpCustomer();
    const { body } = await call("POST", "/api/checkouts", {
      body: { ...checkoutBody, email: ada.email.toUpperCase() },
    });
    await call("POST", `/api/checkouts/${body.id}/claim`, { cookie: ada.cookie, body: {} });
    expect(get<Checkout>("checkouts", body.id)?.buyer).toEqual({
      email: ada.email,
      first_name: "Test shopper",
    });
  });

  test("a signed-in viewer's own address on a checkout no account holds reads whole to them alone", async () => {
    const ada = await signUpCustomer();
    const { body } = await call("POST", "/api/checkouts", { body: { lines: checkoutBody.lines } });
    const path = `/api/checkouts/${body.id}`;
    const set = await call("POST", `${path}/email`, {
      cookie: ada.cookie,
      body: { email: ada.email },
    });
    expect([set.status, set.body.buyer.email]).toEqual([200, ada.email]);
    expect((await call("GET", path)).body.buyer.email).toBe(`s•••@example.com`);
    const bob = await signUpCustomer();
    expect((await call("GET", path, { cookie: bob.cookie })).body.buyer.email).toBe(
      "s•••@example.com",
    );
  });

  test("a signed-in viewer's email brings none of a guest's name or phone under their account", async () => {
    // An agent left a name and a phone and no email. A matching email reads as "the same person"
    // when an account takes the checkout, so the viewer's own email must not join a guest's rest.
    for (const take of ["session", "express-session", "claim"]) {
      const made = await rest("POST", "/checkout-sessions", {
        line_items: [{ item: { id: SOCKS }, quantity: 1 }],
        buyer: { first_name: "Ada", last_name: "Lovelace", phone_number: "+33612345678" },
      });
      expect(get<Checkout>("checkouts", made.body.id)?.buyer?.last_name).toBe("Lovelace");
      const path = `/api/checkouts/${made.body.id}`;
      const mallory = await signUpCustomer();
      const set = await call("POST", `${path}/email`, {
        cookie: mallory.cookie,
        body: { email: mallory.email },
      });
      expect([take, set.status]).toEqual([take, 200]);
      const taken = await call("POST", `${path}/${take}`, { cookie: mallory.cookie, body: {} });
      expect([take, taken.status]).toEqual([take, 200]);
      const read = await call("GET", path, { cookie: mallory.cookie });
      const stored = get<Checkout>("checkouts", made.body.id)!;
      expect(stored.customerId).toBe(customerFromCookies(mallory.cookie)!.id);
      expect(stored.buyer?.email).toBe(mallory.email);
      expect(JSON.stringify([set.body, taken.body, read.body, stored.buyer])).not.toMatch(
        /Ada|Lovelace|612345678/,
      );
    }
  });

  test("an agent's checkout made without a token gives its buyer to the request that set it, and to no reader", async () => {
    const buyer = { email: "ada@example.com", first_name: "Ada", last_name: "Lovelace" };
    const line_items = [{ item: { id: SOCKS }, quantity: 1 }];
    const created = await rest("POST", "/checkout-sessions", { line_items, buyer });
    expect([created.status, created.body.buyer]).toEqual([201, buyer]);
    const id = created.body.id as string;
    const read = await rest("GET", `/checkout-sessions/${id}`);
    expect([read.status, read.body.buyer]).toEqual([200, undefined]);
    expect(read.body.status).toBe("ready_for_complete");
    // An update that names no buyer, or part of one, is not the request that set it.
    const lines = await rest("PUT", `/checkout-sessions/${id}`, { line_items });
    expect([lines.status, lines.body.buyer]).toEqual([200, undefined]);
    const renamed = await rest("PUT", `/checkout-sessions/${id}`, {
      line_items,
      buyer: { ...buyer, first_name: "Augusta" },
    });
    expect(renamed.body.buyer).toEqual({ ...buyer, first_name: "Augusta" });
    // What the shopper types at the link stays out of the protocol's answers too.
    const bare = await rest("POST", "/checkout-sessions", { line_items });
    const typed = await call("POST", `/api/checkouts/${bare.body.id}/email`, {
      body: { email: "guest@example.com", ...GUEST_FORM },
    });
    expect(typed.status).toBe(200);
    const after = await rest("GET", `/checkout-sessions/${bare.body.id}`);
    expect(after.body.buyer).toBeUndefined();
    expect(JSON.stringify(after.body)).not.toMatch(/guest@example|Lovelace|612345678/);
    // A cart the same: its buyer answers the request that carried it only.
    const cart = await rest("POST", "/carts", { line_items, buyer });
    expect([cart.status, cart.body.buyer]).toEqual([201, buyer]);
    expect((await rest("GET", `/carts/${cart.body.id}`)).body.buyer).toBeUndefined();
  });

  test("once an account took a checkout made without a token, a caller with no token only reads it", async () => {
    // ADR-031, decision 6: the id alone no longer changes, cancels or pays what an account holds.
    const line_items = [{ item: { id: SOCKS }, quantity: 1 }];
    const made = await rest("POST", "/checkout-sessions", {
      line_items,
      buyer: { email: "ada@example.com" },
    });
    const id = made.body.id as string;
    const ada = await signUpCustomer();
    const taken = await call("POST", `/api/checkouts/${id}/claim`, {
      cookie: ada.cookie,
      body: {},
    });
    expect(taken.status).toBe(200);
    const before = get<Checkout>("checkouts", id)!;
    const read = await rest("GET", `/checkout-sessions/${id}`);
    expect([read.status, read.body.buyer]).toEqual([200, undefined]);
    const attempts: [string, string, unknown][] = [
      ["PUT", `/checkout-sessions/${id}`, { line_items: [{ item: { id: SOCKS }, quantity: 3 }] }],
      ["POST", `/checkout-sessions/${id}/complete`, {}],
      ["POST", `/checkout-sessions/${id}/cancel`, {}],
    ];
    for (const [method, path, body] of attempts) {
      const refused = await rest(method, path, body);
      expect([path, refused.status, refused.body.messages[0].code]).toEqual([
        path,
        401,
        "identity_required",
      ]);
    }
    const after = get<Checkout>("checkouts", id)!;
    expect([after.phase, after.lines, after.customerId]).toEqual([
      before.phase,
      before.lines,
      before.customerId,
    ]);
  });

  test("a checkout handed over without an email takes one at its link, once", async () => {
    const { body } = await call("POST", "/api/checkouts", {
      body: { lines: checkoutBody.lines },
    });
    const path = `/api/checkouts/${body.id}`;
    const before = await call("GET", path);
    expect(before.body.status).toBe("incomplete");
    expect(before.body.messages.map((m: { code: string }) => m.code)).toEqual([
      "missing_buyer_email",
    ]);
    for (const email of ["", "   ", "not-an-email", 42])
      expect((await call("POST", `${path}/email`, { body: { email } })).status).toBe(400);
    // A guest's email comes with a first name, a last name and a phone, or nothing is kept.
    const alone = await call("POST", `${path}/email`, { body: { email: "guest@example.com" } });
    expect([alone.status, alone.body.code]).toEqual([400, "invalid_buyer_details"]);
    expect((await call("GET", path)).body.buyer?.email).toBeUndefined();
    const saved = await call("POST", `${path}/email`, {
      body: { email: " guest@example.com ", ...GUEST_FORM },
    });
    expect(saved.status).toBe(200);
    expect(saved.body.needsGuestDetails).toBe(false);
    expect(saved.body.status).not.toBe("incomplete");
    expect(saved.body.buyer.email).toBe("g•••@example.com");
    expect(get<Checkout>("checkouts", saved.body.id)?.buyer?.email).toBe("guest@example.com");
    const again = await call("POST", `${path}/email`, {
      body: { email: "other@example.com", ...GUEST_FORM },
    });
    expect(again.status).toBe(409);
    expect((await call("GET", path)).body.buyer.email).toBe("g•••@example.com");
    expect(get<Checkout>("checkouts", saved.body.id)?.buyer?.email).toBe("guest@example.com");
  });

  test("another account's checkout, or one with an email, cannot take one", async () => {
    const ada = await signUpCustomer();
    const bob = await signUpCustomer();
    const { body } = await call("POST", "/api/checkouts", {
      cookie: ada.cookie,
      body: { lines: checkoutBody.lines },
    });
    const path = `/api/checkouts/${body.id}/email`;
    const email = { email: "mallory@example.com" };
    expect((await call("POST", path, { cookie: bob.cookie, body: email })).status).toBe(404);
    // No session: asked to sign in (ADR-031, decision 6), and still nothing is taken.
    const signedOut = await call("POST", path, { body: email });
    expect([signedOut.status, signedOut.body.code]).toEqual([401, "sign_in_required"]);
    expect(get<Checkout>("checkouts", body.id)?.buyer?.email).toBeUndefined();
    // Ada's own checkout has her account's email already.
    expect((await call("POST", path, { cookie: ada.cookie, body: email })).status).toBe(409);
  });

  test(`at most ${SESSIONS_PER_MINUTE} Drop-in or card-save sessions a minute per address`, async () => {
    const ip = randomIp();
    const { body } = await call("POST", "/api/checkouts", { body: checkoutBody });
    for (let i = 0; i < SESSIONS_PER_MINUTE; i++)
      expect((await call("POST", `/api/checkouts/${body.id}/session`, { ip })).status).toBe(200);
    const limited = await call("POST", `/api/checkouts/${body.id}/session`, { ip });
    expect([limited.status, limited.body.error]).toEqual([429, "rate_limited"]);
    const { cookie } = await signUpCustomer();
    expect((await call("POST", "/api/account/card-session", { cookie, ip })).status).toBe(429);
    expect((await call("POST", "/api/account/card-session", { cookie })).status).toBe(200);
  });

  // F12: making a checkout writes a document and a trace row, so it spends the same budget.
  test(`at most ${SESSIONS_PER_MINUTE} checkouts a minute per address`, async () => {
    const ip = randomIp();
    for (let i = 0; i < SESSIONS_PER_MINUTE; i++)
      expect((await call("POST", "/api/checkouts", { body: checkoutBody, ip })).status).toBe(200);
    const limited = await call("POST", "/api/checkouts", { body: checkoutBody, ip });
    expect([limited.status, limited.body.error]).toEqual([429, "rate_limited"]);
    // The budget is the address's: another address still makes one.
    const other = await call("POST", "/api/checkouts", { body: checkoutBody, ip: randomIp() });
    expect(other.status).toBe(200);
  });

  test("the Back Office filters by channel", async () => {
    await call("POST", "/api/checkouts", { body: checkoutBody });
    await handle(
      new Request(`${ORIGIN}/ucp/v1/checkout-sessions`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "ucp-agent": ucpAgent(),
          "request-id": crypto.randomUUID(),
          "idempotency-key": crypto.randomUUID(),
          "x-forwarded-for": randomIp(),
        },
        body: JSON.stringify({ line_items: [{ item: { id: SOCKS }, quantity: 1 }] }),
      }),
    );
    expect(
      backOfficeView()
        .checkouts.map((c) => c.channel)
        .sort(),
    ).toEqual(["agent", "web"]);
    expect(backOfficeView("web").checkouts.map((c) => c.channel)).toEqual(["web"]);
    expect(backOfficeView("agent").checkouts.map((c) => c.channel)).toEqual(["agent"]);
  });

  test("Adyen 3DS return bridge converts GET and cross-site POST to 303 same-origin GET and scopes refs", async () => {
    const getRes = await handle(
      new Request(`${ORIGIN}/api/return?to=/account&ref=cardsave_1&redirectResult=abc`),
    );
    expect(getRes.status).toBe(303);
    expect(getRes.headers.get("location")).toBe(
      `${ORIGIN}/account?redirectResult=abc&ref=cardsave_1`,
    );

    const postRes = await handle(
      new Request(`${ORIGIN}/api/return?to=/checkout/chk_123&ref=chk_123-s1`, {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          "sec-fetch-site": "cross-site",
        },
        body: "redirectResult=xyz",
      }),
    );
    expect(postRes.status).toBe(303);
    expect(postRes.headers.get("location")).toBe(
      `${ORIGIN}/checkout/chk_123?redirectResult=xyz&ref=chk_123-s1`,
    );

    for (const bad of ["https://evil.example", "//evil.example", "/sign-in", "/oauth/decision"]) {
      const denied = await handle(
        new Request(`${ORIGIN}/api/return?to=${encodeURIComponent(bad)}&redirectResult=x`),
      );
      expect(denied.status).toBe(400);
    }

    const { cookie } = await signUpCustomer("cardowner@example.com");
    const customer = customerFromCookies(cookie)!;
    const other = customerFromCookies((await signUpCustomer("other@example.com")).cookie)!;
    const cardSession = await call("POST", "/api/account/card-session", { cookie });
    expect(cardSession.status).toBe(200);
    const cardReturnUrl = new URL(fake.sessions.at(-1)!.returnUrl);
    expect(cardReturnUrl.pathname).toBe("/api/return");
    const cardRef = cardReturnUrl.searchParams.get("ref") ?? undefined;
    expect(sessionIdForReference(cardRef, { customerId: customer.id })).toBe(cardSession.body.id);
    expect(sessionIdForReference(cardRef, { customerId: other.id })).toBeUndefined();
    expect(sessionIdForReference("cardsave_missing", { customerId: customer.id })).toBeUndefined();

    const chk = await call("POST", "/api/checkouts", { body: checkoutBody });
    const chkSession = await call("POST", `/api/checkouts/${chk.body.id}/session`);
    const chkReturnUrl = new URL(fake.sessions.at(-1)!.returnUrl);
    expect(chkReturnUrl.pathname).toBe("/api/return");
    const chkRef = chkReturnUrl.searchParams.get("ref") ?? undefined;
    expect(sessionIdForReference(chkRef, { checkoutId: chk.body.id })).toBe(chkSession.body.id);
    expect(sessionIdForReference(chkRef, { checkoutId: "chk_other" })).toBeUndefined();
  });
});
