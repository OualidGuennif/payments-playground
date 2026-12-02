// The bag's one open checkout: opening it keeps the bag, a second Checkout reuses it, and only
// its own paid order empties the bag (owner, 2026-12-02: a guest lost the bag on Back).
import { describe, expect, test } from "bun:test";
import { type BagCheckoutDeps, bagCheckout, bagSummary, paidBag } from "./bagCheckout";

const LINES = [{ variantId: "velune-rib-socks-oat-one-size", quantity: 2 }];

function deps(over: Partial<BagCheckoutDeps> = {}) {
  const calls: string[] = [];
  let remembered: string | undefined;
  const made: BagCheckoutDeps = {
    remembered: () => remembered,
    remember: (id) => {
      remembered = id;
    },
    update: async (id) => {
      calls.push(`update ${id}`);
      return true;
    },
    create: async (_lines, email) => {
      calls.push(`create ${email ?? "no email"}`);
      return "chk_new";
    },
    ...over,
  };
  return { made, calls, remembered: () => remembered };
}

describe("the bag's checkout", () => {
  test("a first Checkout makes one and remembers it", async () => {
    const { made, calls, remembered } = deps();
    expect(await bagCheckout(made, LINES)).toBe("chk_new");
    expect(calls).toEqual(["create no email"]);
    expect(remembered()).toBe("chk_new");
  });

  test("a second Checkout sends the lines to the remembered one and makes no other", async () => {
    const { made, calls, remembered } = deps();
    made.remember("chk_open");
    expect(await bagCheckout(made, LINES)).toBe("chk_open");
    expect(calls).toEqual(["update chk_open"]);
    expect(remembered()).toBe("chk_open");
  });

  test("a remembered checkout that no longer takes the lines gets a new one", async () => {
    const { made, calls, remembered } = deps({ update: async () => false });
    made.remember("chk_paid");
    expect(await bagCheckout(made, LINES)).toBe("chk_new");
    expect(calls).toEqual(["create no email"]);
    expect(remembered()).toBe("chk_new");
  });

  test("an email names a buyer, so it always makes a new checkout", async () => {
    const { made, calls } = deps();
    made.remember("chk_open");
    expect(await bagCheckout(made, LINES, "ada@example.com")).toBe("chk_new");
    expect(calls).toEqual(["create ada@example.com"]);
  });

  test("a refused checkout remembers nothing", async () => {
    const { made, remembered } = deps({ create: async () => undefined });
    expect(await bagCheckout(made, LINES)).toBeUndefined();
    expect(remembered()).toBeUndefined();
  });
});

describe("a paid order", () => {
  test("empties the bag only for the bag's own checkout", () => {
    expect(paidBag("chk_open", "chk_open")).toBe(true);
    expect(paidBag("chk_open", "chk_other")).toBe(false);
    expect(paidBag(undefined, "chk_open")).toBe(false);
  });
});

describe("the bag's summary", () => {
  test("a first bag is estimated with standard delivery", () => {
    expect(bagSummary(1200, undefined)).toEqual({
      method: "standard",
      fee: 495,
      discount: 0,
      total: 1695,
      estimated: true,
    });
  });

  test("the store's price of the bag's checkout replaces the estimate", () => {
    // Express delivery chosen on the checkout page, then Back: the wallets charge 21.95.
    const priced = { method: "express" as const, fee: 995, discount: 0, total: 2195 };
    expect(bagSummary(1200, priced)).toEqual({ ...priced, estimated: false });
  });

  test("while a changed bag is priced again, the estimate keeps the delivery last read", () => {
    expect(bagSummary(2400, undefined, "express")).toMatchObject({ fee: 995, total: 3395 });
    expect(bagSummary(2400, undefined, "pickup")).toMatchObject({ fee: 0, total: 2400 });
  });
});
