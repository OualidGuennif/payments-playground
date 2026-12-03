// The rules a sign-in follows when the account kept a bag and the browser holds one too: no piece
// is dropped without the shopper's word, and the question comes only when both differ.
// Spec: knowledge/components/account-bag.md
import { describe, expect, test } from "bun:test";
import { count, joining, MAX_LINES, mergeBags, sameBag } from "./bagMerge";

const line = (variantId: string, quantity = 1) => ({ variantId, quantity });

describe("two bags at sign-in", () => {
  test("an account with no bag takes the browser's, asked nothing", () => {
    expect(joining([], [line("a")])).toBe("save");
    expect(joining([], [])).toBe("save");
  });

  test("an empty browser takes the account's bag, asked nothing", () => {
    expect(joining([line("a", 2)], [])).toBe("take");
  });

  test("the same pieces in any order need no question", () => {
    const account = [line("a", 2), line("b")];
    expect(joining(account, [line("b"), line("a", 2)])).toBe("none");
    expect(sameBag(account, [line("a", 2)])).toBe(false);
    expect(sameBag(account, [line("a", 2), line("b", 3)])).toBe(false);
  });

  test("both hold pieces and differ: the shopper decides", () => {
    expect(joining([line("a")], [line("b")])).toBe("ask");
    expect(joining([line("a")], [line("a", 2)])).toBe("ask");
  });
});

describe("keep both", () => {
  test("the new bag's lines come first and a same piece adds up", () => {
    expect(mergeBags([line("b"), line("a", 2)], [line("a", 3), line("c")])).toEqual([
      line("b"),
      line("a", 5),
      line("c"),
    ]);
  });

  test("never more than ten of a piece or twenty lines; the new bag is kept whole", () => {
    expect(mergeBags([line("a", 7)], [line("a", 9)])).toEqual([line("a", 10)]);
    const fresh = Array.from({ length: 15 }, (_, i) => line(`new-${i}`));
    const kept = Array.from({ length: 15 }, (_, i) => line(`old-${i}`));
    const merged = mergeBags(fresh, kept);
    expect(merged).toHaveLength(MAX_LINES);
    expect(merged.slice(0, 15)).toEqual(fresh);
    expect(count(merged)).toBe(MAX_LINES);
  });

  test("nothing in either bag is changed in place", () => {
    const fresh = [line("a")];
    const kept = [line("a", 2)];
    mergeBags(fresh, kept);
    expect([fresh, kept]).toEqual([[line("a")], [line("a", 2)]]);
  });
});
