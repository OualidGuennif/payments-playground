// Spec: knowledge/components/account-bag.md
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import {
  addToCart,
  bagNote,
  bagPaid,
  CART_EVENT,
  clearCart,
  followBag,
  readCart,
  replaceCart,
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

  // The checkout page empties a paid bag as it mounts, before the layout's sync listens.
  test("a paid bag emptied while nothing listens is still noted", () => {
    setBagNote("owner", "tag");
    replaceCart([{ variantId: "v-a", quantity: 1 }]);
    storage.set("velune-bag-checkout", "chk_paid");
    bagPaid("chk_paid");
    let heard = 0;
    window.addEventListener(CART_EVENT, () => {
      heard += 1;
    });
    expect(heard).toBe(0);
    expect(readCart()).toEqual([]);
    expect(unsaved()).toBe(true);
  });

  test("another checkout's order leaves the bag and its note alone", () => {
    setBagNote("owner", "tag");
    replaceCart([{ variantId: "v-a", quantity: 1 }]);
    storage.set("velune-bag-checkout", "chk_mine");
    bagPaid("chk_other");
    expect(readCart()).toEqual([{ variantId: "v-a", quantity: 1 }]);
    expect(unsaved()).toBe(false);
  });
});
