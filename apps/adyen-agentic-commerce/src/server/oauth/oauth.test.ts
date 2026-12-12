// OAuth for agents: authorization code with PKCE S256, private_key_jwt client assertions,
// consent that can only narrow, single-use codes and rotating refresh tokens.
// Spec: knowledge/components/adyen-agentic-commerce.md
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  setSystemTime,
  spyOn,
  test,
} from "bun:test";
import dns from "node:dns/promises";
import fs from "node:fs";
import { SignJWT, UnsecuredJWT } from "jose";
import { handle } from "../api";
import {
  ACTIVE_GRANTS_PER_ACCOUNT,
  AUTH_REQUESTS_MAX,
  AUTH_REQUESTS_PER_ADDRESS,
  type Client,
  DEVICE_GRANT,
  grants,
  pendingRequest,
  registerClient,
  SPEND_LIMIT_MAX,
  updateGrant,
} from "./oauth";
import { UNUSED_CLIENTS_MAX } from "./clients";
import { customerFromCookies } from "../accounts/customers";
import { holdReservation, releaseReservation } from "../commerce/payment";
import type { PaymentRecord } from "../commerce/model";
import { count, database, get, put } from "../core/db";
import { freshStore, MCP, ORIGIN, randomIp, signUpCustomer, TestAgent } from "../testing/agent";
import { ucpAgent } from "../testing/platform";
import { recentTrace } from "../core/trace";
import { sha256b64url } from "../core/util";

const VERIFIER = "verifier-verifier-verifier-verifier-0123456789";
const clientsOfKind = (kind: Client["kind"]) =>
  database()
    .query<{ n: number }, { kind: string }>(
      "select count(*) as n from docs where collection = 'clients' and json_extract(data, '$.kind') = $kind",
    )
    .get({ kind })?.n;
let agent: TestAgent;

beforeAll(async () => {
  agent = await TestAgent.start("OAuth agent");
});
afterAll(() => agent.stop());
beforeEach(() => {
  freshStore();
  agent.ip = randomIp();
});

async function code(
  params: Record<string, string> = {},
  decision: Parameters<TestAgent["decide"]>[1] = {},
) {
  const { requestId } = await agent.authorize(params);
  if (!requestId) throw new Error("no consent request");
  const back = await agent.decide(requestId, decision);
  return back.searchParams.get("code")!;
}

const exchange = (c: string, extra: Record<string, string> = {}, assertion?: string) =>
  agent.token(
    {
      grant_type: "authorization_code",
      code: c,
      redirect_uri: agent.redirectUri,
      code_verifier: VERIFIER,
      ...extra,
    },
    assertion,
  );

// The status /mcp gives a bearer token: 200, or 401 once it no longer authenticates.
async function mcpWith(accessToken: string) {
  agent.accessToken = accessToken;
  agent.delegation = await agent.makeDelegation();
  return (await agent.mcp("ping")).status;
}

// The token endpoint's reuse rows for a grant (RFC 9700 §4.14.2, RFC 6749 §4.1.2).
const reuseRows = (grantId: string, event: string) =>
  recentTrace(150, grantId).filter((t) => (t.detail as { event?: string }).event === event);

describe("authorize", () => {
  test("a valid request reaches the shopper's consent page", async () => {
    const { response, location, requestId } = await agent.authorize();
    expect(response.status).toBe(302);
    expect(location.pathname).toBe(`/consent/${requestId}`);
  });

  test("an unknown scope goes back to the client as invalid_scope, with state and iss", async () => {
    const { location } = await agent.authorize({ scope: "ucp:checkout admin" });
    expect(location.href.startsWith(agent.redirectUri)).toBe(true);
    expect(location.searchParams.get("error")).toBe("invalid_scope");
    expect(location.searchParams.get("state")).toBe("state-1");
    expect(location.searchParams.get("iss")).toBe(ORIGIN);
  });

  test("PKCE is required", async () => {
    const { location } = await agent.authorize({ code_challenge: "" });
    expect(location.searchParams.get("error")).toBe("invalid_request");
  });

  test("PKCE plain is refused", async () => {
    const { location } = await agent.authorize({ code_challenge_method: "plain" });
    expect(location.searchParams.get("error")).toBe("invalid_request");
  });

  test("an unregistered redirect_uri is refused here, never redirected to", async () => {
    const { response } = await agent.authorize({ redirect_uri: "http://127.0.0.1:1/elsewhere" });
    expect(response.status).toBe(400);
    expect(response.headers.get("location")).toBeNull();
  });

  test("a client id that is plain http off loopback is refused", async () => {
    const { response } = await agent.authorize({ client_id: "http://agent.example/client.json" });
    expect(response.status).toBe(400);
    expect(await response.text()).toContain("invalid_client");
  });

  test("a shopper who declines sends access_denied", async () => {
    const { requestId } = await agent.authorize();
    const back = await agent.decide(requestId!, { approve: false });
    expect(back.searchParams.get("error")).toBe("access_denied");
    expect(back.searchParams.get("code")).toBeNull();
  });

  test("a consent request is answered once", async () => {
    const { requestId } = await agent.authorize();
    await agent.decide(requestId!);
    const again = await handle(
      new Request(`${ORIGIN}/oauth/decision`, {
        method: "POST",
        headers: { cookie: agent.customerCookie },
        body: new URLSearchParams({ request: requestId!, decision: "approve" }),
      }),
    );
    expect(again.status).toBe(400);
  });

  test("a code_challenge that is not an S256 challenge goes back as invalid_request", async () => {
    const s256 = sha256b64url(VERIFIER);
    for (const challenge of ["x".repeat(7000), `${s256}=`, s256.slice(1), `${s256.slice(1)}+`]) {
      const { location, requestId } = await agent.authorize({ code_challenge: challenge });
      expect(requestId).toBeUndefined();
      expect(location.searchParams.get("error")).toBe("invalid_request");
      expect(location.searchParams.get("state")).toBe("state-1");
    }
    expect(count("auth_requests")).toBe(0);
  });

  test("a state of 2048 characters reaches consent; a longer one is invalid_request", async () => {
    expect((await agent.authorize({ state: "s".repeat(2048) })).requestId).toBeDefined();
    const { location, requestId } = await agent.authorize({ state: "s".repeat(7000) });
    expect(requestId).toBeUndefined();
    expect(location.searchParams.get("error")).toBe("invalid_request");
    expect(count("auth_requests")).toBe(1);
  });

  test("the authorization endpoint shares the agents' limit per address", async () => {
    for (let i = 0; i < 240; i++) expect((await agent.authorize()).response.status).toBe(302);
    const { response } = await agent.authorize();
    expect(response.status).toBe(429);
    expect(Number(response.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(count("auth_requests")).toBe(AUTH_REQUESTS_PER_ADDRESS);
  });

  // Under the agents' limit one address could start 2,400 requests in one lifetime and hold the
  // whole store: each address holds a share, and another address still signs in.
  test("one address holds at most its share of open consent requests", async () => {
    const own = agent.ip;
    try {
      for (let i = 0; i < AUTH_REQUESTS_PER_ADDRESS; i++)
        expect((await agent.authorize()).requestId).toBeDefined();
      const { location, requestId } = await agent.authorize();
      expect(requestId).toBeUndefined();
      expect(location.searchParams.get("error")).toBe("temporarily_unavailable");
      expect(location.searchParams.get("state")).toBe("state-1");
      agent.ip = randomIp();
      expect((await agent.authorize()).requestId).toBeDefined();
      expect(count("auth_requests")).toBe(AUTH_REQUESTS_PER_ADDRESS + 1);
      // The share counts a hash: no consent request keeps the address itself.
      const stored = database()
        .query<{ data: string }, Record<string, never>>(
          "select data from docs where collection = 'auth_requests'",
        )
        .all({});
      expect(stored.some(({ data }) => data.includes(own) || data.includes(agent.ip))).toBe(false);
    } finally {
      agent.ip = own;
    }
  });

  test("the store holds a bounded number of consent requests, whatever the addresses", async () => {
    const live = { expiresAt: Math.floor(Date.now() / 1000) + 600 };
    for (let i = 0; i < AUTH_REQUESTS_MAX; i++) put("auth_requests", `flood-${i}`, live);
    const { location, requestId } = await agent.authorize();
    expect(requestId).toBeUndefined();
    expect(location.href.startsWith(agent.redirectUri)).toBe(true);
    expect(location.searchParams.get("error")).toBe("temporarily_unavailable");
    expect(location.searchParams.get("state")).toBe("state-1");
    expect(count("auth_requests")).toBe(AUTH_REQUESTS_MAX);
  });

  test("an expired or answered consent request is deleted when the next one is stored", async () => {
    try {
      // Started 11 minutes ago: past its 600 s.
      setSystemTime(new Date(Date.now() - 11 * 60_000));
      const { requestId: expired } = await agent.authorize();
      setSystemTime();
      const { requestId: answered } = await agent.authorize();
      await agent.decide(answered!);
      const { requestId: fresh } = await agent.authorize();
      expect(get("auth_requests", expired!)).toBeUndefined();
      expect(get("auth_requests", answered!)).toBeUndefined();
      expect(pendingRequest(fresh!)).toBeDefined();
      expect(count("auth_requests")).toBe(1);
    } finally {
      setSystemTime();
    }
  });
});

describe("consent", () => {
  // An active grant keeps its client from being dropped, and registering is open to anyone.
  test("one account connects at most ACTIVE_GRANTS_PER_ACCOUNT agents at once", async () => {
    agent.customerCookie = (await signUpCustomer(undefined, agent.ip)).cookie;
    const customerId = customerFromCookies(agent.customerCookie)!.id;
    const grant = (id: string, clientId: string, revoked = false) =>
      put("grants", id, {
        id,
        clientId,
        clientName: "Other",
        customerId,
        scopes: ["ucp:checkout"],
        spendLimit: 0,
        spent: 0,
        revoked,
        createdAt: new Date().toISOString(),
      });
    // At the cap: the agent's own grant and 99 others, plus a revoked one that does not count.
    grant("own", agent.clientId);
    for (let n = 1; n < ACTIVE_GRANTS_PER_ACCOUNT; n++) grant(`other-${n}`, `mcp_other_${n}`);
    grant("gone", "mcp_gone", true);
    const decision = (requestId: string) =>
      handle(
        new Request(`${ORIGIN}/oauth/decision`, {
          method: "POST",
          headers: { cookie: agent.customerCookie },
          body: new URLSearchParams({
            request: requestId,
            decision: "approve",
            scope: "ucp:checkout",
            spend_limit_eur: "0",
          }),
        }),
      );
    const codeIn = (response: Response) =>
      new URL(response.headers.get("location") ?? ORIGIN).searchParams.get("code");
    // A consent that widens a grant the agent already holds is not a new agent.
    expect(codeIn(await decision((await agent.authorize()).requestId!))).toBeTruthy();
    const second = await TestAgent.start("Second agent");
    try {
      const { requestId } = await second.authorize();
      const refused = await decision(requestId!);
      expect((await refused.json()).error).toBe("access_denied");
      expect(grants().filter((g) => g.clientId === second.clientId)).toEqual([]);
      // Refused before the request is used: once one is disconnected, the same consent works.
      expect(pendingRequest(requestId!)).toBeDefined();
      grant("other-1", "mcp_other_1", true);
      expect(codeIn(await decision(requestId!))).toBeTruthy();
    } finally {
      second.stop();
    }
  });

  test("the shopper can narrow the scopes", async () => {
    const { status, body } = await exchange(await code({}, { scopes: ["ucp:checkout"] }));
    expect(status).toBe(200);
    expect(body.scope).toBe("ucp:checkout");
  });

  test("the shopper cannot widen the scopes the agent asked for", async () => {
    const { body } = await exchange(
      await code({ scope: "ucp:checkout" }, { scopes: ["ucp:checkout", "ucp:pay"] }),
    );
    expect(body.scope).toBe("ucp:checkout");
  });

  test("the spend limit is capped at 1000 EUR", async () => {
    await exchange(await code({}, { spendLimitEur: 50_000 }));
    expect(grants()[0]!.spendLimit).toBe(100_000);
  });
});

describe("token endpoint", () => {
  test("a code, the verifier and a signed assertion give tokens", async () => {
    const { status, body } = await exchange(await code());
    expect(status).toBe(200);
    expect(body.token_type).toBe("Bearer");
    expect(body.access_token).toStartWith("at_");
    expect(body.refresh_token).toStartWith("rt_");
  });

  test("a wrong verifier fails and burns the code", async () => {
    const c = await code();
    expect(
      (await exchange(c, { code_verifier: "wrong-wrong-wrong-wrong-wrong-wrong-wrong-0000" })).body
        .error,
    ).toBe("invalid_grant");
    expect((await exchange(c)).body.error).toBe("invalid_grant");
  });

  test("a code is single use", async () => {
    const c = await code();
    expect((await exchange(c)).status).toBe(200);
    const again = await exchange(c);
    expect(again.status).toBe(400);
    expect(again.body.error).toBe("invalid_grant");
  });

  test("a code replayed after it gave tokens ends the grant and every token it gave", async () => {
    const c = await code();
    const first = (await exchange(c)).body;
    expect(await mcpWith(first.access_token!)).toBe(200);
    const again = await exchange(c);
    // The same refusal as any used code: the answer tells the replayer nothing.
    expect([again.status, again.body.error, again.body.error_description]).toEqual([
      400,
      "invalid_grant",
      "Code is invalid, used or expired",
    ]);
    const [grant, ...none] = grants();
    expect(none).toEqual([]);
    expect(grant?.revoked).toBe(true);
    expect(await mcpWith(first.access_token!)).toBe(401);
    expect(
      (await agent.token({ grant_type: "refresh_token", refresh_token: first.refresh_token! })).body
        .error,
    ).toBe("invalid_grant");
    expect(reuseRows(grant!.id, "code_reuse_detected")).toMatchObject([
      { channel: "oauth", path: "/oauth/token", status: 400, ref: grant!.id },
    ]);
  });

  test("a code burned without giving tokens, presented again, ends nothing", async () => {
    // An earlier sign-in of the same agent on the same account: the same grant (ADR-031).
    const live = (await exchange(await code())).body;
    const c = await code();
    expect(grants()).toHaveLength(1);
    expect(
      (await exchange(c, { code_verifier: "wrong-wrong-wrong-wrong-wrong-wrong-wrong-0000" })).body
        .error,
    ).toBe("invalid_grant");
    expect((await exchange(c)).body.error).toBe("invalid_grant");
    const [grant] = grants();
    expect(grant?.revoked).toBe(false);
    expect(await mcpWith(live.access_token!)).toBe(200);
    const refreshed = await agent.token({
      grant_type: "refresh_token",
      refresh_token: live.refresh_token!,
    });
    expect(refreshed.status).toBe(200);
    expect(reuseRows(grant!.id, "code_reuse_detected")).toEqual([]);
  });

  test("the redirect_uri must match the one the code was issued for", async () => {
    expect(
      (await exchange(await code(), { redirect_uri: `${agent.redirectUri}/other` })).body.error,
    ).toBe("invalid_grant");
  });

  test("a private_key_jwt client must send an assertion", async () => {
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code: await code(),
      client_id: agent.clientId,
      redirect_uri: agent.redirectUri,
      code_verifier: VERIFIER,
    });
    const response = await handle(new Request(`${ORIGIN}/oauth/token`, { method: "POST", body }));
    expect(response.status).toBe(401);
    expect((await response.json()).error).toBe("invalid_client");
  });

  test("an assertion for another audience is refused", async () => {
    const { status, body } = await exchange(
      await code(),
      {},
      await agent.assertion({ aud: "https://other.example" }),
    );
    expect(status).toBe(401);
    expect(body.error).toBe("invalid_client");
  });

  test("an assertion signed by a key the client did not publish is refused", async () => {
    const { status } = await exchange(
      await code(),
      {},
      await agent.assertion({}, await TestAgent.foreignKeys()),
    );
    expect(status).toBe(401);
  });

  test("an assertion living more than five minutes is refused", async () => {
    const { status, body } = await exchange(
      await code(),
      {},
      await agent.assertion({}, undefined, 301),
    );
    expect(status).toBe(401);
    expect(body.error_description).toContain("lifetime");
  });

  test("an assertion issued in the future is refused, beyond a minute of clock skew", async () => {
    const now = Math.floor(Date.now() / 1000);
    const later = await exchange(
      await code(),
      {},
      await agent.assertion({ iat: now + 86_400, exp: now + 86_400 + 300 }),
    );
    expect(later.status).toBe(401);
    expect(later.body.error_description).toContain("iat");
    const skewed = await agent.assertion({ iat: now + 30, exp: now + 30 + 300 });
    expect((await exchange(await code(), {}, skewed)).status).toBe(200);
  });

  test("an assertion living exactly five minutes is accepted", async () => {
    expect(
      (await exchange(await code(), {}, await agent.assertion({}, undefined, 300))).status,
    ).toBe(200);
  });

  test("an assertion without iat or jti is refused", async () => {
    for (const claim of ["iat", "jti"]) {
      const { status, body } = await exchange(
        await code(),
        {},
        await agent.assertion({}, undefined, 300, [claim]),
      );
      expect(status).toBe(401);
      expect(body.error_description).toContain(claim);
    }
  });

  test("a replayed assertion is refused", async () => {
    const assertion = await agent.assertion();
    expect((await exchange(await code(), {}, assertion)).status).toBe(200);
    const again = await exchange(await code(), {}, assertion);
    expect(again.status).toBe(401);
    expect(again.body.error_description).toContain("replayed");
  });

  test("an unknown grant type is refused", async () => {
    expect((await agent.token({ grant_type: "client_credentials" })).body.error).toBe(
      "unsupported_grant_type",
    );
  });
});

describe("refresh", () => {
  test("a refresh rotates the refresh token", async () => {
    const first = (await exchange(await code())).body;
    const next = await agent.token({
      grant_type: "refresh_token",
      refresh_token: first.refresh_token!,
    });
    expect(next.status).toBe(200);
    expect(next.body.refresh_token).not.toBe(first.refresh_token);
    expect(await mcpWith(next.body.access_token!)).toBe(200);
    const reused = await agent.token({
      grant_type: "refresh_token",
      refresh_token: first.refresh_token!,
    });
    expect(reused.body.error).toBe("invalid_grant");
    // RFC 9700 §4.14.2: the replay ends the grant, so the rotation's tokens stop as well.
    expect(
      (await agent.token({ grant_type: "refresh_token", refresh_token: next.body.refresh_token! }))
        .body.error,
    ).toBe("invalid_grant");
    expect(await mcpWith(next.body.access_token!)).toBe(401);
    const [grant] = grants();
    expect(grant?.revoked).toBe(true);
    expect(reuseRows(grant!.id, "refresh_reuse_detected")).toMatchObject([
      { channel: "oauth", path: "/oauth/token", status: 400, ref: grant!.id },
    ]);
    // A grant already ended is not written or traced again.
    await agent.token({ grant_type: "refresh_token", refresh_token: first.refresh_token! });
    expect(reuseRows(grant!.id, "refresh_reuse_detected")).toHaveLength(1);
  });

  test("another client presenting a replaced refresh token ends nothing", async () => {
    const first = (await exchange(await code())).body;
    const next = (
      await agent.token({ grant_type: "refresh_token", refresh_token: first.refresh_token! })
    ).body;
    const another = await TestAgent.start("Another agent");
    try {
      another.ip = randomIp();
      const stolen = await another.token({
        grant_type: "refresh_token",
        refresh_token: first.refresh_token!,
      });
      expect(stolen.body.error).toBe("invalid_grant");
    } finally {
      another.stop();
    }
    const [grant] = grants();
    expect(grant?.revoked).toBe(false);
    expect(reuseRows(grant!.id, "refresh_reuse_detected")).toEqual([]);
    expect(await mcpWith(next.access_token!)).toBe(200);
    const again = await agent.token({
      grant_type: "refresh_token",
      refresh_token: next.refresh_token!,
    });
    expect(again.status).toBe(200);
  });

  test("a refresh can narrow the scope but not widen it, and the next refresh gets the rest back", async () => {
    const first = (await exchange(await code({}, { scopes: ["ucp:checkout", "ucp:orders"] }))).body;
    const wider = await agent.token({
      grant_type: "refresh_token",
      refresh_token: first.refresh_token!,
      scope: "ucp:checkout ucp:pay",
    });
    expect(wider.body.error).toBe("invalid_scope");
    const narrower = await agent.token({
      grant_type: "refresh_token",
      refresh_token: first.refresh_token!,
      scope: "ucp:orders",
    });
    expect(narrower.body.scope).toBe("ucp:orders");
    // RFC 6749 §6: the refresh token keeps the grant; only the access token was narrowed.
    const back = await agent.token({
      grant_type: "refresh_token",
      refresh_token: narrower.body.refresh_token!,
      scope: "ucp:checkout",
    });
    expect(back.body.scope).toBe("ucp:checkout");
    const plain = await agent.token({
      grant_type: "refresh_token",
      refresh_token: back.body.refresh_token!,
    });
    expect(plain.body.scope).toBe("ucp:checkout ucp:orders");
    const stillNarrow = await agent.token({
      grant_type: "refresh_token",
      refresh_token: plain.body.refresh_token!,
      scope: "ucp:checkout ucp:pay",
    });
    expect(stillNarrow.body.error).toBe("invalid_scope");
  });

  test("revoking the agent's grant ends its tokens", async () => {
    await agent.signIn();
    updateGrant(grants()[0]!.id, { revoked: true });
    expect((await agent.mcp("ping")).status).toBe(401);
    expect(
      (await agent.token({ grant_type: "refresh_token", refresh_token: agent.refreshToken })).body
        .error,
    ).toBe("invalid_grant");
  });

  const revoke = async (token: string, ip = agent.ip) => {
    const body = new URLSearchParams({
      client_id: agent.clientId,
      client_assertion_type: "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
      client_assertion: await agent.assertion(),
      token,
    });
    return handle(
      new Request(`${ORIGIN}/oauth/revoke`, {
        method: "POST",
        headers: { "x-forwarded-for": ip },
        body,
      }),
    );
  };

  test("a revoked access token stops working; the sign-in itself goes on", async () => {
    await agent.signIn();
    expect((await revoke(agent.accessToken)).status).toBe(200);
    expect((await agent.mcp("ping")).status).toBe(401);
    expect(grants()[0]!.revoked).toBe(false);
    const next = await agent.token({
      grant_type: "refresh_token",
      refresh_token: agent.refreshToken,
    });
    expect(next.status).toBe(200);
  });

  test("sign-out: revoking the live refresh token ends the grant and every token of that sign-in", async () => {
    await agent.signIn();
    expect((await agent.mcp("ping")).status).toBe(200);
    expect((await revoke(agent.refreshToken)).status).toBe(200);
    expect(grants()[0]!.revoked).toBe(true);
    expect((await agent.mcp("ping")).status).toBe(401);
  });

  test("revoking a refresh token a refresh already replaced signs nothing out", async () => {
    await agent.signIn();
    const old = agent.refreshToken;
    const next = await agent.token({ grant_type: "refresh_token", refresh_token: old });
    agent.accessToken = next.body.access_token!;
    expect((await revoke(old)).status).toBe(200);
    expect(grants()[0]!.revoked).toBe(false);
    expect((await agent.mcp("ping")).status).toBe(200);
  });

  test("the token and revocation endpoints share the agents' limit per address", async () => {
    const ip = randomIp();
    let status = 0;
    for (let i = 0; i < 241; i++) status = (await revoke("rt_unknown", ip)).status;
    expect(status).toBe(429);
    agent.ip = ip;
    const limited = await agent.token({ grant_type: "refresh_token", refresh_token: "rt_x" });
    expect([limited.status, limited.body.error]).toEqual([429, "rate_limited"]);
  });
});

describe("loopback redirects (RFC 8252 §7.3)", () => {
  test("a loopback redirect matches with any port, never another host or path", async () => {
    const withPort = (port: number) => agent.redirectUri.replace(/:(\d+)\//, `:${port}/`);
    const other = await agent.authorize({ redirect_uri: withPort(54321) });
    expect(other.requestId).toBeDefined();
    const back = await agent.decide(other.requestId!);
    expect(back.port).toBe("54321");
    const exchanged = await agent.token({
      grant_type: "authorization_code",
      code: back.searchParams.get("code")!,
      redirect_uri: withPort(54321),
      code_verifier: VERIFIER,
    });
    expect(exchanged.status).toBe(200);
    for (const redirect_uri of [
      agent.redirectUri.replace("127.0.0.1", "localhost"),
      agent.redirectUri.replace("/callback", "/elsewhere"),
      `${agent.redirectUri}#x`,
    ]) {
      const refused = await agent.authorize({ redirect_uri });
      expect([redirect_uri, refused.response.status]).toEqual([redirect_uri, 400]);
    }
  });
});

describe("resource indicators", () => {
  // Whether a bearer token is accepted at /mcp and at UCP REST: 200, or 401 when it is not.
  async function worksAt(accessToken: string) {
    agent.accessToken = accessToken;
    agent.delegation = await agent.makeDelegation();
    const mcp = (await agent.mcp("ping")).status;
    const rest = (
      await handle(
        new Request(`${ORIGIN}/ucp/v1/catalog/search`, {
          method: "POST",
          headers: {
            authorization: `Bearer ${accessToken}`,
            "content-type": "application/json",
            "request-id": crypto.randomUUID(),
            "ucp-agent": ucpAgent(),
            "x-forwarded-for": randomIp(),
          },
          body: JSON.stringify({ query: "" }),
        }),
      )
    ).status;
    return { mcp, rest };
  }

  const refresh = (refreshToken: string, extra: Record<string, string> = {}) =>
    agent.token({ grant_type: "refresh_token", refresh_token: refreshToken, ...extra });

  test("a resource the store does not serve goes back as invalid_target, with state and iss", async () => {
    for (const resource of [
      "https://agent.example/mcp",
      `${ORIGIN}/ucp/v1`,
      `${MCP}/`,
      `${MCP}?x=1`,
      `${MCP}#x`,
      "mcp",
    ]) {
      const { location } = await agent.authorize({ resource });
      expect(location.searchParams.get("error")).toBe("invalid_target");
      expect(location.searchParams.get("state")).toBe("state-1");
      expect(location.searchParams.get("iss")).toBe(ORIGIN);
    }
  });

  test("the origin, with or without its slash, and the MCP URL reach consent", async () => {
    for (const resource of [ORIGIN, `${ORIGIN}/`, MCP])
      expect((await agent.authorize({ resource })).requestId).toBeDefined();
  });

  test("a token issued for the MCP URL works at /mcp only, one for the origin at REST only", async () => {
    const mcpOnly = (await exchange(await code({ resource: MCP }))).body;
    expect(await worksAt(mcpOnly.access_token!)).toEqual({ mcp: 200, rest: 401 });
    const restOnly = (await exchange(await code({ resource: `${ORIGIN}/` }))).body;
    expect(await worksAt(restOnly.access_token!)).toEqual({ mcp: 401, rest: 200 });
  });

  test("a token issued without a resource works at both", async () => {
    const both = (await exchange(await code())).body;
    expect(await worksAt(both.access_token!)).toEqual({ mcp: 200, rest: 200 });
  });

  test("the token request may name a granted resource, never another one", async () => {
    const narrowed = await exchange(await code(), { resource: MCP });
    expect(narrowed.status).toBe(200);
    expect(await worksAt(narrowed.body.access_token!)).toEqual({ mcp: 200, rest: 401 });
    const other = await exchange(await code({ resource: MCP }), { resource: ORIGIN });
    expect(other.status).toBe(400);
    expect(other.body.error).toBe("invalid_target");
    const unknown = await exchange(await code(), { resource: "https://agent.example/" });
    expect(unknown.body.error).toBe("invalid_target");
  });

  test("a token request may name several granted resources", async () => {
    const c = await code();
    const body = new URLSearchParams({
      client_id: agent.clientId,
      client_assertion_type: "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
      client_assertion: await agent.assertion(),
      grant_type: "authorization_code",
      code: c,
      redirect_uri: agent.redirectUri,
      code_verifier: VERIFIER,
    });
    body.append("resource", MCP);
    body.append("resource", ORIGIN);
    const response = await handle(new Request(`${ORIGIN}/oauth/token`, { method: "POST", body }));
    const tokens = (await response.json()) as Record<string, string>;
    expect(response.status).toBe(200);
    expect(await worksAt(tokens.access_token!)).toEqual({ mcp: 200, rest: 200 });
  });

  test("a refresh keeps the resource, may narrow to it and never widens it", async () => {
    const first = (await exchange(await code({ resource: MCP }))).body;
    const wider = await refresh(first.refresh_token!, { resource: ORIGIN });
    expect(wider.body.error).toBe("invalid_target");
    // A refused refresh does not spend the refresh token.
    const kept = await refresh(first.refresh_token!);
    expect(kept.status).toBe(200);
    expect(await worksAt(kept.body.access_token!)).toEqual({ mcp: 200, rest: 401 });
    const same = await refresh(kept.body.refresh_token!, { resource: MCP });
    expect(same.status).toBe(200);
    const all = (await exchange(await code())).body;
    const narrowed = await refresh(all.refresh_token!, { resource: ORIGIN });
    expect(await worksAt(narrowed.body.access_token!)).toEqual({ mcp: 401, rest: 200 });
  });

  // PAP 1.0 §4.5: a sign-in without resource covers every resource, at refresh too.
  test("narrowing one access token never narrows the next: the refresh token keeps the grant's resources", async () => {
    const exchanged = (await exchange(await code(), { resource: MCP })).body;
    expect(await worksAt(exchanged.access_token!)).toEqual({ mcp: 200, rest: 401 });
    const plain = await refresh(exchanged.refresh_token!);
    expect(await worksAt(plain.body.access_token!)).toEqual({ mcp: 200, rest: 200 });
    const narrowed = await refresh(plain.body.refresh_token!, { resource: MCP });
    const toOrigin = await refresh(narrowed.body.refresh_token!, { resource: ORIGIN });
    expect(toOrigin.status).toBe(200);
    expect(await worksAt(toOrigin.body.access_token!)).toEqual({ mcp: 401, rest: 200 });
  });
});

describe("dynamic registration", () => {
  const register = (body: unknown) =>
    handle(
      new Request(`${ORIGIN}/oauth/register`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    );

  test("a generic MCP client registers as a public client", async () => {
    const response = await register({
      client_name: "Desktop client",
      redirect_uris: ["http://127.0.0.1:33418/callback"],
    });
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.token_endpoint_auth_method).toBe("none");
  });

  // F29: the store's own agent is a registered client too, shown by its name alone.
  test("a name that reads as the store's is refused", async () => {
    const names = ["Atelier Velune Ask", "VELUNE helper", "Vé1une", "Vеlune", "v e l u n e"];
    // Letters no rule folds still stand for one of the name's: U+0475, U+01C0, U+1D20.
    names.push("ѵelune", "Veǀune", "ᴠelune");
    for (const name of names) {
      const response = await register({
        client_name: name,
        redirect_uris: ["http://127.0.0.1:33418/callback"],
      });
      expect([name, response.status]).toEqual([name, 400]);
      expect((await response.json()).error).toBe("invalid_client_metadata");
    }
    for (const name of ["日本語のエージェント", "Valence"]) {
      const allowed = await register({
        client_name: name,
        redirect_uris: ["http://127.0.0.1:33418/callback"],
      });
      expect([name, allowed.status]).toEqual([name, 201]);
    }
    const other = await register({
      client_name: "Atelier assistant",
      redirect_uris: ["http://127.0.0.1:33418/callback"],
    });
    expect(other.status).toBe(201);
  });

  // F2, F42: a client document is read up to its bound as it arrives, and the caller learns
  // neither how the store resolved the host nor what the host answered.
  test("a client document over the bound, compressed or on a private host is refused plainly", async () => {
    const lookup = spyOn(dns, "lookup").mockImplementation((async (host: string) =>
      host === "inside.agent.example"
        ? [{ address: "10.1.2.3", family: 4 }]
        : [{ address: "203.0.113.7", family: 4 }]) as never);
    // An endless body: only a reader that stops at the bound ever returns.
    const pulled = { bytes: 0, canceled: false };
    const bodies: Record<string, () => Response> = {
      "/big.json": () =>
        new Response(
          new ReadableStream({
            pull(controller) {
              pulled.bytes += 1000;
              controller.enqueue(new Uint8Array(1000).fill(32));
            },
            cancel() {
              pulled.canceled = true;
            },
          }),
        ),
      "/gzip.json": () => new Response("{}", { headers: { "content-encoding": "gzip" } }),
      "/moved.json": () =>
        new Response("", { status: 302, headers: { location: "http://169.254.169.254/" } }),
    };
    const calls: { url: string; init: Record<string, unknown> }[] = [];
    const fetches = spyOn(globalThis, "fetch").mockImplementation((async (
      input: unknown,
      init: Record<string, unknown>,
    ) => {
      calls.push({ url: String(input), init });
      return (
        bodies[new URL(String(input)).pathname] ?? (() => new Response("", { status: 404 }))
      )();
    }) as never);
    try {
      const authorize = async (clientId: string) => {
        const url = new URL(`${ORIGIN}/oauth/authorize`);
        url.search = new URLSearchParams({
          response_type: "code",
          client_id: clientId,
          redirect_uri: "https://agent.example/cb",
          code_challenge: sha256b64url(VERIFIER),
          code_challenge_method: "S256",
        }).toString();
        const response = await handle(
          new Request(url, { headers: { "x-forwarded-for": randomIp() } }),
        );
        return { status: response.status, text: await response.text() };
      };
      const big = await authorize("https://agent.example/big.json");
      expect([big.status, big.text]).toEqual([400, expect.stringContaining("is too large")]);
      expect(pulled.canceled).toBe(true);
      expect(pulled.bytes).toBeLessThan(70_000);
      // F49: the fetch went to the address checked, the name kept for Host and TLS.
      expect(calls[0]?.url).toBe("https://203.0.113.7/big.json");
      expect(calls[0]?.init.tls).toEqual({ serverName: "agent.example" });
      expect(calls[0]?.init.redirect).toBe("manual");
      for (const path of ["/gzip.json", "/missing.json", "/moved.json"]) {
        const refused = await authorize(`https://agent.example${path}`);
        expect(refused.status).toBe(400);
        expect(refused.text).toContain("could not be fetched or read");
        expect(refused.text).not.toContain("404");
        expect(refused.text).not.toContain("302");
      }
      // The redirect was not followed.
      expect(calls.some((c) => c.url.includes("169.254"))).toBe(false);
      const inside = await authorize("https://inside.agent.example/client.json");
      expect(inside.status).toBe(400);
      expect(inside.text).toContain("could not be fetched or read");
      expect(inside.text).not.toContain("10.1.2.3");
      expect(inside.text).not.toContain("not a public address");
    } finally {
      lookup.mockRestore();
      fetches.mockRestore();
    }
  });

  test("plain http off loopback is refused", async () => {
    const response = await register({
      client_name: "Bad",
      redirect_uris: ["http://agent.example/callback"],
    });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe("invalid_redirect_uri");
  });

  // RFC 9700 §4.11.2: anyone may register, so an error redirect before consent would make the
  // store's address forward any visitor to the registrant's page or protocol handler.
  test("an error before consent is shown on the store's page, never redirected off loopback", async () => {
    const web = "https://203.0.113.7/login";
    const app = "com.example.agent:/callback";
    const registered = await register({ client_name: "Somebody", redirect_uris: [web, app] });
    const clientId = (await registered.json()).client_id;
    const authorize = (params: Record<string, string>) => {
      const all: Record<string, string> = {
        response_type: "code",
        client_id: clientId,
        state: "state-1",
        code_challenge: sha256b64url(VERIFIER),
        code_challenge_method: "S256",
        ...params,
      };
      const url = new URL(`${ORIGIN}/oauth/authorize`);
      for (const [k, v] of Object.entries(all)) if (v !== "") url.searchParams.set(k, v);
      return handle(new Request(url));
    };
    const refuse = () => {
      throw new Error("authorize must not reach the network or the file system");
    };
    const spies = [
      spyOn(dns, "lookup").mockImplementation(refuse as never),
      spyOn(globalThis, "fetch").mockImplementation(refuse as never),
      spyOn(fs, "open").mockImplementation(refuse as never),
      spyOn(fs, "openSync").mockImplementation(refuse as never),
      spyOn(fs, "readFileSync").mockImplementation(refuse as never),
      spyOn(fs.promises, "open").mockImplementation(refuse as never),
      spyOn(fs.promises, "readFile").mockImplementation(refuse as never),
    ];
    try {
      for (const uri of [web, app]) {
        for (const [params, error] of [
          [{ response_type: "token" }, "unsupported_response_type"],
          [{ code_challenge: "" }, "invalid_request"],
          [{ code_challenge_method: "plain" }, "invalid_request"],
          [{ scope: "admin" }, "invalid_scope"],
          [{ resource: "https://203.0.113.7/mcp" }, "invalid_target"],
        ] as const) {
          const response = await authorize({ redirect_uri: uri, ...params });
          expect(response.status).toBe(400);
          expect(response.headers.get("location")).toBeNull();
          expect(await response.text()).toContain(error);
        }
      }
      // A loopback callback, over http or https, stays on the shopper's device and gets its error.
      const loopbacks = ["http://127.0.0.1:43210/cb", "https://127.0.0.1:8443/cb"];
      const native = await register({ client_name: "Native", redirect_uris: loopbacks });
      const nativeId = (await native.json()).client_id;
      for (const uri of loopbacks) {
        const response = await authorize({
          client_id: nativeId,
          redirect_uri: uri,
          response_type: "token",
        });
        expect(response.status).toBe(302);
        const location = new URL(response.headers.get("location")!);
        expect(`${location.origin}${location.pathname}`).toBe(uri);
        expect(location.searchParams.get("error")).toBe("unsupported_response_type");
        expect(location.searchParams.get("state")).toBe("state-1");
      }
      // The same client's valid request still reaches the shopper's consent page.
      const valid = await authorize({ redirect_uri: web });
      expect(valid.status).toBe(302);
      expect(new URL(valid.headers.get("location")!).pathname.startsWith("/consent/")).toBe(true);
      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });

  test("a registered client that asks for no scope is offered the default set", async () => {
    // RFC 6749 §3.3 lets a server apply a default; PAP's scope rule binds only URL clients.
    const redirectUri = "http://127.0.0.1:33418/callback";
    const registered = await register({
      client_name: "Desktop client",
      redirect_uris: [redirectUri],
    });
    const url = new URL(`${ORIGIN}/oauth/authorize`);
    url.search = new URLSearchParams({
      response_type: "code",
      client_id: (await registered.json()).client_id,
      redirect_uri: redirectUri,
      code_challenge: sha256b64url(VERIFIER),
      code_challenge_method: "S256",
    }).toString();
    const location = new URL((await handle(new Request(url))).headers.get("location")!, ORIGIN);
    expect(location.pathname.startsWith("/consent/")).toBe(true);
    expect(pendingRequest(location.pathname.split("/").pop()!)!.scopes).toEqual([
      "dev.ucp.shopping.cart:manage",
      "dev.ucp.shopping.checkout:manage",
      "ucp:pay",
    ]);
  });

  test("a public client identified by a URL that asks for no scope is offered the default set", async () => {
    // An MCP host with a client metadata document that signs nothing is not a PAP agent.
    const host = await TestAgent.start("URL host", { public: true });
    try {
      const { requestId } = await host.authorize({ scope: "" });
      expect(pendingRequest(requestId!)!.scopes).toEqual([
        "dev.ucp.shopping.cart:manage",
        "dev.ucp.shopping.checkout:manage",
        "ucp:pay",
      ]);
    } finally {
      host.stop();
    }
  });

  test("a registered client cannot claim private_key_jwt", async () => {
    const response = await register({
      client_name: "Bad",
      redirect_uris: ["https://agent.example/cb"],
      token_endpoint_auth_method: "private_key_jwt",
    });
    expect(response.status).toBe(400);
  });

  test("redirect_uris holds at most 10 URIs of at most 512 characters", async () => {
    const base = "https://192.0.2.1/";
    const ten = Array.from({ length: 10 }, (_, n) => `${base}cb/${n}`);
    const longest = `${base}${"a".repeat(512 - base.length)}`;
    for (const redirect_uris of [ten, [longest]])
      expect((await register({ client_name: "Fits", redirect_uris })).status).toBe(201);
    for (const redirect_uris of [[...ten, `${base}cb/10`], [`${longest}a`]]) {
      const refused = await register({ client_name: "Too much", redirect_uris });
      expect([refused.status, (await refused.json()).error]).toEqual([400, "invalid_redirect_uri"]);
    }
  });

  test("a registration's trace keeps a count and the first hosts, not the callbacks", async () => {
    const redirect_uris = Array.from(
      { length: 10 },
      (_, n) => `https://h${n % 4}.example/${"p".repeat(400)}`,
    );
    const response = await register({ client_name: "Traced", redirect_uris });
    const clientId = (await response.json()).client_id;
    const [row] = recentTrace(1, clientId);
    expect(row?.detail).toEqual({
      redirect_uris: 10,
      redirect_hosts: ["h0.example", "h1.example", "h2.example"],
      grant_types: ["authorization_code", "refresh_token"],
    });
  });

  test("registering shares the agents' limit of 240 requests a minute per address", async () => {
    const ip = randomIp();
    const from = () =>
      handle(
        new Request(`${ORIGIN}/oauth/register`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-forwarded-for": ip },
          body: JSON.stringify({ client_name: "Terminal agent", grant_types: [DEVICE_GRANT] }),
        }),
      );
    for (let n = 0; n < 240; n++) expect((await from()).status).toBe(201);
    const refused = await from();
    expect(refused.status).toBe(429);
    expect(refused.headers.get("retry-after")).toBeTruthy();
  });

  // Many addresses get past the per-address limit: the store keeps a bounded number of clients
  // nothing uses, and drops the oldest of those first.
  test("a flood of registrations drops the oldest unused clients, never one in use", () => {
    const registered = (name: string) =>
      registerClient({ client_name: name, grant_types: [DEVICE_GRANT] }).clientId;
    const registeredIn = (year: number, name: string) => {
      const id = registered(name);
      database()
        .query("update docs set created_at = $at where collection = 'clients' and id = $id")
        .run({ at: `${year}-01-01T00:00:00.000Z`, id });
      return id;
    };
    const now = Math.floor(Date.now() / 1000);
    const granted = registeredIn(2001, "Granted");
    put("grants", "grant-1", { id: "grant-1", clientId: granted });
    // A client whose every grant was revoked is no longer in use.
    const revoked = registeredIn(2000, "Revoked");
    put("grants", "grant-2", { id: "grant-2", clientId: revoked, revoked: true });
    const waiting = registeredIn(2001, "Waiting");
    put("device_requests", "open", { id: "open", clientId: waiting, expiresAt: now + 600 });
    const lapsed = registeredIn(2002, "Lapsed");
    put("auth_requests", "lapsed", { id: "lapsed", clientId: lapsed, expiresAt: now - 1 });
    const unused = registeredIn(2003, "Unused");
    // A client metadata document is a cached copy the store fetches again, not a registration.
    const document = "https://192.0.2.1/client.json";
    put<Client>("clients", document, {
      clientId: document,
      kind: "metadata-document",
      name: "192.0.2.1",
      redirectUris: [],
      authMethod: "none",
      fetchedAt: "2000-01-01T00:00:00.000Z",
    });
    // Unused now: revoked, lapsed, unused and the flood, UNUSED_CLIENTS_MAX in all.
    for (let n = 0; n < UNUSED_CLIENTS_MAX - 3; n++)
      put<Client>("clients", `mcp_flood_${n}`, {
        clientId: `mcp_flood_${n}`,
        kind: "registered",
        name: "Flood",
        redirectUris: [],
        authMethod: "none",
        grantTypes: [DEVICE_GRANT],
        fetchedAt: new Date().toISOString(),
      });
    const kept = () =>
      [granted, revoked, waiting, lapsed, unused, document].filter((id) => get("clients", id));
    const newcomer = registered("Newcomer");
    expect(kept()).toEqual([granted, waiting, lapsed, unused, document]);
    registered("Another");
    expect(kept()).toEqual([granted, waiting, unused, document]);
    expect(get("clients", newcomer)).toBeDefined();
    expect(clientsOfKind("registered")).toBe(UNUSED_CLIENTS_MAX + 2);
  });

  // Naming a client by a URL stores its document: anyone can name new URLs, so the cached
  // documents nothing uses are bounded the same way, and one in use stays.
  test("a flood of client metadata documents drops the oldest unused ones, never one in use", async () => {
    const document = (n: number): Client => ({
      clientId: `https://192.0.2.1/flood/${n}/client.json`,
      kind: "metadata-document",
      name: "192.0.2.1",
      redirectUris: [],
      authMethod: "none",
      fetchedAt: new Date().toISOString(),
    });
    for (let n = 0; n <= UNUSED_CLIENTS_MAX; n++) put("clients", document(n).clientId, document(n));
    database()
      .query("update docs set created_at = '2001-01-01T00:00:00.000Z' where collection = 'clients'")
      .run({});
    // The oldest of all, but a sign-in waits on it.
    const inUse = document(0).clientId;
    put("auth_requests", "open", {
      id: "open",
      clientId: inUse,
      expiresAt: Math.floor(Date.now() / 1000) + 600,
    });
    const host = await TestAgent.start("URL host", { public: true });
    try {
      expect((await host.authorize()).requestId).toBeDefined();
      expect(get("clients", host.clientId)).toBeDefined();
      expect(get("clients", inUse)).toBeDefined();
      // UNUSED_CLIENTS_MAX unused, the host's newest among them, and the one in use.
      expect(clientsOfKind("metadata-document")).toBe(UNUSED_CLIENTS_MAX + 1);
    } finally {
      host.stop();
    }
  });
});

// RFC 7523 leaves the assertion's algorithm to the server. An MCP client known by its client
// metadata document (ChatGPT's, 2026-11-18) signs with none of PAP's two, so any of six asymmetric
// algorithms is accepted on an assertion; a Session's delegation keeps PAP's ES256 or PS384.
describe("client assertion algorithms", () => {
  const SIX = ["ES256", "ES384", "PS256", "PS384", "RS256", "EdDSA"];

  test("the metadata lists the six asymmetric algorithms", async () => {
    const response = await handle(new Request(`${ORIGIN}/.well-known/oauth-authorization-server`));
    const metadata = (await response.json()) as Record<string, string[]>;
    expect([...metadata.token_endpoint_auth_signing_alg_values_supported!].sort()).toEqual(
      [...SIX].sort(),
    );
  });

  for (const alg of ["RS256", "PS256", "ES384", "EdDSA"]) {
    test(`a client whose key is ${alg} signs in, refreshes and calls /mcp with its token`, async () => {
      const client = await TestAgent.start(`${alg} client`, { alg });
      try {
        await client.signIn();
        const refreshed = await client.token({
          grant_type: "refresh_token",
          refresh_token: client.refreshToken,
        });
        expect([refreshed.status, refreshed.body.error]).toEqual([200, undefined]);
        client.accessToken = refreshed.body.access_token!;
        const listed = await client.mcp(
          "tools/list",
          {},
          { omitHeaders: ["poppy-version", "poppy-session"] },
        );
        expect(listed.status).toBe(200);
        expect(listed.body.result.tools.length).toBeGreaterThan(0);
      } finally {
        client.stop();
      }
    });
  }

  test("an assertion signed with an HMAC or not signed at all is invalid_client", async () => {
    const issued = Math.floor(Date.now() / 1000);
    const claims = {
      iss: agent.clientId,
      sub: agent.clientId,
      aud: ORIGIN,
      iat: issued,
      exp: issued + 60,
    };
    const hmac = await new SignJWT({ ...claims, jti: crypto.randomUUID() })
      .setProtectedHeader({ alg: "HS256" })
      .sign(new TextEncoder().encode("a secret the store never holds, 32+"));
    const unsigned = new UnsecuredJWT({ ...claims, jti: crypto.randomUUID() }).encode();
    for (const assertion of [hmac, unsigned]) {
      const { status, body } = await exchange(await code(), {}, assertion);
      expect([status, body.error]).toEqual([401, "invalid_client"]);
    }
  });

  test("a client whose key is PS384 signs its assertion and its Session's delegation with it", async () => {
    const client = await TestAgent.start("PS384 client", { alg: "PS384" });
    try {
      await client.signIn();
      const { status, body } = await client.mcp("ping");
      expect([status, body.error]).toEqual([200, undefined]);
    } finally {
      client.stop();
    }
  });

  test("a Session whose delegation is signed RS256 is invalid_session", async () => {
    const client = await TestAgent.start("RS256 delegation", { alg: "RS256" });
    try {
      await client.signIn();
      const { status, body } = await client.mcp("ping");
      expect([status, body.error.data.code]).toEqual([400, "invalid_session"]);
      expect(body.error.data.content).toContain("delegation typ or alg");
    } finally {
      client.stop();
    }
  });
});

// PAP 1.0 §4.1 (draft-ietf-oauth-rfc7523bis) allows only the issuer. The owner chose on 2026-11-18
// (ADR-016) to accept the token endpoint too, as RFC 7523 §3 and OpenID Connect Core §9 do, because
// ChatGPT's MCP connector was refused without it. Arrays stay refused: rfc7523bis's main case.
describe("assertion audience", () => {
  test("the issuer, the issuer with a final slash and the token endpoint URL are accepted, and the trace names which", async () => {
    const forms: [string, string][] = [
      [ORIGIN, "issuer"],
      [`${ORIGIN}/`, "issuer with slash"],
      [`${ORIGIN}/oauth/token`, "token endpoint"],
    ];
    for (const [aud, name] of forms) {
      const { status, body } = await exchange(await code(), {}, await agent.assertion({ aud }));
      expect([aud, status, body.error_description]).toEqual([aud, 200, undefined]);
      const row = recentTrace().find((e) => e.path === "/oauth/token");
      expect([aud, row?.status, row?.detail]).toEqual([
        aud,
        200,
        expect.objectContaining({ audience: name }),
      ]);
    }
  });

  test("the device authorization endpoint takes the same audiences", async () => {
    const device = await TestAgent.start("Device audience", {
      grantTypes: ["authorization_code", "refresh_token", DEVICE_GRANT],
    });
    try {
      const start = async (aud: string | string[]) =>
        handle(
          new Request(`${ORIGIN}/oauth/device_authorization`, {
            method: "POST",
            headers: { "x-forwarded-for": device.ip },
            body: new URLSearchParams({
              client_id: device.clientId,
              client_assertion_type: "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
              client_assertion: await device.assertion({ aud }),
              scope: "dev.ucp.shopping.checkout:manage",
            }),
          }),
        );
      for (const aud of [ORIGIN, `${ORIGIN}/`, `${ORIGIN}/oauth/token`])
        expect([aud, (await start(aud)).status]).toEqual([aud, 200]);
      const refused = await start([ORIGIN]);
      expect(refused.status).toBe(401);
      expect(((await refused.json()) as { error: string }).error).toBe("invalid_client");
    } finally {
      device.stop();
    }
  });

  test("a revocation takes the token endpoint URL as aud and refuses an array", async () => {
    const { body } = await exchange(await code());
    const revoke = async (aud: string | string[]) =>
      handle(
        new Request(`${ORIGIN}/oauth/revoke`, {
          method: "POST",
          headers: { "x-forwarded-for": agent.ip },
          body: new URLSearchParams({
            client_id: agent.clientId,
            client_assertion_type: "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
            client_assertion: await agent.assertion({ aud }),
            token: body.refresh_token!,
          }),
        }),
      );
    const refused = await revoke([`${ORIGIN}/oauth/token`]);
    expect(refused.status).toBe(401);
    expect(((await refused.json()) as { error: string }).error).toBe("invalid_client");
    expect((await revoke(`${ORIGIN}/oauth/token`)).status).toBe(200);
    const refreshed = await agent.token({
      grant_type: "refresh_token",
      refresh_token: body.refresh_token!,
    });
    expect(refreshed.body.error).toBe("invalid_grant");
  });

  test("an array, another endpoint or host, or no aud is invalid_client, naming what came", async () => {
    const cases: [string | string[], string][] = [
      [[ORIGIN], `[${ORIGIN}]`],
      [[ORIGIN, "https://other.example"], "https://other.example"],
      [`${ORIGIN}/oauth/revoke`, "/oauth/revoke"],
      [`${ORIGIN}/mcp`, "/mcp"],
      [`${ORIGIN}/oauth/token/`, "/oauth/token/"],
      [`${ORIGIN}//`, `${ORIGIN}//`],
      ["https://other.example", "https://other.example"],
      [ORIGIN.replace("http:", "https:"), ORIGIN.replace("http:", "https:")],
    ];
    for (const [aud, named] of cases) {
      const { status, body } = await exchange(await code(), {}, await agent.assertion({ aud }));
      expect([aud, status, body.error]).toEqual([aud, 401, "invalid_client"]);
      expect(body.error_description).toContain("aud");
      expect(body.error_description).toContain(named);
    }
    const missing = await exchange(
      await code(),
      {},
      await agent.assertion({}, undefined, 300, ["aud"]),
    );
    expect([missing.status, missing.body.error]).toEqual([401, "invalid_client"]);
    expect(missing.body.error_description).toContain("got no aud");
  });

  test("the refusal shows a hostile aud in printable ASCII, without quotes or backslashes, cut at 200", async () => {
    const hostile = `https://x.example/"\\\n\u0007é${"a".repeat(400)}`;
    const { status, body } = await exchange(
      await code(),
      {},
      await agent.assertion({ aud: hostile }),
    );
    expect(status).toBe(401);
    const shown = body.error_description!.slice(
      body.error_description!.indexOf("https://x.example/"),
    );
    expect(shown).toMatch(/^[\x20\x21\x23-\x5b\x5d-\x7e]+$/);
    expect(shown.length).toBeLessThanOrEqual(200);
    expect(shown).toStartWith("https://x.example/????");
  });
});

// ADR-031, decision 5: a consent for a client that already acts for the account widens that
// grant; the shopper sees one agent, with one budget.
describe("one grant per client and account", () => {
  const CART = "dev.ucp.shopping.cart:manage";
  const CHECKOUT = "dev.ucp.shopping.checkout:manage";
  const ORDERS = "dev.ucp.shopping.order:read";

  test("a second consent widens the grant, and its token carries only what it approved", async () => {
    await agent.signIn({ ask: `${CART} ${CHECKOUT}`, scopes: [CART, CHECKOUT], spendLimitEur: 0 });
    const [first, ...none] = grants();
    expect(none).toEqual([]);
    await agent.signIn({
      ask: `${CHECKOUT} ucp:pay`,
      scopes: [CHECKOUT, "ucp:pay"],
      spendLimitEur: 50,
    });
    const [widened, ...others] = grants();
    expect(others).toEqual([]);
    expect(widened).toMatchObject({
      id: first?.id,
      createdAt: first?.createdAt,
      scopes: [CART, CHECKOUT, "ucp:pay"],
      spendLimit: 5000,
      spent: 0,
    });
    expect(agent.scope.split(" ").sort()).toEqual([CHECKOUT, "ucp:pay"].sort());
    // The newer token was not given the cart scope the first consent approved.
    const cart = await agent.mcp("tools/call", {
      name: "create_cart",
      arguments: { cart: { line_items: [{ item: { id: "velune-rib-socks-oat-one-size" } }] } },
    });
    expect([cart.status, cart.body.error.data.code]).toEqual([403, "insufficient_scope"]);
    expect(recentTrace().find((t) => t.method === "CONSENT")?.detail).toMatchObject({
      widened: true,
    });
  });

  test("the budget approved now counts from now; a consent that does not pay leaves it alone", async () => {
    await agent.signIn({ spendLimitEur: 50 });
    const [grant] = grants();
    if (!grant) throw new Error("no grant");
    put("grants", grant.id, { ...grant, spent: 1200 });
    await agent.signIn({ ask: ORDERS, scopes: [ORDERS], spendLimitEur: 900 });
    expect(grants()).toMatchObject([{ id: grant.id, spendLimit: 5000, spent: 1200 }]);
    await agent.signIn({ ask: "ucp:pay", scopes: ["ucp:pay"], spendLimitEur: 30 });
    // The count starts again: 30 EUR are left, and the limit is the figure approved.
    expect(grants()).toMatchObject([{ id: grant.id, spendLimit: 3000, spent: 0 }]);
    expect(grants()[0]?.budgetSince).toBeDefined();
  });

  test("a payment started before the budget was approved again no longer moves it", async () => {
    await agent.signIn({ spendLimitEur: 1000 });
    const [grant] = grants();
    if (!grant) throw new Error("no grant");
    const payment = (id: string, createdAt: string, reservation: "held" | "released") =>
      put("payments", id, {
        id,
        purpose: "agent",
        reference: id,
        amount: 1500,
        reservation,
        grantId: grant.id,
        createdAt,
        updatedAt: createdAt,
      } satisfies PaymentRecord);
    // One payment in flight on the old budget, most of which is spent.
    const earlier = payment("pay_before", new Date(Date.now() - 60_000).toISOString(), "held");
    put("grants", grant.id, { ...grant, spent: 90_000 });
    await agent.signIn({ ask: "ucp:pay", scopes: ["ucp:pay"], spendLimitEur: 1000 });
    const budget = () => {
      const [g] = grants();
      return [g?.spendLimit, g?.spent];
    };
    // Never above the store's ceiling, which a sum of the two would pass.
    expect(budget()).toEqual([SPEND_LIMIT_MAX, 0]);
    // Refused afterwards, it gives nothing back; authorised after all, it takes nothing.
    const released = releaseReservation(earlier, undefined);
    expect(released.reservation).toBe("released");
    expect(budget()).toEqual([SPEND_LIMIT_MAX, 0]);
    holdReservation(released, undefined);
    expect(budget()).toEqual([SPEND_LIMIT_MAX, 0]);
    // A payment started since counts as before.
    const later = payment("pay_after", new Date(Date.now() + 1000).toISOString(), "released");
    holdReservation(later, undefined);
    expect(budget()).toEqual([SPEND_LIMIT_MAX, 1500]);
    releaseReservation({ ...later, reservation: "held" }, undefined);
    expect(budget()).toEqual([SPEND_LIMIT_MAX, 0]);
    // A payment resent since keeps its first date: its new reservation is what counts.
    const resent = put("payments", "pay_resent", {
      ...earlier,
      id: "pay_resent",
      reference: "pay_resent",
      reservation: "held",
      reservedAt: new Date(Date.now() + 1000).toISOString(),
    } satisfies PaymentRecord);
    put("grants", grant.id, { ...grants()[0]!, spent: 1500 });
    releaseReservation(resent, undefined);
    expect(budget()).toEqual([SPEND_LIMIT_MAX, 0]);
  });

  test("a disconnected agent, another account and another client each get their own grant", async () => {
    await agent.signIn({ ask: CART, scopes: [CART] });
    const [first] = grants();
    if (!first) throw new Error("no grant");
    updateGrant(first.id, { revoked: true });
    await agent.signIn({ ask: CHECKOUT, scopes: [CHECKOUT] });
    const second = grants().find((g) => g.id !== first.id);
    expect(second).toMatchObject({ scopes: [CHECKOUT], revoked: false, spent: 0 });
    expect(grants().find((g) => g.id === first.id)).toMatchObject({
      scopes: [CART],
      revoked: true,
    });

    const other = await signUpCustomer();
    await code({ scope: ORDERS }, { cookie: other.cookie, scopes: [ORDERS] });
    const theirs = grants().filter((g) => g.customerId !== first.customerId);
    expect(theirs).toMatchObject([{ scopes: [ORDERS], revoked: false }]);
    expect(second?.scopes).toEqual(grants().find((g) => g.id === second?.id)?.scopes);

    const another = await TestAgent.start("Another agent");
    try {
      another.ip = randomIp();
      another.customerCookie = agent.customerCookie;
      await another.signIn({ ask: CART, scopes: [CART] });
      const live = grants().filter((g) => g.customerId === first.customerId && !g.revoked);
      expect(live.map((g) => g.scopes)).toEqual(expect.arrayContaining([[CHECKOUT], [CART]]));
      expect(live).toHaveLength(2);
    } finally {
      another.stop();
    }
  });
});
