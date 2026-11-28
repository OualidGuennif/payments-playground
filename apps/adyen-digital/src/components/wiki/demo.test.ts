// Spec: knowledge/components/adyen-digital.md
import { expect, test } from "bun:test";
import type { TimelineEntry } from "../inspector/Timeline.tsx";
import { DEMO, DEMO_BRAND_NAMES, DEMO_STEPS, demoProgress, webhookUnreachable } from "./demo.ts";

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
const webhook = entry("webhook", "AUTHORISATION", { hmacValid: true });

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
  expect(DEMO_BRAND_NAMES).toHaveLength(DEMO.allowedPaymentMethods.length);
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
  const refused = entry("frontend_callback", "onPaymentFailed", {
    payload: { resultCode: "Refused" },
  });
  const progress = demoProgress([session, valid, submit, refused], true);
  expect(progress.current).toBe(4);
  expect(progress.failed).toBe(true);
  expect(progress.resultCode).toBe("Refused");
});

test("after Try again the earlier attempt no longer ticks the steps, nor does its late webhook", () => {
  const refused = entry("frontend_callback", "onPaymentFailed", {
    payload: { resultCode: "Refused" },
  });
  const retryAt = entry("state", "retry").occurredAt;
  const lateWebhook = entry("webhook", "AUTHORISATION", { hmacValid: true });
  const events = [session, valid, submit, refused, lateWebhook];
  expect(demoProgress(events, true, retryAt).done).toEqual([true, false, false, false, false]);
  const again = entry("frontend_callback", "onChange", { payload: { isValid: true } });
  expect(demoProgress([...events, again], true, retryAt).current).toBe(2);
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
