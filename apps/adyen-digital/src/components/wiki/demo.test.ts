// Spec: knowledge/components/adyen-digital.md
import { expect, test } from "bun:test";
import { Repository } from "@suite/platform/storage.ts";
import { buildSessionRequest } from "../../server/requests.ts";
import type { TimelineEntry } from "../inspector/Timeline.tsx";
import {
  ADYEN_FACTS,
  ADYEN_FACTS_LINES,
  ADYEN_FACTS_SOURCE,
  DEMO,
  DEMO_STEPS,
  demoProgress,
  demoRequest,
  GUIDE_NEXT,
  NOT_YET,
  webhookUnreachable,
} from "./demo.ts";

let clock = 0;
function entry(kind: TimelineEntry["kind"], name: string, extra: Partial<TimelineEntry> = {}) {
  clock += 1;
  return {
    id: `e${clock}`,
    kind,
    name,
    status: "received",
    occurredAt: new Date(Date.UTC(2026, 10, 28, 12, 0, clock)).toISOString(),
    payload: {},
    ...extra,
  } satisfies TimelineEntry;
}

const session = entry("api_call", "Checkout API /sessions", { durationMs: 242 });
const typing = entry("frontend_callback", "onChange", { payload: { isValid: false } });
const valid = entry("frontend_callback", "onChange", { payload: { isValid: true } });
const submit = entry("frontend_callback", "beforeSubmit");
const completed = entry("frontend_callback", "onPaymentCompleted", {
  payload: { resultCode: "Authorised" },
});
/** An AUTHORISATION webhook as the server stores it: Adyen sends `success` as text. */
function authorisation(success: "true" | "false", extra: Partial<TimelineEntry> = {}) {
  return entry("webhook", "AUTHORISATION", { hmacValid: true, payload: { success }, ...extra });
}

const webhook = authorisation("true");

test("the demo session offers exactly the owner's seven card brands", () => {
  expect([...DEMO.allowedPaymentMethods]).toEqual([
    "cartebancaire",
    "visa",
    "mc",
    "amex",
    "discover",
    "diners",
    "cup",
  ]);
});

test("the request preview shows what the server sends for this account and host", () => {
  const shopper = "shopper-0123456789abcdef0123456789abcdef";
  const preview = demoRequest("TestMerchant", "http://localhost:8001/webhook", null, shopper);
  // A real order row, so the reference and the return URL are the server's own, not a fixture's.
  const repository = new Repository(":memory:");
  const order = repository.createOrder({
    appId: "digital",
    flow: "sessions-dropin",
    amount: { ...DEMO.amount },
  });
  repository.close();
  const sent = buildSessionRequest({
    body: { countryCode: DEMO.country, allowedPaymentMethods: [...DEMO.allowedPaymentMethods] },
    secrets: { merchantAccount: "TestMerchant", apiKey: "test-api-key", clientKey: "test_key" },
    order,
    origin: "http://localhost:8001",
    shopperReference: shopper,
    expiresAt: "2026-11-28T13:00:00.000Z",
  });
  expect(sent.merchantAccount).toBe(preview.merchantAccount);
  expect(sent.shopperReference).toBe(preview.shopperReference);
  expect(sent.returnUrl).toBe(preview.returnUrl.replace(NOT_YET, order.id));
  expect(String(sent.reference).startsWith(preview.reference.replace(NOT_YET, ""))).toBe(true);
  expect(sent.amount).toEqual(DEMO.amount);
  expect(sent.countryCode).toBe(DEMO.country);
  expect(sent.allowedPaymentMethods).toEqual([...DEMO.allowedPaymentMethods]);
});

test("the return URL follows the origin the browser is on, as the server's does", () => {
  const preview = demoRequest(
    "TestMerchant",
    "http://127.0.0.1:8001/webhook",
    "http://localhost:8001",
  );
  expect(preview.returnUrl).toBe(`http://localhost:8001/result?orderId=${NOT_YET}`);
});

test("the preview leaves a gap for a missing merchant account and for a webhook URL it cannot read", () => {
  expect(demoRequest(undefined, "not a url")).toEqual({
    merchantAccount: NOT_YET,
    reference: `digital-${NOT_YET}`,
    returnUrl: `/result?orderId=${NOT_YET}`,
    // Until the server has said whose shopper this visitor is.
    shopperReference: `shopper-${NOT_YET}`,
  });
});

test("nothing is ticked before the session, and the session counts before its API row is polled", () => {
  expect(demoProgress([], false).current).toBe(0);
  expect(demoProgress([], true).done).toEqual([true, false, false, false, false]);
});

test("each real event ticks its step, in order", () => {
  expect(demoProgress([session, typing], true).current).toBe(1);
  expect(demoProgress([session, typing, valid], true).current).toBe(2);
  expect(demoProgress([session, typing, valid, submit], true).current).toBe(3);
  const paid = demoProgress([session, typing, valid, submit, completed], true);
  expect(paid.current).toBe(4);
  expect(paid.resultCode).toBe("Authorised");
  expect(paid.failed).toBe(false);
  expect(paid.sessionMs).toBe(242);
  const settled = demoProgress([session, typing, valid, submit, completed, webhook], true);
  expect(settled.current).toBe(DEMO_STEPS.length);
  expect(settled.webhook).toEqual({ name: "AUTHORISATION", hmacValid: true });
});

test("a later event implies the steps before it", () => {
  // A wallet or a pasted card can submit without a valid onChange being seen first.
  expect(demoProgress([session, submit], true).done).toEqual([true, true, true, false, false]);
});

test("a refusal is a result, reported as failed", () => {
  const declined = entry("frontend_callback", "onPaymentFailed", {
    payload: { resultCode: "Refused" },
  });
  const progress = demoProgress([session, valid, submit, declined], true);
  expect(progress.current).toBe(4);
  expect(progress.failed).toBe(true);
  expect(progress.resultCode).toBe("Refused");
});

const refused = entry("frontend_callback", "onPaymentFailed", {
  payload: { resultCode: "Refused" },
});

test("after Try again the earlier attempt no longer ticks the steps, nor does its late webhook", () => {
  const before = [session, valid, submit, refused];
  const attempt = { earlier: new Set(before.map((event) => event.id)), failedBefore: 1 };
  const lateWebhook = authorisation("false");
  const events = [...before, lateWebhook];
  expect(demoProgress(events, true, attempt).done).toEqual([true, false, false, false, false]);
  const again = entry("frontend_callback", "onChange", { payload: { isValid: true } });
  expect(demoProgress([...events, again], true, attempt).current).toBe(2);
});

test("the refusal's webhook, polled after Try again, does not answer the payment that follows", () => {
  const before = [session, valid, submit, refused];
  // The poll had not brought the refusal's webhook when the reader pressed Try again.
  const attempt = { earlier: new Set(before.map((event) => event.id)), failedBefore: 1 };
  const lateRefusal = authorisation("false");
  const paidAgain = entry("frontend_callback", "onPaymentCompleted", {
    payload: { resultCode: "Authorised" },
  });
  const waiting = demoProgress([...before, lateRefusal, paidAgain], true, attempt);
  expect(waiting.current).toBe(4);
  expect(waiting.webhook).toBeUndefined();
  const settled = demoProgress(
    [...before, lateRefusal, paidAgain, authorisation("true")],
    true,
    attempt,
  );
  expect(settled.current).toBe(DEMO_STEPS.length);
});

test("a second refusal waits for its own webhook, after the first one's", () => {
  const before = [session, valid, submit, refused];
  const attempt = { earlier: new Set(before.map((event) => event.id)), failedBefore: 1 };
  const firstWebhook = authorisation("false");
  const refusedAgain = entry("frontend_callback", "onPaymentFailed", {
    payload: { resultCode: "Refused" },
  });
  const events = [...before, firstWebhook, refusedAgain];
  expect(demoProgress(events, true, attempt).current).toBe(4);
  expect(demoProgress([...events, authorisation("false")], true, attempt).current).toBe(
    DEMO_STEPS.length,
  );
});

test("two refusal webhooks delivered out of order still answer their own attempts", () => {
  const before = [session, valid, submit, refused];
  const attempt = { earlier: new Set(before.map((event) => event.id)), failedBefore: 1 };
  const refusedAgain = entry("frontend_callback", "onPaymentFailed", {
    payload: { resultCode: "Refused" },
  });
  // Adyen dates the second refusal after the first, yet delivers it first. The HMAC verdict
  // tells the two apart here.
  const second = authorisation("false", {
    payload: { success: "false", eventDate: "2026-11-28T13:00:20+01:00" },
  });
  const first = authorisation("false", {
    hmacValid: false,
    payload: { success: "false", eventDate: "2026-11-28T13:00:05+01:00" },
  });
  const events = [...before, refusedAgain, second];
  expect(demoProgress(events, true, attempt).current).toBe(4);
  const settled = demoProgress([...events, first], true, attempt);
  expect(settled.current).toBe(DEMO_STEPS.length);
  expect(settled.webhook).toEqual({ name: "AUTHORISATION", hmacValid: true });
});

test("a first refusal is answered by its refusal webhook, never by a success one", () => {
  const events = [session, valid, submit, refused];
  expect(demoProgress([...events, authorisation("true")], true).current).toBe(4);
  expect(demoProgress([...events, authorisation("false")], true).current).toBe(DEMO_STEPS.length);
});

test("a webhook that is not an AUTHORISATION, or does not say how it ended, ticks nothing", () => {
  const events = [session, valid, submit, completed];
  const capture = entry("webhook", "CAPTURE", { hmacValid: true, payload: { success: "true" } });
  const silent = entry("webhook", "AUTHORISATION", { hmacValid: true });
  expect(demoProgress([...events, capture, silent], true).current).toBe(4);
});

test("a webhook stamped by a server whose clock runs behind the browser's still ticks its step", () => {
  const before = [session, valid, submit, refused];
  const attempt = { earlier: new Set(before.map((event) => event.id)), failedBefore: 1 };
  const paidAgain = entry("frontend_callback", "onPaymentCompleted", {
    payload: { resultCode: "Authorised" },
  });
  // The server's clock is behind the browser's: its webhook reads older than the refusal and the
  // retry, which the browser stamped, yet later than the session call, which the server stamped.
  const behind = authorisation("true", {
    occurredAt: new Date(Date.parse(session.occurredAt) + 1).toISOString(),
  });
  expect(behind.occurredAt < refused.occurredAt).toBe(true);
  const progress = demoProgress([...before, paidAgain, behind], true, attempt);
  expect(progress.current).toBe(DEMO_STEPS.length);
  expect(progress.webhook).toEqual({ name: "AUTHORISATION", hmacValid: true });
});

test("a webhook from before the current session was created answers the session it replaced", () => {
  const oldRefusal = authorisation("false");
  const renewed = entry("api_call", "Checkout API /sessions", { durationMs: 180 });
  const refusedAgain = entry("frontend_callback", "onPaymentFailed", {
    payload: { resultCode: "Refused" },
  });
  // The page had not polled the old webhook yet when the new session opened: its id is not
  // known, and the new session has no failed payment before this one.
  const attempt = {
    earlier: new Set([session, valid, submit, refused].map((event) => event.id)),
    failedBefore: 0,
  };
  const events = [session, valid, submit, refused, oldRefusal, renewed, refusedAgain];
  const waiting = demoProgress(events, true, attempt);
  expect(waiting.current).toBe(4);
  expect(waiting.sessionMs).toBe(180);
  expect(demoProgress([...events, authorisation("false")], true, attempt).current).toBe(
    DEMO_STEPS.length,
  );
});

test("the guide sends the reader to four places, each one once", () => {
  expect(GUIDE_NEXT.map((item) => item.id)).toEqual([
    "build",
    "standard",
    "test-cards-extension",
    "tips",
  ]);
  expect(new Set(GUIDE_NEXT.map((item) => item.href)).size).toBe(GUIDE_NEXT.length);
});

test("each step and each next place is a plain name and a short text", () => {
  for (const item of [...DEMO_STEPS, ...GUIDE_NEXT]) {
    expect(item.title.split(" ").length).toBeLessThanOrEqual(4);
    expect(item.body.split(" ").length).toBeLessThanOrEqual(16);
    expect(item.body).not.toMatch(/[\u2013\u2014]/);
  }
});

test("the receipt's rows are short, its lines keep the copy rule and its source is adyen.com", () => {
  expect(new URL(ADYEN_FACTS_SOURCE).hostname).toBe("www.adyen.com");
  expect(new Set(ADYEN_FACTS.map((fact) => fact.id)).size).toBe(ADYEN_FACTS.length);
  for (const fact of ADYEN_FACTS) {
    // A row is one line of a 240 px column of mono type: longer and it would wrap or clip.
    expect(fact.label.length + fact.value.length).toBeLessThanOrEqual(32);
  }
  for (const line of ADYEN_FACTS_LINES) {
    expect(line.split(" ").length).toBeLessThanOrEqual(16);
    expect(line).not.toMatch(/[\u2013\u2014]/);
  }
});

test("a webhook URL on a local or private address is one Adyen cannot reach", () => {
  for (const url of [
    "http://localhost:8001/webhook",
    "http://127.0.0.1:8001/webhook",
    "http://192.168.1.20:8001/webhook",
    "http://app.localhost/webhook",
    "not a url",
  ]) {
    expect(webhookUnreachable(url)).toBe(true);
  }
  expect(webhookUnreachable("https://digital.example.com/webhook")).toBe(false);
});
