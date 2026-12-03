// The connect step is chosen from where a sign-in leads, a path this site made, never from a
// header or a query the caller controls beyond that path.
// Spec: knowledge/components/agentic-storefront.md
import { describe, expect, test } from "bun:test";
import { connectStep } from "./connect";

describe("the connect step", () => {
  test("a sign-in that leads to a consent request is one, named after its agent when known", () => {
    expect(connectStep("/consent/ar_unknownRequest")).toEqual({ agent: undefined });
  });

  test("a sign-in that leads to the device code page is one, with no agent to name yet", () => {
    expect(connectStep("/device")).toEqual({});
    expect(connectStep("/device?user_code=BCDF-GHJK")).toEqual({});
  });

  test("any other page keeps the store's own sign-in", () => {
    for (const next of ["/account", "/", "/consent", "/consent/a/b", "/devices", "/checkout"]) {
      expect(connectStep(next)).toBeUndefined();
    }
  });
});
