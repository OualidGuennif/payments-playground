// A sign-in returns where it was sent only while that place can still be used: a checkout that
// is unknown, cancelled or expired sends the shopper to their bag instead.
// Spec: knowledge/components/webmcp.md
import { beforeEach, describe, expect, test } from "bun:test";
import * as commerce from "../server/commerce/commerce";
import { freshStore, GUEST } from "../server/testing/agent";
import { resumeAfterSignIn } from "./resume";

const SOCKS = "velune-rib-socks-oat-one-size";
const open = () =>
  commerce.createCheckout(
    { line_items: [{ item: { id: SOCKS }, quantity: 1 }], buyer: GUEST },
    undefined,
    {},
  );

beforeEach(() => freshStore());

describe("where a sign-in returns", () => {
  test("a page that is not a checkout is kept as it is", () => {
    for (const next of ["/account", "/cart", "/shop?category=bags", "/consent/ar_1", "/checkouts"])
      expect(resumeAfterSignIn(next)).toBe(next);
  });

  test("an open checkout is kept, with its query", () => {
    const { id } = open();
    expect(resumeAfterSignIn(`/checkout/${id}`)).toBe(`/checkout/${id}`);
    expect(resumeAfterSignIn(`/checkout/${id}?ref=x`)).toBe(`/checkout/${id}?ref=x`);
  });

  test("an unknown, cancelled or expired checkout goes to the bag", () => {
    expect(resumeAfterSignIn("/checkout/chk_never_made")).toBe("/cart");
    expect(resumeAfterSignIn("/checkout/%E0%A4%A")).toBe("/cart");
    const expired = open();
    const late = Date.parse(expired.expiresAt) + 1;
    expect(resumeAfterSignIn(`/checkout/${expired.id}`, late)).toBe("/cart");
    const cancelled = commerce.cancelCheckout(open());
    expect(resumeAfterSignIn(`/checkout/${cancelled.id}`)).toBe("/cart");
  });
});
