// Spec: knowledge/components/agentic-storefront.md
// The checkout page's answer to a fresh read: wait while the chat holds it, reload when an unpaid
// bag moved, otherwise show.
import { describe, expect, test } from "bun:test";
import { refreshOf } from "./checkoutRefresh";

const bag = { total: 8900, lines: [{ variantId: "coat-black-m", quantity: 1 }] };
const moreLines = { ...bag, lines: [...bag.lines, { variantId: "scarf-grey", quantity: 1 }] };

describe("checkout page refresh", () => {
  test("an unpaid bag whose total or lines moved reloads the page", () => {
    expect(refreshOf(bag, { ...bag, total: 9895 }, false)).toBe("reload");
    expect(refreshOf(bag, moreLines, false)).toBe("reload");
  });

  test("an unchanged bag, or a paid one, is shown without a reload", () => {
    expect(refreshOf(bag, { ...bag }, false)).toBe("show");
    expect(refreshOf(bag, { ...bag, total: 9895, order: { id: "ord_x" } }, false)).toBe("show");
  });

  test("while the chat's express wallets hold the checkout the page waits, then reloads once let go", () => {
    const moved = { ...bag, total: 9895 };
    expect(refreshOf(bag, moved, true)).toBe("wait");
    // A wait leaves the page's last view as it was, so the next read still sees the move.
    expect(refreshOf(bag, moved, false)).toBe("reload");
  });
});
