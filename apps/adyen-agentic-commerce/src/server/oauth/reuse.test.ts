// Token reuse detection, RFC 9700 §4.14.2 and RFC 6749 §4.1.2: a replayed refresh token or code.
// Spec: knowledge/components/adyen-agentic-commerce.md
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { handle } from "../api";
import { grants, type Token } from "./oauth";
import type { Code } from "./shared";
import { get, put } from "../core/db";
import { freshStore, ORIGIN, randomIp, TestAgent } from "../testing/agent";
import { recentTrace } from "../core/trace";
import { sha256 } from "../core/util";

const VERIFIER = "verifier-verifier-verifier-verifier-0123456789";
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

describe("token endpoint", () => {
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

  // A replay the endpoint would refuse even for an unused code proves no theft: a thief holding
  // only the code, or holding it past its TTL, must not end the grant every sign-in shares.
  const WRONG_VERIFIER = "wrong-wrong-wrong-wrong-wrong-wrong-wrong-0000";
  const refusedReplays: [string, boolean, Record<string, string>][] = [
    ["expired, with a wrong verifier", true, { code_verifier: WRONG_VERIFIER }],
    ["within its TTL, with a wrong verifier", false, { code_verifier: WRONG_VERIFIER }],
    ["expired, with the right verifier", true, {}],
    ["within its TTL, with a wrong redirect_uri", false, { redirect_uri: `${ORIGIN}/elsewhere` }],
  ];
  for (const [name, expired, extra] of refusedReplays) {
    test(`a code that gave tokens, replayed ${name}, ends nothing`, async () => {
      // An earlier sign-in of the same agent on the same account: the same grant (ADR-031).
      const live = (await exchange(await code())).body;
      const c = await code();
      const first = (await exchange(c)).body;
      expect(grants()).toHaveLength(1);
      if (expired) {
        const stored = get<Code>("codes", sha256(c))!;
        put("codes", stored.id, { ...stored, expiresAt: Math.floor(Date.now() / 1000) - 60 });
      }
      const again = await exchange(c, extra);
      expect([again.status, again.body.error, again.body.error_description]).toEqual([
        400,
        "invalid_grant",
        "Code is invalid, used or expired",
      ]);
      const [grant, ...none] = grants();
      expect(none).toEqual([]);
      expect(grant?.revoked).toBe(false);
      expect(await mcpWith(live.access_token!)).toBe(200);
      expect(await mcpWith(first.access_token!)).toBe(200);
      const refreshed = await agent.token({
        grant_type: "refresh_token",
        refresh_token: live.refresh_token!,
      });
      expect(refreshed.status).toBe(200);
      expect(reuseRows(grant!.id, "code_reuse_detected")).toEqual([]);
    });
  }
});

describe("refresh", () => {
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

  test("a refresh token revoked at /oauth/revoke without a rotation, presented again, ends nothing", async () => {
    const a = (await exchange(await code())).body;
    const b = (await exchange(await code())).body;
    // Two sign-ins of the same agent on the same account share one grant (ADR-031).
    expect(grants()).toHaveLength(1);
    // A's refresh token expires; the clock stays, so B's tokens stay live.
    const stored = get<Token>("tokens", sha256(a.refresh_token!))!;
    put("tokens", stored.id, { ...stored, expiresAt: Math.floor(Date.now() / 1000) - 60 });
    expect((await revoke(a.refresh_token!)).status).toBe(200);
    expect(grants()[0]!.revoked).toBe(false);
    expect(
      (await agent.token({ grant_type: "refresh_token", refresh_token: a.refresh_token! })).body
        .error,
    ).toBe("invalid_grant");
    const [grant] = grants();
    expect(grant?.revoked).toBe(false);
    expect(reuseRows(grant!.id, "refresh_reuse_detected")).toEqual([]);
    expect(await mcpWith(b.access_token!)).toBe(200);
    const refreshed = await agent.token({
      grant_type: "refresh_token",
      refresh_token: b.refresh_token!,
    });
    expect(refreshed.status).toBe(200);
  });

  test("a refresh token replaced by a rotation and then revoked at /oauth/revoke still counts as reused", async () => {
    const first = (await exchange(await code())).body;
    await agent.token({ grant_type: "refresh_token", refresh_token: first.refresh_token! });
    expect((await revoke(first.refresh_token!)).status).toBe(200);
    await agent.token({ grant_type: "refresh_token", refresh_token: first.refresh_token! });
    const [grant] = grants();
    expect(grant?.revoked).toBe(true);
    expect(reuseRows(grant!.id, "refresh_reuse_detected")).toHaveLength(1);
  });
});
