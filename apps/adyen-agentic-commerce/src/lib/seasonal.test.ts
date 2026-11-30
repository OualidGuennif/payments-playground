import { describe, expect, test } from "bun:test";
import { productById } from "../server/catalog/catalog";
import { editFor, SEASON_EDITS, turnOf } from "./seasonal";
import { SEASON_IDS } from "./seasons";

const OTHERS = /spring|summer|autumn|winter/gi;

describe("the season's edit", () => {
  test("every hero and pick is a piece the store sells, named once", () => {
    for (const id of SEASON_IDS) {
      const edit = SEASON_EDITS[id];
      for (const piece of [...edit.heroes, ...edit.picks]) expect(productById(piece)).toBeDefined();
      expect(new Set(edit.picks).size).toBe(edit.picks.length);
      expect(edit.picks.length).toBeGreaterThanOrEqual(8);
    }
  });

  test("a season's copy names no other season (owner, 2026-11-30)", () => {
    for (const id of SEASON_IDS) {
      const { ask, prompts, chip } = SEASON_EDITS[id];
      for (const text of [ask, ...prompts, chip])
        for (const named of text.match(OTHERS) ?? []) expect(named.toLowerCase()).toBe(id);
    }
  });

  test("on 30 November the home page asks about winter, not spring", () => {
    const edit = editFor(new Date("2026-11-30T08:00:00Z"));
    expect(edit.ask).toBe("Help me pick an outfit for a winter evening");
    expect(edit.ask).not.toMatch(/spring/i);
  });

  test("the turn moves one place a day, keeps every piece and repeats", () => {
    const list = ["a", "b", "c"];
    const day = new Date("2026-11-30T00:00:00Z");
    const later = new Date("2026-11-30T23:59:59Z");
    const next = new Date("2026-12-01T00:00:00Z");
    expect(turnOf(list, later)).toEqual(turnOf(list, day));
    const today = turnOf(list, day);
    expect(turnOf(list, next)).toEqual([...today.slice(1), ...today.slice(0, 1)]);
    expect([...today].sort()).toEqual(list);
    expect(turnOf(list, new Date(day.getTime() + 3 * 86_400_000))).toEqual(today);
    expect(turnOf([], day)).toEqual([]);
  });
});
