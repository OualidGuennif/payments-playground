// The network token an agent could bring is retired (ADR-032): a client that still sends one gets
// a migration error before anything happens, is never charged and never paid with another card;
// the hand-over to the shopper with no instrument stays; and an agent's budget, on the saved card.
// Spec: knowledge/components/adyen-agentic-commerce.md
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { handle } from "../api";
import { cardAlias, type PaymentRecord } from "../commerce/commerce";
import { database, list, put } from "../core/db";
import { authenticate, grants } from "../oauth/oauth";
import { recentTrace } from "../core/trace";
import { fake } from "../testing/fake-adyen";
import {
  freshStore,
  GUEST_FORM,
  ORIGIN,
  randomIp,
  signUpCustomer,
  TestAgent,
} from "../testing/agent";
import { customerFromCookies } from "../accounts/customers";
import { SoftAuthenticator } from "../testing/authenticator";
import { ucpAgent } from "../testing/platform";
import { OPERATIONS } from "../ucp/ucp";
import { canonicalJson, sha256 } from "../core/util";

const SOCKS = "velune-rib-socks-oat-one-size"; // 1200 + 495 shipping
// What an old client still sends: Visa's TEST number as a network token.
const NUMBER = "4111111111111111";
const nextYear = new Date().getUTCFullYear() + 1;
const instrument = (change: Record<string, unknown> = {}) => ({
  id: "nt_1",
  handler_id: "network_token",
  type: "card",
  selected: true,
  credential: {
    type: "network_token",
    number: NUMBER,
    expiry_month: 8,
    expiry_year: nextYear,
    name: "Ada Lovelace",
    ...change,
  },
});
// The account's saved card, as get_checkout lists it.
const savedCard = {
  id: cardAlias("TEST_STORED_VISA_1111"),
  handler_id: "saved_card",
  type: "card",
};

function rest(method: string, path: string, body?: unknown, key: string = crypto.randomUUID()) {
  return handle(
    new Request(`${ORIGIN}/ucp/v1${path}`, {
      method,
      headers: {
        "content-type": "application/json",
        "ucp-agent": ucpAgent(),
        "request-id": crypto.randomUUID(),
        "idempotency-key": key,
        "x-forwarded-for": randomIp(),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
}

async function guestCheckout() {
  const response = await rest("POST", "/checkout-sessions", {
    line_items: [{ item: { id: SOCKS }, quantity: 1 }],
    buyer: { email: "ada@example.com" },
  });
  return (await response.json()) as Record<string, any>;
}

async function guestComplete(id: string, body: unknown, key?: string) {
  const response = await rest("POST", `/checkout-sessions/${id}/complete`, body, key);
  return { status: response.status, text: await response.text() };
}

// Everything the store wrote: documents, protocol trace and idempotency answers.
const everythingStored = () =>
  JSON.stringify(
    database()
      .query("select name from sqlite_master where type = 'table'")
      .all()
      .map((t) =>
        database()
          .query(`select * from "${(t as { name: string }).name}"`)
          .all(),
      ),
  );

beforeEach(() => freshStore());

const statusOf = async (id: string) =>
  ((await (await rest("GET", `/checkout-sessions/${id}`)).json()) as { status: string }).status;

describe("a guest agent that still sends a network token", () => {
  test("gets the migration error: nothing is charged and the checkout is as it was", async () => {
    const created = await guestCheckout();
    expect(created.status).toBe("ready_for_complete");
    const answer = await guestComplete(created.id, { payment: { instruments: [instrument()] } });
    expect(answer.status).toBe(400);
    const [message] = JSON.parse(answer.text).messages;
    expect(message.code).toBe("network_token_retired");
    for (const word of ["nothing was charged", "begin_checkout", "prepare_payment", "continue_url"])
      expect(message.content).toContain(word);
    expect(fake.payments).toHaveLength(0);
    expect(fake.sessions).toHaveLength(0);
    expect(list<PaymentRecord>("payments")).toHaveLength(0);
    expect(list("orders")).toHaveLength(0);
    expect(await statusOf(created.id)).toBe("ready_for_complete");
  });

  test("whatever the token holds, valid or not, the answer is the same and names no field of it", async () => {
    const created = await guestCheckout();
    for (const change of [{}, { expiry_month: 13 }, { number: "1" }, { expiry_year: 2020 }]) {
      const answer = await guestComplete(created.id, {
        payment: { instruments: [instrument(change)] },
      });
      const [message] = JSON.parse(answer.text).messages;
      expect([answer.status, message.code, message.path]).toEqual([
        400,
        "network_token_retired",
        "$.payment.instruments",
      ]);
    }
    // A credential of that type under no handler, or under the saved card's, is the same client.
    for (const sent of [
      { credential: instrument().credential },
      { ...instrument(), handler_id: "saved_card" },
      { id: "nt_1", handler_id: "network_token" },
    ]) {
      const answer = await guestComplete(created.id, { payment: { instruments: [sent] } });
      expect([answer.status, JSON.parse(answer.text).messages[0].code]).toEqual([
        400,
        "network_token_retired",
      ]);
    }
    expect(fake.payments).toHaveLength(0);
  });

  test("leaves no credential in the database, the trace or any answer", async () => {
    const created = await guestCheckout();
    const key = crypto.randomUUID();
    const body = { payment: { instruments: [instrument()] } };
    const first = await guestComplete(created.id, body, key);
    // The same body under the same key is the same refusal, and its stored hash is not a plain
    // hash of the body an old client sent.
    const replay = await guestComplete(created.id, body, key);
    expect([first.status, replay.status]).toEqual([400, 400]);
    const hashes = database()
      .query("select request_hash from idempotency")
      .all()
      .map((r) => (r as { request_hash: string }).request_hash);
    expect(hashes).not.toContain(sha256(canonicalJson(body)));
    for (const secret of [NUMBER, NUMBER.slice(0, 12)]) {
      expect(everythingStored()).not.toContain(secret);
      for (const answer of [first, replay]) expect(answer.text).not.toContain(secret);
    }
  });

  test("cannot pay with a saved card; an instrument naming nothing is refused, not a hand-over", async () => {
    const created = await guestCheckout();
    for (const [sent, status, code] of [
      [{ id: "card_0123456789abcdef0123", handler_id: "saved_card" }, 401, "identity_required"],
      [{ handler_id: "saved_card", type: "card" }, 401, "identity_required"],
      [{ id: "card_0123456789abcdef0123" }, 400, "unknown_instrument"],
      ["card", 400, "unknown_instrument"],
      [{ id: "x", handler_id: "apple_pay" }, 400, "unsupported_handler"],
    ] as const) {
      const answer = await guestComplete(created.id, { payment: { instruments: [sent] } });
      expect([answer.status, JSON.parse(answer.text).messages[0].code]).toEqual([status, code]);
    }
    expect(fake.payments).toHaveLength(0);
    expect(await statusOf(created.id)).toBe("ready_for_complete");
  });

  test("with no instrument hands the checkout to the shopper, who pays at continue_url", async () => {
    const created = await guestCheckout();
    const handed = await guestComplete(created.id, { payment: { instruments: [] } });
    expect(handed.status).toBe(200);
    const body = JSON.parse(handed.text);
    expect(body.status).toBe("requires_escalation");
    expect(body.continue_url).toBe(`${ORIGIN}/checkout/${created.id}`);
    expect(body.messages.map((m: { code: string }) => m.code)).toContain("shopper_pays");
    expect(await statusOf(created.id)).toBe("requires_escalation");
    // The agent cannot take it back; the shopper's Drop-in still opens.
    const later = await guestComplete(created.id, { payment: { instruments: [] } });
    expect(JSON.parse(later.text).status).toBe("requires_escalation");
    expect(fake.payments).toHaveLength(0);
    const open = () =>
      handle(
        new Request(`${ORIGIN}/api/checkouts/${created.id}/session`, {
          method: "POST",
          headers: { "x-forwarded-for": randomIp() },
        }),
      );
    // The agent gave an email only: the guest's name and phone are asked at the link first.
    const early = await open();
    expect(early.status).toBe(409);
    expect(JSON.parse(await early.text()).code).toBe("missing_buyer_details");
    const details = await handle(
      new Request(`${ORIGIN}/api/checkouts/${created.id}/email`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": randomIp() },
        body: JSON.stringify(GUEST_FORM),
      }),
    );
    expect(details.status).toBe(200);
    expect((await open()).status).toBe(200);
  });
});

describe("what the store publishes", () => {
  const getJson = async (path: string) => {
    const response = await handle(new Request(`${ORIGIN}${path}`));
    return { status: response.status, text: await response.text() };
  };

  test("the handler's schema address answers 410 with what replaced it", async () => {
    const gone = await getJson("/ucp/v1/handlers/network_token.json");
    expect(gone.status).toBe(410);
    const body = JSON.parse(gone.text);
    expect(body.error).toBe("network_token_retired");
    expect(body.replaced_by).toEqual(["begin_checkout", "prepare_payment", "continue_url"]);
    expect((await getJson("/ucp/v1/handlers/saved_card.json")).status).toBe(200);
  });

  test("no contract names the network token any more", async () => {
    const agent = await TestAgent.start("Reader");
    try {
      const { tools } = (
        await agent.mcp(
          "tools/list",
          {},
          { omitHeaders: ["poppy-session", "poppy-version"], token: null },
        )
      ).body.result;
      const published = [
        JSON.stringify(tools),
        (await getJson("/.well-known/ucp")).text,
        (await getJson("/ucp/v1/openapi.json")).text,
        (await getJson("/.well-known/poppy.json")).text,
        (await getJson("/poppy/tasks")).text,
      ];
      for (const text of published) {
        expect(text.length).toBeGreaterThan(100);
        expect(text).not.toMatch(/network.?token/i);
      }
    } finally {
      agent.stop();
    }
  });
});

describe("a signed-in agent", () => {
  let agent: TestAgent;
  beforeAll(async () => {
    agent = await TestAgent.start("Token agent");
  });
  afterAll(() => agent.stop());
  beforeEach(() => {
    agent.ip = randomIp();
  });

  const checkout = async () =>
    (
      await agent.tool("create_checkout", {
        checkout: { line_items: [{ item: { id: SOCKS }, quantity: 1 }] },
      })
    ).content;
  const complete = (id: string, instruments: unknown[]) =>
    agent.tool("complete_checkout", {
      meta: { "idempotency-key": crypto.randomUUID() },
      id,
      checkout: { payment: { instruments } },
    });

  test("that still sends a network token is never charged on the account's saved card instead", async () => {
    await agent.signIn({ spendLimitEur: 150 });
    const created = await checkout();
    // Alone, or beside the saved card it could have paid with, selected or not.
    for (const instruments of [
      [instrument()],
      [savedCard, instrument()],
      [
        { ...savedCard, selected: true },
        { ...instrument(), selected: false },
      ],
    ]) {
      const answer = await complete(created.id, instruments);
      expect(answer.isError).toBe(true);
      expect(JSON.stringify(answer.content)).toContain("network_token_retired");
      expect(JSON.stringify(answer.content)).not.toContain(NUMBER);
    }
    expect(fake.payments).toHaveLength(0);
    expect(grants()[0]!.spent).toBe(0);
    expect(list<PaymentRecord>("payments")).toHaveLength(0);
    // The same checkout is still payable the supported way.
    const paid = await complete(created.id, [savedCard]);
    expect(paid.content.status).toBe("completed");
    expect(fake.payments).toHaveLength(1);
    expect(grants()[0]!.spent).toBe(1695);
    const [record] = list<PaymentRecord>("payments");
    expect([record!.instrument, record!.reservation]).toEqual(["saved_card", "held"]);
  });

  test("over its remaining limit nothing is sent; the shopper approves", async () => {
    await agent.signIn({ spendLimitEur: 10 });
    const created = await checkout();
    expect(created.status).toBe("requires_escalation");
    const paid = await complete(created.id, [savedCard]);
    expect(paid.content.status).toBe("requires_escalation");
    expect(fake.payments).toHaveLength(0);
    expect(grants()[0]!.spent).toBe(0);
  });

  test("a refusal gives the reservation back", async () => {
    fake.answers = [
      { resultCode: "Refused", pspReference: "PSPREFUSED", refusalReason: "Refused" },
    ];
    await agent.signIn({ spendLimitEur: 150 });
    const created = await checkout();
    const refused = await complete(created.id, [savedCard]);
    expect(refused.content.status).toBe("ready_for_complete");
    expect(grants()[0]!.spent).toBe(0);
  });

  test("with no instrument also hands the checkout to the shopper, and reserves nothing", async () => {
    await agent.signIn({ spendLimitEur: 150 });
    const created = await checkout();
    const handed = await complete(created.id, []);
    expect(handed.content.status).toBe("requires_escalation");
    expect(handed.content.continue_url).toBe(`${ORIGIN}/checkout/${created.id}`);
    expect(fake.payments).toHaveLength(0);
    expect(grants()[0]!.spent).toBe(0);
  });
});

// ChatGPT, 2026-11-18: an agent with EUR 1 left was sent to the shopper for a EUR 63.95 shirt, and
// nothing told either of them where the limit is changed. The shopper changes it on the account
// page, on the same grant, without the agent signing in again.
describe("agent budget", () => {
  const SHIRT = "velune-oxford-shirt-white-l"; // 5900 + 495 shipping
  let agent: TestAgent;
  beforeAll(async () => {
    agent = await TestAgent.start("Budget agent");
  });
  afterAll(() => agent.stop());
  beforeEach(() => {
    agent.ip = randomIp();
  });

  const shirt = async () =>
    (
      await agent.tool("create_checkout", {
        checkout: { line_items: [{ item: { id: SHIRT }, quantity: 1 }] },
      })
    ).content;
  const pay = (id: string) =>
    agent.tool("complete_checkout", {
      meta: { "idempotency-key": crypto.randomUUID() },
      id,
      checkout: { payment: { instruments: [savedCard] } },
    });
  const read = async (id: string) => (await agent.tool("get_checkout", { id })).content;
  const setLimit = (
    grantId: string,
    change: Record<string, unknown>,
    headers: Record<string, string>,
  ) =>
    handle(
      new Request(`${ORIGIN}/api/account/grants/${grantId}`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": randomIp(), ...headers },
        body: JSON.stringify(change),
      }),
    );
  const asShopper = () => ({ cookie: agent.customerCookie });
  // signUpCustomer's password: raising a limit asks for it again.
  const confirmed = { confirm: { password: "correct horse battery" } };
  const errorOf = async (response: Response) => [
    response.status,
    ((await response.json()) as { error: string }).error,
  ];
  const post = (path: string, body: unknown, cookie: string) =>
    handle(
      new Request(`${ORIGIN}${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": randomIp(), cookie },
        body: JSON.stringify(body),
      }),
    );
  // The tests' origin is 127.0.0.1, which WebAuthn refuses as an RP ID; passkeys use localhost.
  const passkeyOf = async (cookie: string) => {
    const authenticator = await SoftAuthenticator.create("http://localhost:8003");
    const options = await (await post("/api/passkeys/register/options", confirmed, cookie)).json();
    const response = await authenticator.register(options.options);
    const saved = await post(
      "/api/passkeys/register/verify",
      { challengeId: options.challengeId, response },
      cookie,
    );
    expect(saved.status).toBe(200);
    return authenticator;
  };
  const passkeyConfirm = async (cookie: string, authenticator: SoftAuthenticator) => {
    const options = await (await post("/api/account/confirm/options", {}, cookie)).json();
    return {
      challengeId: options.challengeId,
      response: await authenticator.login(options.options),
    };
  };
  // The incident's state: a EUR 150 grant with EUR 149 spent.
  const spent149 = () => {
    const [grant] = grants();
    put("grants", grant!.id, { ...grant!, spent: 14900 });
    return grant!;
  };
  const eur = (amount: number) => ({ amount, currency: "EUR" });

  test("with EUR 1 left a EUR 63.95 checkout goes to the shopper and names where the limit is raised", async () => {
    await agent.signIn({ spendLimitEur: 150 });
    const grant = spent149();
    const manage = `${ORIGIN}/account#agent-${grant.id}`;
    const created = await shirt();
    expect(created.status).toBe("requires_escalation");
    expect(created.totals.find((t: { type: string }) => t.type === "total").amount).toBe(6395);
    expect(created.continue_url).toBe(`${ORIGIN}/checkout/${created.id}`);
    const message = created.messages.find(
      (m: { code: string }) => m.code === "spend_limit_exceeded",
    );
    expect(message.content).toContain("continue_url");
    expect(message.content).toContain(manage);
    expect(created.agent_budget).toEqual({
      spend_limit: eur(15000),
      spent: eur(14900),
      remaining: eur(100),
      manage_url: manage,
    });
    expect((await pay(created.id)).content.status).toBe("requires_escalation");
    expect(fake.payments).toHaveLength(0);
  });

  test("raised from EUR 150 to 220, EUR 71 is left; the agent pays on the same grant and EUR 7.05 remain", async () => {
    await agent.signIn({ spendLimitEur: 150 });
    const grant = spent149();
    const created = await shirt();
    expect(created.status).toBe("requires_escalation");
    expect(
      (await setLimit(grant.id, { spendLimit: 22000, ...confirmed }, asShopper())).status,
    ).toBe(200);
    const before = await read(created.id);
    expect([before.status, before.agent_budget.remaining]).toEqual([
      "ready_for_complete",
      eur(7100),
    ]);
    const paid = (await pay(created.id)).content;
    expect(paid.status).toBe("completed");
    expect(paid.agent_budget).toMatchObject({ spent: eur(21295), remaining: eur(705) });
    expect(grants()).toHaveLength(1);
    expect(grants()[0]).toMatchObject({ id: grant.id, spendLimit: 22000, spent: 21295 });
    expect(fake.payments).toHaveLength(1);
  });

  test("a lower limit stops the next payment, on a checkout opened before; what was spent stays", async () => {
    await agent.signIn({ spendLimitEur: 150 });
    const [grant] = grants();
    const created = await shirt();
    expect(created.status).toBe("ready_for_complete");
    expect((await setLimit(grant!.id, { spendLimit: 5000 }, asShopper())).status).toBe(200);
    expect((await pay(created.id)).content.status).toBe("requires_escalation");
    expect(fake.payments).toHaveLength(0);
    spent149();
    expect((await setLimit(grant!.id, { spendLimit: 4000 }, asShopper())).status).toBe(200);
    expect((await read(created.id)).agent_budget).toMatchObject({
      spend_limit: eur(4000),
      spent: eur(14900),
      remaining: eur(0),
    });
  });

  test("only the account's signed-in shopper changes a limit, up to EUR 1000, and not once the agent is disconnected", async () => {
    await agent.signIn({ spendLimitEur: 150 });
    const [grant] = grants();
    const other = await signUpCustomer();
    expect(
      (await setLimit(grant!.id, { spendLimit: 99900 }, { cookie: other.cookie })).status,
    ).toBe(404);
    const bearer = { authorization: `Bearer ${agent.accessToken}` };
    expect((await setLimit(grant!.id, { spendLimit: 99900 }, bearer)).status).toBe(401);
    expect(grants()[0]!.spendLimit).toBe(15000);
    expect(
      (await setLimit(grant!.id, { spendLimit: 500_000, ...confirmed }, asShopper())).status,
    ).toBe(200);
    expect(grants()[0]!.spendLimit).toBe(100_000);
    expect((await setLimit(grant!.id, { revoked: true }, asShopper())).status).toBe(200);
    const raised = await setLimit(grant!.id, { spendLimit: 90_000 }, asShopper());
    expect(raised.status).toBe(409);
    expect(grants()[0]).toMatchObject({ revoked: true, spendLimit: 100_000 });
  });

  test("raising a limit asks for the password again; a wrong one changes nothing; lowering does not ask", async () => {
    await agent.signIn({ spendLimitEur: 150 });
    const [grant] = grants();
    const raise = (extra: Record<string, unknown> = {}) =>
      setLimit(grant!.id, { spendLimit: 22000, ...extra }, asShopper());
    expect(await errorOf(await raise())).toEqual([401, "confirmation_required"]);
    expect(await errorOf(await raise({ confirm: {} }))).toEqual([401, "confirmation_required"]);
    const wrong = { confirm: { password: "not the password" } };
    expect(await errorOf(await raise(wrong))).toEqual([401, "invalid_login"]);
    expect(grants()[0]!.spendLimit).toBe(15000);
    expect((await raise(confirmed)).status).toBe(200);
    expect(grants()[0]!.spendLimit).toBe(22000);
    const shown = recentTrace(10, grant!.id).find((e) => e.path === "/account/grants");
    expect(shown?.detail).toEqual({ revoked: false, spendLimit: 22000, confirmedBy: "password" });
    expect((await setLimit(grant!.id, { spendLimit: 22000 }, asShopper())).status).toBe(200);
    expect((await setLimit(grant!.id, { spendLimit: 9000 }, asShopper())).status).toBe(200);
    expect((await setLimit(grant!.id, { revoked: true }, asShopper())).status).toBe(200);
    expect(grants()[0]).toMatchObject({ spendLimit: 9000, revoked: true });
  });

  test("wrong passwords at the confirmation count toward the account's sign-in limit", async () => {
    await agent.signIn({ spendLimitEur: 150 });
    const [grant] = grants();
    const wrong = { spendLimit: 22000, confirm: { password: "not the password" } };
    for (let i = 0; i < 10; i++)
      expect((await setLimit(grant!.id, wrong, asShopper())).status).toBe(401);
    const locked = await setLimit(grant!.id, { spendLimit: 22000, ...confirmed }, asShopper());
    expect(await errorOf(locked)).toEqual([429, "too_many_attempts"]);
    expect(grants()[0]!.spendLimit).toBe(15000);
    // The same counter as sign-in: the right password is refused there too, from a new address.
    const email = customerFromCookies(agent.customerCookie)!.email;
    const signIn = await handle(
      new Request(`${ORIGIN}/api/session`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": randomIp() },
        body: JSON.stringify({ email, password: confirmed.confirm.password }),
      }),
    );
    expect(await errorOf(signIn)).toEqual([429, "too_many_attempts"]);
  });

  test("a passkey of this account confirms a raise, once; another account's passkey or challenge does not", async () => {
    await agent.signIn({ spendLimitEur: 150 });
    const [grant] = grants();
    const raise = (spendLimit: number, confirm: unknown) =>
      setLimit(grant!.id, { spendLimit, confirm }, asShopper());
    const other = await signUpCustomer();
    expect(await errorOf(await post("/api/account/confirm/options", {}, other.cookie))).toEqual([
      409,
      "no_passkey",
    ]);
    expect((await post("/api/account/confirm/options", {}, "")).status).toBe(401);
    const own = await passkeyOf(agent.customerCookie);
    const stranger = await passkeyOf(other.cookie);

    const foreignKey = await passkeyConfirm(agent.customerCookie, stranger);
    expect(await errorOf(await raise(22000, foreignKey))).toEqual([401, "invalid_passkey"]);
    const foreignChallenge = await passkeyConfirm(other.cookie, own);
    expect(await errorOf(await raise(22000, foreignChallenge))).toEqual([401, "invalid_passkey"]);
    const login = await (await post("/api/passkeys/login/options", {}, "")).json();
    const signInChallenge = {
      challengeId: login.challengeId,
      response: await own.login(login.options, "localhost"),
    };
    expect(await errorOf(await raise(22000, signInChallenge))).toEqual([401, "invalid_passkey"]);
    expect(grants()[0]!.spendLimit).toBe(15000);

    const confirm = await passkeyConfirm(agent.customerCookie, own);
    expect((await raise(22000, confirm)).status).toBe(200);
    expect(await errorOf(await raise(30000, confirm))).toEqual([401, "invalid_passkey"]);
    expect(grants()[0]!.spendLimit).toBe(22000);
  });

  test("handing the checkout to the shopper reserves nothing of the agent's limit", async () => {
    await agent.signIn({ spendLimitEur: 150 });
    const created = await shirt();
    const handed = await agent.tool("complete_checkout", {
      meta: { "idempotency-key": crypto.randomUUID() },
      id: created.id,
      checkout: { payment: { instruments: [] } },
    });
    expect(handed.content.status).toBe("requires_escalation");
    expect(grants()[0]!.spent).toBe(0);
    expect((await read(created.id)).agent_budget.remaining).toEqual(eur(15000));
  });

  test("a limit posted as NaN at the consent is stored as zero, not as a limit that never caps", async () => {
    await agent.signIn({ spendLimitEur: Number.NaN });
    expect(grants()[0]!.spendLimit).toBe(0);
  });

  test("complete_checkout answers from the grant as it stands, not as the token found it", async () => {
    await agent.signIn({ spendLimitEur: 150 });
    const [grant] = grants();
    const created = await shirt();
    expect(created.status).toBe("ready_for_complete");
    const stale = authenticate(`Bearer ${agent.accessToken}`, "/mcp");
    if (!stale || stale === "invalid") throw new Error("the agent's token should be valid");
    put("grants", grant!.id, { ...grant!, spendLimit: 5000 });
    const answer = await OPERATIONS.complete_checkout!(
      { id: created.id, checkout: { payment: { instruments: [savedCard] } } },
      { auth: stale },
    );
    expect(answer.body).toMatchObject({
      status: "requires_escalation",
      agent_budget: { spend_limit: eur(5000), remaining: eur(5000) },
    });
    expect(fake.payments).toHaveLength(0);
  });
});
