// Two wallets drawn at once for one checkout share one express session (owner, 2026-12-02: Google
// Pay answered "Payment failed" locally, its wallet left on an attempt a twin request replaced).
import { describe, expect, test } from "bun:test";
import { sharedStart } from "./sharedStart";

function counted() {
  let started = 0;
  const release: Array<(value: string) => void> = [];
  const start = () => {
    started += 1;
    const mine = `session ${started}`;
    return new Promise<string>((resolve) => release.push(() => resolve(mine)));
  };
  return { start, started: () => started, answer: () => release.shift()?.("") };
}

describe("requests under way are shared", () => {
  test("callers that overlap start one request and get one answer", async () => {
    const one = counted();
    const first = sharedStart("chk_a", one.start);
    const twin = sharedStart("chk_a", one.start);
    expect(one.started()).toBe(1);
    one.answer();
    expect(await first).toBe("session 1");
    expect(await twin).toBe("session 1");
  });

  test("a caller after the answer starts anew, and another key never shares", async () => {
    const one = counted();
    const first = sharedStart("chk_b", one.start);
    const other = sharedStart("chk_c", one.start);
    expect(one.started()).toBe(2);
    one.answer();
    one.answer();
    expect([await first, await other]).toEqual(["session 1", "session 2"]);
    const later = sharedStart("chk_b", one.start);
    expect(one.started()).toBe(3);
    one.answer();
    expect(await later).toBe("session 3");
  });

  test("a failed request is not kept: the next caller tries again", async () => {
    let calls = 0;
    const failing = () => {
      calls += 1;
      return Promise.reject(new Error("no session"));
    };
    await expect(sharedStart("chk_d", failing)).rejects.toThrow("no session");
    await expect(sharedStart("chk_d", failing)).rejects.toThrow("no session");
    expect(calls).toBe(2);
  });
});
