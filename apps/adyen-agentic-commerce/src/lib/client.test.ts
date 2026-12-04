// Spec: knowledge/components/account-bag.md
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import {
  addToCart,
  bagCheckoutMemory,
  bagNote,
  bagPaid,
  clearCart,
  followBag,
  heldCheckouts,
  holdBag,
  readCart,
  replaceCart,
  SETTLE_EVENT,
  setBagNote,
  setCartQuantity,
} from "./client";

// The browser globals the bag writes to, restored afterwards for the other test files.
const saved = { window: globalThis.window, localStorage: globalThis.localStorage };
const storage = new Map<string, string>();
beforeAll(() => {
  Object.assign(globalThis, {
    window: new EventTarget(),
    localStorage: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => void storage.set(k, v),
      removeItem: (k: string) => void storage.delete(k),
    },
  });
});
afterAll(() => Object.assign(globalThis, saved));
beforeEach(() => storage.clear());

const unsaved = () => bagNote("unsaved") === "1";

describe("a change to an account's bag is noted where it is written", () => {
  test("a guest's bag notes nothing: there is no account to save it to", () => {
    addToCart("v-a");
    setCartQuantity("v-a", 3);
    clearCart();
    expect(unsaved()).toBe(false);
  });

  test("every change the shopper makes to an account's bag is noted", () => {
    setBagNote("owner", "tag");
    for (const change of [
      () => addToCart("v-a"),
      () => setCartQuantity("v-a", 2),
      () => clearCart(),
      () => followBag({ lines: [{ variantId: "v-b", quantity: 1 }], paid: false }),
    ]) {
      setBagNote("unsaved", undefined);
      change();
      expect(unsaved()).toBe(true);
    }
  });

  test("the account's copy taking the browser's place is not a change to save", () => {
    setBagNote("owner", "tag");
    replaceCart([{ variantId: "v-a", quantity: 2 }]);
    expect(readCart()).toEqual([{ variantId: "v-a", quantity: 2 }]);
    expect(unsaved()).toBe(false);
  });
});

// ADR-033: learning of an order empties nothing here. The bag is settled against the order's own
// lines by whoever keeps it (lib/bagSync.ts `settleUp`), from the ledger written here.
describe("an order heard of by a page", () => {
  const settles = () => {
    let told = 0;
    window.addEventListener(SETTLE_EVENT, () => {
      told += 1;
    });
    return () => told;
  };

  test("the bag's own checkout is held for the bag as it is, and the bag's keeper is told", () => {
    setBagNote("owner", "tag");
    replaceCart([{ variantId: "v-a", quantity: 1 }]);
    storage.set("velune-bag-checkout", "chk_paid");
    const told = settles();
    bagPaid("chk_paid");
    expect(readCart()).toEqual([{ variantId: "v-a", quantity: 1 }]);
    expect(heldCheckouts()).toEqual([
      { id: "chk_paid", units: [{ variantId: "v-a", quantity: 1 }] },
    ]);
    expect(bagCheckoutMemory.remembered()).toBeUndefined();
    expect(told()).toBe(1);
    expect(unsaved()).toBe(false);
  });

  test("a ledger written when the checkout began is kept, not taken again from the bag", () => {
    replaceCart([{ variantId: "v-a", quantity: 1 }]);
    holdBag("chk_paid", readCart());
    storage.set("velune-bag-checkout", "chk_paid");
    addToCart("v-b");
    bagPaid("chk_paid");
    expect(heldCheckouts()).toEqual([
      { id: "chk_paid", units: [{ variantId: "v-a", quantity: 1 }] },
    ]);
  });

  test("another checkout's order leaves the bag, its note and its ledgers alone", () => {
    setBagNote("owner", "tag");
    replaceCart([{ variantId: "v-a", quantity: 1 }]);
    storage.set("velune-bag-checkout", "chk_mine");
    const told = settles();
    bagPaid("chk_other");
    expect(readCart()).toEqual([{ variantId: "v-a", quantity: 1 }]);
    expect(unsaved()).toBe(false);
    expect(heldCheckouts()).toEqual([]);
    expect(bagCheckoutMemory.remembered()).toBe("chk_mine");
    expect(told()).toBe(0);
  });
});

describe("a checkout's ledger follows the bag down, never up", () => {
  test("a piece removed and added again is a new piece: the ledger no longer counts it", () => {
    replaceCart([
      { variantId: "v-a", quantity: 2 },
      { variantId: "v-b", quantity: 1 },
    ]);
    holdBag("chk_1", readCart());
    setCartQuantity("v-a", 1);
    setCartQuantity("v-b", 0);
    addToCart("v-b");
    setCartQuantity("v-a", 5);
    expect(heldCheckouts()).toEqual([{ id: "chk_1", units: [{ variantId: "v-a", quantity: 1 }] }]);
    expect(readCart()).toEqual([
      { variantId: "v-a", quantity: 5 },
      { variantId: "v-b", quantity: 1 },
    ]);
  });
});
