// What a confirmed order takes out of a bag: its own units, once, and never a later intention.
// Spec: knowledge/components/account-bag.md
import { describe, expect, test } from "bun:test";
import { holding, lower, MAX_HELD, settle, settledWith, taken, without } from "./bagSettle";

const line = (variantId: string, quantity = 1) => ({ variantId, quantity });

describe("a confirmed order takes its own units out of the bag", () => {
  test("the bag as it was bought empties", () => {
    const bag = [line("shirt"), line("socks", 2)];
    expect(settle(bag, bag, bag)).toEqual([]);
  });

  test("a piece added after the checkout stays", () => {
    const bought = [line("shirt")];
    expect(settle([line("shirt"), line("beanie")], bought, bought)).toEqual([line("beanie")]);
  });

  test("units added to a bought piece stay", () => {
    const bought = [line("socks")];
    expect(settle([line("socks", 3)], lower(bought, [line("socks", 3)]), bought)).toEqual([
      line("socks", 2),
    ]);
  });

  test("a piece removed then added again is a new intention and stays", () => {
    const bought = [line("shirt")];
    const afterRemoval = lower(bought, []);
    const afterAddingAgain = lower(afterRemoval, [line("shirt")]);
    expect(afterAddingAgain).toEqual([]);
    expect(settle([line("shirt")], afterAddingAgain, bought)).toEqual([line("shirt")]);
  });

  test("a quantity lowered then raised keeps only the units added back", () => {
    const bought = [line("socks", 3)];
    const lowered = lower(bought, [line("socks")]);
    expect(lowered).toEqual([line("socks")]);
    // Three were paid, one of them is still the bag's: the two added back are new.
    expect(settle([line("socks", 3)], lower(lowered, [line("socks", 3)]), bought)).toEqual([
      line("socks", 2),
    ]);
  });

  test("an order never takes more than it holds, than the ledger holds, or than the bag holds", () => {
    expect(taken([line("a", 5)], [line("a", 4)], [line("a", 2)])).toEqual([line("a", 2)]);
    expect(taken([line("a", 5)], [line("a")], [line("a", 2)])).toEqual([line("a")]);
    expect(taken([line("a")], [line("a", 4)], [line("a", 2)])).toEqual([line("a")]);
    expect(taken([line("a")], [line("a")], [line("b")])).toEqual([]);
  });

  test("settling twice takes nothing more once the ledger is spent", () => {
    const bought = [line("shirt")];
    const once = settle([line("shirt"), line("beanie")], bought, bought);
    expect(settle(once, lower(bought, once), bought)).toEqual(once);
  });

  test("two checkouts of the same bag take the piece once", () => {
    const bag = [line("shirt")];
    const afterFirst = settle(bag, bag, bag);
    expect(settle(afterFirst, lower(bag, afterFirst), bag)).toEqual([]);
    expect(without([line("shirt", 2)], [line("shirt")])).toEqual([line("shirt")]);
  });
});

describe("the ledgers a browser keeps", () => {
  test("a checkout's count is replaced, and the oldest ledger goes past the cap", () => {
    let held = holding([], "chk_1", [line("a")]);
    held = holding(held, "chk_1", [line("a", 2)]);
    expect(held).toEqual([{ id: "chk_1", units: [line("a", 2)] }]);
    for (let n = 2; n <= MAX_HELD + 1; n++) held = holding(held, `chk_${n}`, [line("a")]);
    expect(held.map((h) => h.id)).toEqual(["chk_2", "chk_3", "chk_4", "chk_5", "chk_6"]);
  });

  test("a settled checkout is named once", () => {
    expect(settledWith(["chk_1", "chk_2"], "chk_1")).toEqual(["chk_2", "chk_1"]);
  });
});
