// Spec: knowledge/components/adyen-digital.md
import { describe, expect, test } from "bun:test";
import { flapRun } from "./flaps.ts";

describe("a departures board tile", () => {
  test("turns through the letters before its own, in order, and stops on it", () => {
    expect(flapRun("T", 4)).toEqual(["P", "Q", "R", "S", "T"]);
    expect(flapRun("E", 2)).toEqual(["C", "D", "E"]);
  });

  test("wraps round the alphabet", () => {
    expect(flapRun("B", 4)).toEqual(["X", "Y", "Z", "A", "B"]);
    expect(flapRun("A", 30).at(-1)).toBe("A");
    expect(flapRun("A", 30).length).toBe(31);
  });

  test("a sign that is not a capital letter, or no turn at all, stays as it is", () => {
    expect(flapRun("-", 4)).toEqual(["-"]);
    expect(flapRun("e", 4)).toEqual(["e"]);
    expect(flapRun("", 4)).toEqual([""]);
    expect(flapRun("V", 0)).toEqual(["V"]);
    expect(flapRun("V", -3)).toEqual(["V"]);
  });

  test("is the same on every call: nothing is drawn at random", () => {
    expect(flapRun("L", 5)).toEqual(flapRun("L", 5));
  });
});
