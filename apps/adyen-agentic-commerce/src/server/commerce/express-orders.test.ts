// Every order in which an express payment's steps can happen, on the store's real functions and a
// fake Adyen that behaves as TEST does: who gets the data that pays, and when a hold ends.
// Spec: knowledge/components/adyen-agentic-commerce.md
import { expect, test } from "bun:test";
import * as commerce from "./commerce";
import { payingNow } from "./model";
import { applyNotification } from "./webhooks";
import { database, list, put } from "../core/db";
import { freshStore, GUEST } from "../testing/agent";
import { fake } from "../testing/fake-adyen";

const SOCKS = "velune-rib-socks-oat-one-size";
// An answer lost before the update took effect leaves what a refusal leaves (express-payable.test.ts).
const OUTCOMES = ["accepts", "refuses", "is lost"] as const;
type Wallet = "sheet" | "paypal";
type Outcome = (typeof OUTCOMES)[number];
type Started = { name: string; id: string; claimKey?: string; reference: string };
type Flight = { of: string; wallet: Wallet; outcome: Outcome; answer: () => Promise<void> };
type Run = {
  checkoutId: string;
  sessions: Started[];
  flights: Flight[];
  // The wallet each session's payable data was given for, and the sessions whose update failed.
  given: Map<string, Wallet>;
  failed: Set<string>;
  ended: number;
  over: boolean;
};
type Step = { name: string; run: (r: Run) => unknown };

/** An invariant that does not hold: the steps that led to it are added as it is thrown on. */
class Broken extends Error {}

const reached = new Set<string>();
const checkoutOf = (r: Run) => commerce.loadCheckout(r.checkoutId, "browser");
const holderOf = (r: Run) => {
  const reference = payingNow(checkoutOf(r))?.reference;
  return r.sessions.find((s) => s.reference === reference)?.name;
};
// The store may refuse any step; anything it throws that is not a refusal fails the test.
const refusal = (error: unknown) => {
  if (!(error instanceof commerce.CommerceError)) throw error;
};

function begin(): Run {
  // Emptied, not opened again: a run is started for every order of the steps.
  database().run("delete from docs");
  database().run("delete from trace");
  fake.reset();
  // A pickup point: no delivery to add, so no amount check hides what the other rules miss.
  const checkout = commerce.setDelivery(
    commerce.createCheckout({ line_items: [{ item: { id: SOCKS }, quantity: 1 }], buyer: GUEST }),
    { method: "pickup", placeId: "relay-roquette" },
  );
  return {
    checkoutId: checkout.id,
    sessions: [],
    flights: [],
    given: new Map(),
    failed: new Set(),
    ended: 0,
    over: false,
  };
}

async function start(r: Run, express: boolean) {
  const session = await commerce
    .startShopperSession(checkoutOf(r), undefined, { express })
    .catch(refusal);
  if (!session) return;
  r.sessions.push({
    name: `${express ? "S" : "F"}${r.sessions.length + 1}`,
    id: session.id,
    claimKey: session.claimKey,
    reference: `${r.checkoutId}-s${checkoutOf(r).attempts}`,
  });
}

function claim(r: Run, s: Started, how: Wallet | "form") {
  try {
    if (how === "form") commerce.claimWebPayment(r.checkoutId, s.id);
    else commerce.claimExpressPayment(r.checkoutId, s.id, { claimKey: s.claimKey, wallet: how });
  } catch (error) {
    return refusal(error);
  }
  if (r.failed.has(s.name)) throw new Broken(`I4 ${s.name} can never pay and takes the checkout`);
}

function ask(r: Run, s: Started, wallet: Wallet, outcome: Outcome) {
  const asked = fake.payable.length;
  const held = holderOf(r);
  const { promise: answered, resolve: release } = Promise.withResolvers<void>();
  fake.settle = () => answered;
  fake.payableFails = outcome === "refuses";
  fake.lost = outcome === "is lost" ? "after" : undefined;
  const call = commerce.makeExpressPayable(r.checkoutId, {
    sessionId: s.id,
    claimKey: s.claimKey,
    sessionData: r.given.has(s.name) ? "fake-payable" : "fake",
    wallet,
  });
  // The fake took these for this call, or the store refused before it asked.
  fake.settle = undefined;
  fake.payableFails = false;
  fake.lost = undefined;
  const adyenAsked = fake.payable.length > asked;
  const settled = call.then(
    ({ sessionData }) => {
      if (fake.pays(s.id, sessionData)) gets(r, s, wallet);
    },
    (error) => {
      if (!adyenAsked) return refusal(error);
      r.failed.add(s.name);
      reached.add(outcome === "accepts" ? "kept back" : "failed");
      if (holderOf(r) === s.name)
        throw new Broken(`I4 ${s.name} can never pay and keeps the checkout`);
    },
  );
  if (!adyenAsked) return settled;
  settled.catch(() => {});
  if (wallet === "sheet" && held !== s.name)
    throw new Broken(`I5 Adyen is asked for ${s.name} (Apple Pay, Google Pay) without its hold`);
  const answer = () => {
    release();
    return settled;
  };
  r.flights.push({ of: s.name, wallet, outcome, answer });
}

function gets(r: Run, s: Started, wallet: Wallet) {
  const holder = holderOf(r);
  if (holder !== undefined && holder !== s.name)
    throw new Broken(`I1 a browser gets ${s.name}'s payable data while ${holder} holds`);
  if (s.reference !== `${r.checkoutId}-s${checkoutOf(r).attempts}`)
    throw new Broken(`I1 a browser gets ${s.name}'s payable data after a newer attempt`);
  if (wallet === "sheet" && holder !== s.name)
    throw new Broken(`I2 a browser gets ${s.name}'s payable data (Apple Pay, Google Pay) unheld`);
  if (!r.given.has(s.name)) r.given.set(s.name, wallet);
  reached.add(`given as ${wallet}`);
}

function pay(r: Run, s: Started, method: string) {
  applyNotification({
    eventCode: "AUTHORISATION",
    success: "true",
    merchantReference: s.reference,
    pspReference: "PSP",
    paymentMethod: method,
  });
  r.over = true;
  const ordered = checkoutOf(r).orderId !== undefined;
  const wallet = r.given.get(s.name);
  reached.add(`${ordered ? "order" : "no order"} by ${method}, given as ${wallet}`);
  if (ordered && wallet === "paypal" && method !== "paypal")
    throw new Broken(`I6 ${s.name} is bound to PayPal and ${method} places its order`);
}

function endHold(r: Run) {
  const checkout = checkoutOf(r);
  const until = new Date(Date.now() - 1).toISOString();
  put("checkouts", checkout.id, { ...checkout, paying: { ...checkout.paying!, until } });
  r.ended += 1;
}

// What may be tried next: bounded, never filtered by what the store should refuse.
function steps(r: Run): Step[] {
  if (r.over) return [];
  const next: Step[] = [];
  if (r.sessions.length < 2)
    next.push(
      { name: "start express", run: (x) => start(x, true) },
      { name: "start the form", run: (x) => start(x, false) },
    );
  r.sessions.forEach(({ name }, i) => {
    const express = name.startsWith("S");
    for (const how of express ? (["sheet", "paypal", "form"] as const) : (["form"] as const))
      next.push({ name: `${name} claims as ${how}`, run: (x) => claim(x, x.sessions[i]!, how) });
    if (express && r.flights.length < 2)
      for (const wallet of ["sheet", "paypal"] as const)
        for (const outcome of OUTCOMES)
          next.push({
            name: `${name} asks as ${wallet} (Adyen ${outcome})`,
            run: (x) => ask(x, x.sessions[i]!, wallet, outcome),
          });
    if (r.given.has(name))
      for (const method of ["paypal", "visa"])
        next.push({
          name: `${name} is paid by ${method}`,
          run: (x) => pay(x, x.sessions[i]!, method),
        });
  });
  r.flights.forEach(({ of }, i) => {
    next.push({ name: `answer ${i} for ${of}`, run: (x) => x.flights.splice(i, 1)[0]!.answer() });
  });
  if (holderOf(r) && r.ended < 2) next.push({ name: "the hold ends", run: endHold });
  return next;
}

/** All that decides what may still happen, so orders that end alike are followed once. */
function stateOf(r: Run): string {
  const checkout = checkoutOf(r);
  return JSON.stringify([
    [checkout.phase, checkout.attempts, holderOf(r), checkout.orderId !== undefined],
    list<commerce.PaymentRecord>("payments")
      .map((p) => [p.reference.split("-s").at(-1), p.payable, p.finalAmount, p.resultCode])
      .sort(),
    r.sessions.map((s) => [s.name, fake.open.get(s.id)?.payableAs]),
    r.flights.map((f) => [f.of, f.wallet, f.outcome]),
    [...r.given].sort(),
    [...r.failed].sort(),
    [r.ended, r.over],
  ]);
}

/** One step, then I3 over whatever it did. */
async function take(r: Run, name: string, path: string[]) {
  const held = holderOf(r);
  try {
    await steps(r)
      .find((s) => s.name === name)!
      .run(r);
    const mayPay = (of: string) =>
      r.given.has(of) || r.flights.some((f) => f.of === of && f.outcome === "accepts");
    if (held && holderOf(r) !== held && name !== "the hold ends" && !r.over && mayPay(held))
      throw new Broken(`I3 the hold of ${held} ends while a browser has its payable data, or may`);
  } catch (error) {
    if (!(error instanceof Broken)) throw error;
    throw new Error(`${error.message}: ${[...path, name].join(" > ")}`);
  }
}

async function replay(path: string[]): Promise<Run> {
  const r = begin();
  for (const [i, name] of path.entries()) await take(r, name, path.slice(0, i));
  return r;
}

test("in every order of the steps, only the payment that may go on gets the data that pays", async () => {
  freshStore();
  const queue: string[][] = [[]];
  const seen = new Set<string>();
  for (let path = queue.shift(); path; path = queue.shift()) {
    let r = await replay(path);
    const before = stateOf(r);
    for (const { name } of steps(r)) {
      await take(r, name, path);
      const after = stateOf(r);
      // A refused step changed nothing: the same run tries the next one.
      if (after === before) continue;
      if (!seen.has(after)) {
        seen.add(after);
        queue.push([...path, name]);
      }
      r = await replay(path);
    }
  }
  // The walk went everywhere the rules matter, so a green run is not an empty one.
  expect([...reached].sort()).toEqual([
    "failed",
    "given as paypal",
    "given as sheet",
    "kept back",
    "no order by visa, given as paypal",
    "order by paypal, given as paypal",
    "order by paypal, given as sheet",
    "order by visa, given as sheet",
  ]);
  expect(seen.size).toBeGreaterThan(1000);
});
