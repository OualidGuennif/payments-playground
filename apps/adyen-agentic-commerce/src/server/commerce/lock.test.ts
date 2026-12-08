// One payment at a time per checkout across the shopper's Drop-in and an agent's complete: claims
// race, edits and cancels wait, a changed bag reloads the form, and Adyen's webhook alone settles a
// form's payment (ADR-034): its refusal frees the checkout, its authorisation places the order.
// Spec: knowledge/components/adyen-agentic-commerce.md
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import * as commerce from "./commerce";
import { customerById } from "../accounts/customers";
import { handle } from "../api";
import { get, list } from "../core/db";
import { type Auth, authenticate, grants, updateGrant } from "../oauth/oauth";
import { freshStore, GUEST, ORIGIN, randomIp, signUpCustomer, TestAgent } from "../testing/agent";
import * as adyen from "../payments/adyen";
import { fake } from "../testing/fake-adyen";

const SOCKS = "velune-rib-socks-oat-one-size"; // 1200 + 495 shipping
const OXFORD = "velune-oxford-shirt-white-s";
const items = (...ids: string[]) => ids.map((id) => ({ item: { id }, quantity: 1 }));
// An agent pays with the account's saved card, on its grant: the only way an agent pays.
const savedCard = {
  payment: { instruments: [{ id: commerce.cardAlias("TEST_STORED_VISA_1111") }] },
};
// A second card of the account, with the same last four digits.
const RENEWED = "TEST_STORED_VISA_1111_B";
const renewedCard = { payment: { instruments: [{ id: commerce.cardAlias(RENEWED) }] } };
const saveRenewed = () => {
  fake.cards = [...fake.cards, { ...fake.cards[0]!, storedPaymentMethodId: RENEWED }];
};

let agent: TestAgent;
let auth: Auth;
beforeAll(async () => {
  agent = await TestAgent.start("Lock agent");
});
afterAll(() => agent.stop());
beforeEach(async () => {
  freshStore();
  agent.ip = randomIp();
  await agent.signIn();
  auth = authenticate(`Bearer ${agent.accessToken}`, "/mcp") as Auth;
});
// The signed-in agent's complete on a checkout, as its tool call reaches the store.
const agentPays = (id: string, body = savedCard, as = auth) =>
  commerce.completeCheckout(commerce.loadCheckout(id, as), body, as);

// An agent's checkout the shopper opened at its link, with a Drop-in session started there.
async function openedOnTheWeb() {
  const checkout = commerce.createCheckout({
    line_items: items(SOCKS),
    buyer: GUEST,
  });
  const session = await commerce.startShopperSession(checkout);
  return { checkout, session };
}

const reload = (id: string) => commerce.loadCheckout(id, "browser");
// Adyen's refusal names the payment it refuses: pass its PSP reference once Adyen gave one.
const refusal = (merchantReference: string, pspReference = "PSPREFUSED") =>
  ({
    eventCode: "AUTHORISATION",
    success: "false",
    merchantReference,
    pspReference,
  }) as never;
// Adyen's webhook for a payment it authorised: the only thing that places a form's order.
const authorised = (merchantReference: string, pspReference = "PSPWEB") =>
  ({
    eventCode: "AUTHORISATION",
    success: "true",
    merchantReference,
    pspReference,
  }) as never;
const codeOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    return (error as commerce.CommerceError).msg.code;
  }
  return "passed";
};

describe("payment lock", () => {
  test("a Drop-in claim holds the checkout; the agent's complete then sends nothing", async () => {
    const { checkout, session } = await openedOnTheWeb();
    commerce.claimWebPayment(checkout.id, session.id);
    const answered = await agentPays(checkout.id);
    expect(fake.payments).toHaveLength(0);
    expect(answered.phase).toBe("open");
    const seen = commerce.assess(reload(checkout.id), undefined, []);
    expect(seen.status).toBe("complete_in_progress");
    expect(seen.messages.map((m) => m.code)).toContain("payment_in_progress");
  });

  test("an agent that paid first makes the Drop-in claim refuse", async () => {
    const { checkout, session } = await openedOnTheWeb();
    await agentPays(checkout.id);
    expect(fake.payments).toHaveLength(1);
    expect(codeOf(() => commerce.claimWebPayment(checkout.id, session.id))).toBe(
      "payment_in_progress",
    );
  });

  test("the agent's claim and the Drop-in claim race: one payment, the other refused", async () => {
    const { checkout, session } = await openedOnTheWeb();
    let web = "not run";
    // The Drop-in claim lands while the agent's saved cards are being read.
    fake.onLookup = () => {
      web = codeOf(() => commerce.claimWebPayment(checkout.id, session.id));
    };
    await agentPays(checkout.id);
    expect(web).toBe("passed");
    expect(fake.payments).toHaveLength(0);
  });

  test("two Drop-in tabs: no second session while the first holds, and the first may retry", async () => {
    const { checkout, session } = await openedOnTheWeb();
    commerce.claimWebPayment(checkout.id, session.id);
    const attempts = reload(checkout.id).attempts;
    let second = "passed";
    try {
      await commerce.startShopperSession(reload(checkout.id));
    } catch (error) {
      second = (error as commerce.CommerceError).msg.code;
    }
    expect(second).toBe("payment_in_progress");
    // The first payment's attempt stands, so its refusal still reopens the checkout and its form
    // may still retry.
    expect(reload(checkout.id).attempts).toBe(attempts);
    expect(codeOf(() => commerce.claimWebPayment(checkout.id, session.id))).toBe("passed");
  });

  test("the same session may claim again (a retry after a refused card in the form)", async () => {
    const { checkout, session } = await openedOnTheWeb();
    commerce.claimWebPayment(checkout.id, session.id);
    expect(codeOf(() => commerce.claimWebPayment(checkout.id, session.id))).toBe("passed");
  });

  test("edits and cancels wait while a payment holds the checkout", async () => {
    const { checkout, session } = await openedOnTheWeb();
    commerce.claimWebPayment(checkout.id, session.id);
    expect(
      codeOf(() =>
        commerce.updateCheckout(reload(checkout.id), { line_items: items(SOCKS, OXFORD) }),
      ),
    ).toBe("payment_in_progress");
    expect(codeOf(() => commerce.cancelCheckout(reload(checkout.id)))).toBe("payment_in_progress");
  });

  test("a bag changed after the form opened reloads it instead of paying the old bag", async () => {
    const { checkout, session } = await openedOnTheWeb();
    commerce.updateCheckout(reload(checkout.id), { line_items: items(SOCKS, OXFORD) });
    expect(codeOf(() => commerce.claimWebPayment(checkout.id, session.id))).toBe(
      "checkout_changed",
    );
    expect(reload(checkout.id).paying).toBeUndefined();
  });

  test("an unknown session or checkout claims nothing", async () => {
    const { checkout } = await openedOnTheWeb();
    expect(codeOf(() => commerce.claimWebPayment(checkout.id, "CS_forged"))).toBe("not_found");
    expect(codeOf(() => commerce.claimWebPayment("chk_none", "CS_forged"))).toBe("not_found");
  });

  test("a refusal webhook of the form's payment frees the checkout for the agent", async () => {
    const { checkout, session } = await openedOnTheWeb();
    commerce.claimWebPayment(checkout.id, session.id);
    commerce.applyNotification(refusal(`${checkout.id}-s1`));
    expect(reload(checkout.id).paying).toBeUndefined();
    await agentPays(checkout.id);
    expect(fake.payments).toHaveLength(1);
  });

  test("a refusal webhook frees the checkout; another payment's hold stays", async () => {
    const { checkout, session } = await openedOnTheWeb();
    commerce.claimWebPayment(checkout.id, session.id);
    const reference = `${checkout.id}-s1`;
    commerce.applyNotification({
      eventCode: "AUTHORISATION",
      success: "false",
      merchantReference: `${checkout.id}-s0`,
    } as never);
    expect(reload(checkout.id).paying?.reference).toBe(reference);
    commerce.applyNotification({
      eventCode: "AUTHORISATION",
      success: "false",
      merchantReference: reference,
      pspReference: "PSPREFUSED",
    } as never);
    expect(reload(checkout.id).paying).toBeUndefined();
  });

  test("an AUTHORISATION webhook places one order and clears the hold", async () => {
    const { checkout, session } = await openedOnTheWeb();
    commerce.claimWebPayment(checkout.id, session.id);
    expect(commerce.applyNotification(authorised(`${checkout.id}-s1`))).toBe(
      "order placed from webhook",
    );
    const done = reload(checkout.id);
    expect(done.phase).toBe("completed");
    expect(done.paying).toBeUndefined();
    expect(list<commerce.Order>("orders")).toHaveLength(1);
  });

  test("a held form stays held until Adyen's webhook: the store asks Adyen nothing", async () => {
    const { checkout, session } = await openedOnTheWeb();
    commerce.claimWebPayment(checkout.id, session.id);
    expect("sessionResult" in adyen).toBe(false);
    expect("finishShopperSession" in commerce).toBe(false);
    expect(commerce.payingNow(reload(checkout.id))?.reference).toBe(`${checkout.id}-s1`);
    expect(list<commerce.Order>("orders")).toHaveLength(0);
  });

  // A Drop-in payment that skipped the hold (a modified browser) is authorised while the agent's
  // call is in flight; the agent's late answer must not reopen the paid checkout.
  for (const [name, answer] of [
    ["refusal", { resultCode: "Refused", refusalReason: "Refused" }],
    ["error", new Error("timeout")],
  ] as const) {
    test(`an agent's ${name} answering after the order was placed leaves the order`, async () => {
      const { checkout } = await openedOnTheWeb();
      fake.during = () =>
        commerce.applyNotification({
          eventCode: "AUTHORISATION",
          success: "true",
          merchantReference: `${checkout.id}-s1`,
          pspReference: "PSPWEB",
        } as never);
      fake.answers.push(answer);
      await agentPays(checkout.id);
      const after = reload(checkout.id);
      expect(after.phase).toBe("completed");
      expect(list<commerce.Order>("orders")).toHaveLength(1);
    });
  }

  // The same Drop-in payment, authorised for another amount, holds the checkout as a mismatch.
  const mismatchDuring = (id: string) => () =>
    commerce.applyNotification({
      eventCode: "AUTHORISATION",
      success: "true",
      merchantReference: `${id}-s1`,
      pspReference: "PSPWEB",
      amount: { value: 1, currency: "EUR" },
    } as never);
  const held = (id: string) => get<commerce.Checkout>("checkouts", id);
  const codeAt = (reference: string) =>
    list<commerce.PaymentRecord>("payments").find((p) => p.reference === reference)?.resultCode;

  for (const [name, answer] of [
    ["refusal", { resultCode: "Refused", refusalReason: "Refused" }],
    ["error", new Error("timeout")],
  ] as const) {
    test(`an agent's ${name} answering after an amount mismatch keeps the checkout held`, async () => {
      const { checkout } = await openedOnTheWeb();
      fake.during = mismatchDuring(checkout.id);
      fake.answers.push(answer);
      await agentPays(checkout.id);
      expect(held(checkout.id)?.phase).toBe("complete_in_progress");
      expect(held(checkout.id)?.lastMessage?.code).toBe("amount_mismatch");
    });
  }

  test("an agent's pending answer after the order was placed answers with the order", async () => {
    const { checkout } = await openedOnTheWeb();
    fake.during = () =>
      commerce.applyNotification({
        eventCode: "AUTHORISATION",
        success: "true",
        merchantReference: `${checkout.id}-s1`,
        pspReference: "PSPWEB",
      } as never);
    fake.answers.push({ resultCode: "Pending", pspReference: "PSPPENDING" });
    const answered = await agentPays(checkout.id);
    expect(answered.phase).toBe("completed");
  });

  test("a re-claim of the held form keeps its payer, or names the one signed in since", async () => {
    const { checkout, session } = await openedOnTheWeb();
    commerce.claimWebPayment(checkout.id, session.id, Date.now(), "cus_payer");
    commerce.claimWebPayment(checkout.id, session.id);
    expect(held(checkout.id)?.payerId).toBe("cus_payer");
    const { checkout: later, session: form } = await openedOnTheWeb();
    commerce.claimWebPayment(later.id, form.id);
    commerce.claimWebPayment(later.id, form.id, Date.now(), "cus_signed_in");
    expect(held(later.id)?.payerId).toBe("cus_signed_in");
  });

  test("the form's webhook sent again never turns an amount mismatch into an order", async () => {
    const { checkout, session } = await openedOnTheWeb();
    commerce.claimWebPayment(checkout.id, session.id);
    mismatchDuring(checkout.id)();
    expect(commerce.applyNotification(authorised(`${checkout.id}-s1`))).toBe(
      "amount mismatch held, no order",
    );
    expect(held(checkout.id)?.lastMessage?.code).toBe("amount_mismatch");
    expect(list<commerce.Order>("orders")).toHaveLength(0);
  });

  test("a refusal webhook never reopens a checkout held as an amount mismatch", async () => {
    const { checkout, session } = await openedOnTheWeb();
    commerce.claimWebPayment(checkout.id, session.id);
    mismatchDuring(checkout.id)();
    commerce.applyNotification(refusal(`${checkout.id}-s1`, "PSPWEB"));
    expect(held(checkout.id)?.phase).toBe("complete_in_progress");
    expect(held(checkout.id)?.lastMessage?.code).toBe("amount_mismatch");
  });

  // The shopper's 3-D Secure outlasted the hold and an agent claimed the checkout: the form's
  // refusal webhook lands while the agent's call is in flight.
  test("a Drop-in refusal webhook during an agent's call leaves the checkout to the agent", async () => {
    const { checkout, session } = await openedOnTheWeb();
    commerce.claimWebPayment(checkout.id, session.id, Date.now() - commerce.PAYING_MS - 1);
    let during: string | undefined;
    fake.during = () => {
      commerce.applyNotification(refusal(`${checkout.id}-s1`));
      during = held(checkout.id)?.phase;
    };
    const answered = await agentPays(checkout.id);
    expect(during).toBe("complete_in_progress");
    expect(answered.phase).toBe("completed");
    expect(list<commerce.Order>("orders")).toHaveLength(1);
  });

  test("an agent's refusal webhook never reopens an amount mismatch held during its call", async () => {
    const { checkout } = await openedOnTheWeb();
    fake.during = mismatchDuring(checkout.id);
    fake.answers.push({ resultCode: "Pending", pspReference: "PSPAGENT" });
    await agentPays(checkout.id);
    // The refusal reaches the reopen rule: both the held mismatch and the authorised payment
    // behind it keep the checkout from reopening.
    expect(commerce.applyNotification(refusal(`${checkout.id}-a2`, "PSPAGENT"))).toBe(
      "refusal recorded",
    );
    expect(codeAt(`${checkout.id}-a2`)).toBe("Refused");
    expect(held(checkout.id)?.phase).toBe("complete_in_progress");
    expect(held(checkout.id)?.lastMessage?.code).toBe("amount_mismatch");
  });

  test("an agent's pending answer never makes a payment its webhook refused pending again", async () => {
    const { checkout } = await openedOnTheWeb();
    fake.during = () => commerce.applyNotification(refusal(`${checkout.id}-a2`));
    fake.answers.push({ resultCode: "Pending", pspReference: "PSPAGENT" });
    await agentPays(checkout.id);
    const record = list<{ reference: string; resultCode?: string }>("payments").find(
      (p) => p.reference === `${checkout.id}-a2`,
    );
    expect(record?.resultCode).toBe("Refused");
    expect(held(checkout.id)?.phase).toBe("open");
  });

  const sentReferences = () => fake.payments.map((p) => (p as { reference: string }).reference);

  test("a payment its webhook refused after a network error is not sent again", async () => {
    const { checkout } = await openedOnTheWeb();
    fake.answers.push(new Error("timeout"));
    await agentPays(checkout.id);
    expect(held(checkout.id)?.phase).toBe("open");
    commerce.applyNotification(refusal(`${checkout.id}-a2`));
    fake.answers.push({ resultCode: "Pending", pspReference: "PSPAGENT" });
    await agentPays(checkout.id);
    expect(sentReferences()).toEqual([`${checkout.id}-a2`, `${checkout.id}-a3`]);
    const rows = list<{ reference: string }>("payments").filter(
      (p) => p.reference === `${checkout.id}-a2`,
    );
    expect(rows).toHaveLength(1);
  });

  test("a second network error keeps a refusal its webhook recorded meanwhile", async () => {
    const { checkout } = await openedOnTheWeb();
    fake.answers.push(new Error("timeout"));
    await agentPays(checkout.id);
    // The retry's call is in flight when the first call's refusal lands, then times out too.
    fake.during = () => commerce.applyNotification(refusal(`${checkout.id}-a2`));
    fake.answers.push(new Error("timeout"));
    await agentPays(checkout.id);
    const first = list<{ reference: string; resultCode?: string }>("payments").find(
      (p) => p.reference === `${checkout.id}-a2`,
    );
    expect(first?.resultCode).toBe("Refused");
    fake.answers.push({ resultCode: "Pending", pspReference: "PSPAGENT" });
    await agentPays(checkout.id);
    expect(sentReferences()).toEqual([
      `${checkout.id}-a2`,
      `${checkout.id}-a2`,
      `${checkout.id}-a3`,
    ]);
  });

  test("a retry with another bag after a network error is a new payment", async () => {
    const { checkout } = await openedOnTheWeb();
    fake.answers.push(new Error("timeout"));
    await agentPays(checkout.id);
    commerce.updateCheckout(held(checkout.id)!, { line_items: items(SOCKS, OXFORD) });
    fake.answers.push({ resultCode: "Pending", pspReference: "PSPAGENT" });
    await agentPays(checkout.id);
    expect(sentReferences()).toEqual([`${checkout.id}-a2`, `${checkout.id}-a3`]);
    const first = list<{ reference: string; amount: number }>("payments").find(
      (p) => p.reference === `${checkout.id}-a2`,
    );
    expect(first?.amount).toBe(1695);
  });

  test("a retry in the same form after a refusal webhook is paid by its own webhook", async () => {
    const { checkout, session } = await openedOnTheWeb();
    const reference = `${checkout.id}-s1`;
    commerce.claimWebPayment(checkout.id, session.id);
    // The first card is refused; the form stays open, on its session, for another.
    commerce.applyNotification(refusal(reference, "PSP1"));
    expect(reload(checkout.id).paying).toBeUndefined();
    expect(held(checkout.id)?.phase).toBe("open");
    commerce.claimWebPayment(checkout.id, session.id);
    expect(commerce.applyNotification(authorised(reference, "PSP2"))).toBe(
      "order placed from webhook",
    );
    expect(codeAt(reference)).toBe("Authorised");
    expect(list<commerce.Order>("orders")).toHaveLength(1);
  });

  test("a refusal webhook of an older form leaves the hold of a newer one", async () => {
    const { checkout, session } = await openedOnTheWeb();
    commerce.claimWebPayment(checkout.id, session.id, Date.now() - commerce.PAYING_MS - 1);
    const newer = await commerce.startShopperSession(reload(checkout.id));
    commerce.claimWebPayment(checkout.id, newer.id, Date.now(), "cus_newer");
    commerce.applyNotification(refusal(`${checkout.id}-s1`));
    expect(held(checkout.id)?.phase).toBe("open");
    expect(commerce.payingNow(reload(checkout.id))?.reference).toBe(`${checkout.id}-s2`);
    expect(held(checkout.id)?.payerId).toBe("cus_newer");
  });

  test("an agent's success webhook never turns a held amount mismatch into an order", async () => {
    const { checkout } = await openedOnTheWeb();
    fake.during = mismatchDuring(checkout.id);
    fake.answers.push({ resultCode: "Pending", pspReference: "PSPAGENT" });
    await agentPays(checkout.id);
    commerce.applyNotification({
      eventCode: "AUTHORISATION",
      success: "true",
      merchantReference: `${checkout.id}-a2`,
      pspReference: "PSPAGENT",
    } as never);
    expect(held(checkout.id)?.lastMessage?.code).toBe("amount_mismatch");
    expect(list<commerce.Order>("orders")).toHaveLength(0);
  });

  test("a retry with another card of the same last four digits is a new payment", async () => {
    saveRenewed();
    const { checkout } = await openedOnTheWeb();
    fake.answers.push(new Error("timeout"));
    await agentPays(checkout.id);
    fake.answers.push({ resultCode: "Pending", pspReference: "PSPAGENT" });
    await agentPays(checkout.id, renewedCard);
    expect(sentReferences()).toEqual([`${checkout.id}-a2`, `${checkout.id}-a3`]);
  });

  test("a late refusal of an earlier card leaves the form's authorised payment authorised", async () => {
    const { checkout, session } = await openedOnTheWeb();
    commerce.claimWebPayment(checkout.id, session.id);
    commerce.applyNotification(authorised(`${checkout.id}-s1`, "PSP2"));
    expect(commerce.applyNotification(refusal(`${checkout.id}-s1`, "PSP1"))).toBe(
      "refusal of an earlier attempt",
    );
    expect(codeAt(`${checkout.id}-s1`)).toBe("Authorised");
    expect(list<commerce.Order>("orders")).toHaveLength(1);
  });

  test("an agent payment Adyen answered with Error is not resent under its key", async () => {
    const { checkout } = await openedOnTheWeb();
    fake.answers.push({ resultCode: "Error", refusalReason: "Internal error" });
    await agentPays(checkout.id);
    fake.answers.push({ resultCode: "Pending", pspReference: "PSPAGENT" });
    await agentPays(checkout.id);
    expect(sentReferences()).toEqual([`${checkout.id}-a2`, `${checkout.id}-a3`]);
  });

  test("a hold past its time holds nothing", async () => {
    const { checkout, session } = await openedOnTheWeb();
    const at = Date.now();
    commerce.claimWebPayment(checkout.id, session.id, at);
    const later = at + commerce.PAYING_MS + 1;
    expect(commerce.payingNow(reload(checkout.id), later)).toBeUndefined();
    expect(commerce.payingNow(reload(checkout.id), at + 1000)).toBeDefined();
  });

  test("a browser signed out of the account starts three forms and three holds on its checkout, 15 minutes each", async () => {
    const customer = customerById(grants()[0]?.customerId ?? "");
    if (!customer) throw new Error("the agent's sign-in made no account");
    const checkout = commerce.createCheckout({ line_items: items(SOCKS) }, undefined, { customer });
    const at = Date.now();
    // One form held again and again: each hold ends in its own 15 minutes, re-claims included.
    const form = await commerce.startShopperSession(reload(checkout.id));
    for (let i = 0; i < commerce.FOREIGN_FORMS_MAX; i++) {
      const from = at + i * (commerce.PAYING_MS + 1000);
      commerce.claimWebPayment(checkout.id, form.id, from);
      commerce.claimWebPayment(checkout.id, form.id, from + 10 * 60_000);
      expect(
        commerce.payingNow(reload(checkout.id), from + commerce.PAYING_MS + 1),
      ).toBeUndefined();
    }
    const later = at + commerce.FOREIGN_FORMS_MAX * (commerce.PAYING_MS + 1000);
    expect(codeOf(() => commerce.claimWebPayment(checkout.id, form.id, later))).toBe(
      "account_sign_in_required",
    );
    // The last hold ends unpaid (its refusal webhook).
    commerce.releasePayment(checkout.id, `${checkout.id}-s1`);
    // New forms without a hold: each start retires the account's open form, so they are capped too.
    for (let i = 1; i < commerce.FOREIGN_FORMS_MAX; i++)
      await commerce.startShopperSession(reload(checkout.id));
    const attempts = reload(checkout.id).attempts;
    await expect(commerce.startShopperSession(reload(checkout.id))).rejects.toThrow(
      "Sign in to the account",
    );
    expect(reload(checkout.id).attempts).toBe(attempts);
    // The account, signed in, still starts its form and pays; it is never counted.
    const own = await commerce.startShopperSession(reload(checkout.id), customer);
    expect(codeOf(() => commerce.claimWebPayment(checkout.id, own.id, later, customer.id))).toBe(
      "passed",
    );
    expect(reload(checkout.id)).toMatchObject({
      foreignHolds: commerce.FOREIGN_FORMS_MAX,
      foreignSessions: commerce.FOREIGN_FORMS_MAX,
    });
  });
});

describe("POST /api/checkouts/:id/pay-intent", () => {
  const payIntent = async (id: string, body: unknown) => {
    const response = await handle(
      new Request(`${ORIGIN}/api/checkouts/${id}/pay-intent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": randomIp() },
        body: JSON.stringify(body),
      }),
    );
    return { status: response.status, body: (await response.json()) as Record<string, unknown> };
  };

  test("holds for the form's session and names the refusal's code for another", async () => {
    // Two tabs opened the form before either paid; the newer session pays first.
    const { checkout, session } = await openedOnTheWeb();
    const second = await commerce.startShopperSession(reload(checkout.id));
    const held = await payIntent(checkout.id, { sessionId: second.id });
    expect(held.status).toBe(200);
    expect(held.body.held).toBe(true);
    const refused = await payIntent(checkout.id, { sessionId: session.id });
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe("payment_in_progress");
  });

  test("a missing or forged session holds nothing", async () => {
    const { checkout } = await openedOnTheWeb();
    expect((await payIntent(checkout.id, {})).status).toBe(404);
    expect((await payIntent(checkout.id, { sessionId: 42 })).status).toBe(404);
    expect(reload(checkout.id).paying).toBeUndefined();
  });
});

// ADR-034: a page shows what Adyen Web told it and reports none of it to the store.
describe("the browser reports no payment result", () => {
  const post = async (path: string, body: unknown, cookie?: string) => {
    const response = await handle(
      new Request(`${ORIGIN}${path}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": randomIp(),
          ...(cookie ? { cookie } : {}),
        },
        body: JSON.stringify(body),
      }),
    );
    const answer = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    return { status: response.status, body: answer };
  };

  test("no route takes a session's result: nothing is ordered and the hold stays", async () => {
    const { checkout, session } = await openedOnTheWeb();
    commerce.claimWebPayment(checkout.id, session.id);
    const sent = await post(`/api/checkouts/${checkout.id}/session-result`, {
      sessionId: session.id,
      sessionResult: "r",
    });
    expect(sent.status).toBe(404);
    expect(list<commerce.Order>("orders")).toHaveLength(0);
    expect(commerce.payingNow(reload(checkout.id))?.reference).toBe(`${checkout.id}-s1`);
  });

  test("a saved card is read again for the account's own card session only", async () => {
    const ada = await signUpCustomer();
    const other = await signUpCustomer();
    const session = await post("/api/account/card-session", {}, ada.cookie);
    expect(session.status).toBe(200);
    const mine = await post("/api/account/card-result", { sessionId: session.body.id }, ada.cookie);
    expect(mine.status).toBe(200);
    expect(mine.body).not.toHaveProperty("result");
    expect((mine.body.account as { cards: unknown[] }).cards).toHaveLength(1);
    const theirs = await post(
      "/api/account/card-result",
      { sessionId: session.body.id },
      other.cookie,
    );
    expect(theirs.status).toBe(502);
    expect((await post("/api/account/card-result", { sessionId: session.body.id })).status).toBe(
      401,
    );
  });
});

describe("one payment at a time per account", () => {
  test("a Drop-in hold on one checkout stops the account's agent paying another", async () => {
    agent.ip = randomIp();
    await agent.signIn();
    const auth = authenticate(`Bearer ${agent.accessToken}`, "/mcp") as Auth;
    const customer = customerById(grants()[0]!.customerId)!;
    const theirs = commerce.createCheckout({ line_items: items(SOCKS) }, auth);
    const web = commerce.createCheckout({ line_items: items(OXFORD) }, undefined, { customer });
    const session = await commerce.startShopperSession(web, customer);
    commerce.claimWebPayment(web.id, session.id);
    await expect(
      commerce.completeCheckout(commerce.loadCheckout(theirs.id, auth), savedCard, auth),
    ).rejects.toThrow("already in progress");
    expect(fake.payments).toHaveLength(0);
  });

  test("a guest bag the signed-in shopper is paying stops the account's other payments", async () => {
    agent.ip = randomIp();
    await agent.signIn();
    const auth = authenticate(`Bearer ${agent.accessToken}`, "/mcp") as Auth;
    const customer = customerById(grants()[0]!.customerId)!;
    const theirs = commerce.createCheckout({ line_items: items(SOCKS) }, auth);
    // A bag opened as a guest, then paid from a tab where the shopper has signed in since.
    const { checkout: guest, session } = await openedOnTheWeb();
    commerce.claimWebPayment(guest.id, session.id, Date.now(), customer.id);
    expect(commerce.accountPaying(customer.id, theirs.id)).toBe(true);
    await expect(
      commerce.completeCheckout(commerce.loadCheckout(theirs.id, auth), savedCard, auth),
    ).rejects.toThrow("already in progress");
    expect(fake.payments).toHaveLength(0);
    // The hold ends with its payment: released, it stops nothing.
    commerce.releasePayment(guest.id, `${guest.id}-s1`);
    expect(commerce.accountPaying(customer.id, theirs.id)).toBe(false);
  });

  test("a refused agent payment gives its budget back when the shopper's payment placed the order", async () => {
    agent.ip = randomIp();
    await agent.signIn();
    const auth = authenticate(`Bearer ${agent.accessToken}`, "/mcp") as Auth;
    const customer = customerById(grants()[0]!.customerId)!;
    const theirs = commerce.createCheckout({ line_items: items(SOCKS) }, auth);
    await commerce.startShopperSession(theirs, customer);
    fake.during = () =>
      commerce.applyNotification({
        eventCode: "AUTHORISATION",
        success: "true",
        merchantReference: `${theirs.id}-s1`,
        pspReference: "PSPWEB",
      } as never);
    fake.answers.push({ resultCode: "Pending", pspReference: "PSPAGENT" });
    await commerce.completeCheckout(commerce.loadCheckout(theirs.id, auth), savedCard, auth);
    expect(grants()[0]!.spent).toBe(1695);
    commerce.applyNotification(refusal(`${theirs.id}-a2`, "PSPAGENT"));
    expect(list<commerce.Order>("orders")).toHaveLength(1);
    expect(grants()[0]!.spent).toBe(0);
  });

  test("a late webhook settles a payment on the grant it was reserved on", async () => {
    agent.ip = randomIp();
    await agent.signIn();
    const first = authenticate(`Bearer ${agent.accessToken}`, "/mcp") as Auth;
    const theirs = commerce.createCheckout({ line_items: items(SOCKS) }, first);
    saveRenewed();
    fake.answers.push(new Error("timeout"));
    await commerce.completeCheckout(commerce.loadCheckout(theirs.id, first), savedCard, first);
    // The shopper disconnects the agent and approves it again, which makes a second grant (a
    // consent while the first is live would widen it, ADR-031); its next payment is a new one.
    updateGrant(first.grant.id, { revoked: true });
    await agent.signIn();
    const second = authenticate(`Bearer ${agent.accessToken}`, "/mcp") as Auth;
    expect(second.grant.id).not.toBe(first.grant.id);
    fake.answers.push({ resultCode: "Pending", pspReference: "PSPAGENT" });
    await agentPays(theirs.id, renewedCard, second);
    // Adyen had authorised the first payment after all.
    commerce.applyNotification({
      eventCode: "AUTHORISATION",
      success: "true",
      merchantReference: `${theirs.id}-a1`,
      pspReference: "PSPFIRST",
    } as never);
    const spent = (id: string) => grants().find((g) => g.id === id)?.spent;
    expect(spent(first.grant.id)).toBe(1695);
    expect(spent(second.grant.id)).toBe(1695);
  });

  test("a payment authorised after another placed the order still counts on its grant", async () => {
    agent.ip = randomIp();
    await agent.signIn();
    const auth = authenticate(`Bearer ${agent.accessToken}`, "/mcp") as Auth;
    const customer = customerById(auth.grant.customerId)!;
    const theirs = commerce.createCheckout({ line_items: items(SOCKS) }, auth);
    fake.answers.push(new Error("timeout"));
    await commerce.completeCheckout(commerce.loadCheckout(theirs.id, auth), savedCard, auth);
    // The shopper pays the reopened checkout in the form, which places the order.
    const session = await commerce.startShopperSession(reload(theirs.id), customer);
    commerce.claimWebPayment(theirs.id, session.id);
    commerce.applyNotification(authorised(`${theirs.id}-s${reload(theirs.id).attempts}`));
    expect(list<commerce.Order>("orders")).toHaveLength(1);
    // Adyen had authorised the agent's payment after all: it is cancelled by hand, and counts.
    commerce.applyNotification({
      eventCode: "AUTHORISATION",
      success: "true",
      merchantReference: `${theirs.id}-a1`,
      pspReference: "PSPFIRST",
    } as never);
    expect(grants().find((g) => g.id === auth.grant.id)?.spent).toBe(1695);
  });

  test("a payer whose hold has ended is not held by a later payment on that bag", async () => {
    agent.ip = randomIp();
    await agent.signIn();
    const customer = customerById(grants()[0]!.customerId)!;
    const own = commerce.createCheckout({ line_items: items(OXFORD) }, undefined, { customer });
    const ownSession = await commerce.startShopperSession(own, customer);
    // The shopper's hold on a guest bag runs out; another account's agent then pays that bag,
    // still pending.
    const { checkout: guest, session } = await openedOnTheWeb();
    const expired = Date.now() - commerce.PAYING_MS - 1;
    commerce.claimWebPayment(guest.id, session.id, expired, customer.id);
    const other = await TestAgent.start("Other agent");
    await other.signIn();
    const theirs = authenticate(`Bearer ${other.accessToken}`, "/mcp") as Auth;
    other.stop();
    expect(theirs.grant.customerId).not.toBe(customer.id);
    fake.answers.push({ resultCode: "Pending", pspReference: "PSPPENDING" });
    await agentPays(guest.id, savedCard, theirs);
    expect(reload(guest.id).phase).toBe("complete_in_progress");
    expect(commerce.accountPaying(customer.id, own.id)).toBe(false);
    expect(codeOf(() => commerce.claimWebPayment(own.id, ownSession.id))).toBe("passed");
  });

  test("a released or refused Drop-in payment leaves no payer on the bag", async () => {
    agent.ip = randomIp();
    await agent.signIn();
    const customer = customerById(grants()[0]!.customerId)!;
    const payerOf = (id: string) => get<commerce.Checkout>("checkouts", id)?.payerId;
    const { checkout: released, session } = await openedOnTheWeb();
    commerce.claimWebPayment(released.id, session.id, Date.now(), customer.id);
    expect(payerOf(released.id)).toBe(customer.id);
    commerce.releasePayment(released.id, `${released.id}-s1`);
    expect(payerOf(released.id)).toBeUndefined();
    // Adyen's webhook refuses a second bag's payment.
    const { checkout: refused, session: second } = await openedOnTheWeb();
    commerce.claimWebPayment(refused.id, second.id, Date.now(), customer.id);
    expect(payerOf(refused.id)).toBe(customer.id);
    commerce.applyNotification(refusal(`${refused.id}-s1`));
    expect(reload(refused.id).phase).toBe("open");
    expect(payerOf(refused.id)).toBeUndefined();
  });

  test("an agent paying for the account stops a Drop-in claim on another checkout", async () => {
    agent.ip = randomIp();
    await agent.signIn();
    const auth = authenticate(`Bearer ${agent.accessToken}`, "/mcp") as Auth;
    const customer = customerById(grants()[0]!.customerId)!;
    const web = commerce.createCheckout({ line_items: items(OXFORD) }, undefined, { customer });
    const session = await commerce.startShopperSession(web, customer);
    const theirs = commerce.createCheckout({ line_items: items(SOCKS) }, auth);
    // Adyen keeps the agent's payment pending, so it stays in progress.
    fake.answers.push({ resultCode: "Pending", pspReference: "PSPPENDING" });
    await commerce.completeCheckout(commerce.loadCheckout(theirs.id, auth), savedCard, auth);
    expect(codeOf(() => commerce.claimWebPayment(web.id, session.id))).toBe("payment_in_progress");
    expect(commerce.accountPaying(customer.id, web.id)).toBe(true);
    expect(commerce.accountPaying(customer.id, web.id, Date.now() + commerce.PAYING_MS + 1)).toBe(
      false,
    );
  });

  // The hand-off the owner hit in ChatGPT's webview (2026-12-03): the account's agent made the
  // checkout, the browser at its link has no session. ADR-031, decision 6.
  test("the agent's checkout at its link, signed out: sign in to change it, pay it as it is", async () => {
    agent.ip = randomIp();
    await agent.signIn();
    const auth = authenticate(`Bearer ${agent.accessToken}`, "/mcp") as Auth;
    const theirs = commerce.createCheckout({ line_items: items(SOCKS) }, auth);
    const at = (path: string, body?: unknown) =>
      handle(
        new Request(`${ORIGIN}/api/checkouts/${theirs.id}${path}`, {
          method: path ? "POST" : "GET",
          headers: { "content-type": "application/json", "x-forwarded-for": randomIp() },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }),
      );
    const view = (await (await at("")).json()) as Record<string, unknown>;
    expect(view).toMatchObject({ id: theirs.id, needsSignIn: true });
    expect(view.buyer).toBeUndefined();
    const change = await at("/delivery", { method: "express", placeId: "home" });
    expect(change.status).toBe(401);
    expect(await change.json()).toMatchObject({ code: "sign_in_required" });
    expect(reload(theirs.id).delivery).toEqual(theirs.delivery);
    expect((await at("/session")).status).toBe(200);
  });
});

describe("POST /api/checkouts/:id/lines", () => {
  const post = async (id: string, body: unknown, cookie?: string) => {
    const response = await handle(
      new Request(`${ORIGIN}/api/checkouts/${id}/lines`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": randomIp(),
          ...(cookie ? { cookie } : {}),
        },
        body: JSON.stringify(body),
      }),
    );
    return { status: response.status, body: (await response.json()) as Record<string, unknown> };
  };
  const bag = [
    { variantId: SOCKS, quantity: 1 },
    { variantId: OXFORD, quantity: 1 },
  ];

  test("a site checkout takes the bag's lines until a payment holds it", async () => {
    const web = commerce.createCheckout({ line_items: items(SOCKS), buyer: GUEST }, undefined, {});
    const taken = await post(web.id, { lines: bag });
    expect(taken.status).toBe(200);
    expect((taken.body.lines as unknown[]).length).toBe(2);
    const session = await commerce.startShopperSession(reload(web.id));
    commerce.claimWebPayment(web.id, session.id);
    const held = await post(web.id, { lines: [{ variantId: SOCKS, quantity: 2 }] });
    expect(held.status).toBe(409);
    expect(held.body.code).toBe("payment_in_progress");
  });

  test("an agent's checkout, another account's or a bad bag changes nothing", async () => {
    const { checkout } = await openedOnTheWeb();
    expect((await post(checkout.id, { lines: bag })).status).toBe(404);
    const owner = await signUpCustomer();
    const someone = await signUpCustomer();
    const created = await handle(
      new Request(`${ORIGIN}/api/checkouts`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": randomIp(),
          cookie: owner.cookie,
        },
        body: JSON.stringify({ lines: [{ variantId: SOCKS, quantity: 1 }], email: owner.email }),
      }),
    );
    const id = ((await created.json()) as { id: string }).id;
    expect((await post(id, { lines: bag }, someone.cookie)).status).toBe(404);
    expect((await post(id, { lines: [] }, owner.cookie)).status).toBe(400);
    expect(
      (await post(id, { lines: [{ variantId: "nope", quantity: 1 }] }, owner.cookie)).status,
    ).toBe(400);
    expect((await post(id, { lines: bag }, owner.cookie)).status).toBe(200);
  });
});
