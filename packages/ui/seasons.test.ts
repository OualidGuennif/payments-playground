// Spec: knowledge/components/ui-package.md
import { describe, expect, test } from "bun:test";
// The agentic store's image is built from its own folder, so it keeps a copy of the calendar
// (ADR-029). This import is how the two are held together.
import { seasonFor } from "../../apps/adyen-agentic-commerce/src/lib/seasons.ts";
import { isSeasonId, SEASON_IDS, seasonIdFor } from "./seasons.ts";

const on = (day: string) => seasonIdFor(new Date(`${day}T12:00:00Z`));

describe("the shared season calendar", () => {
  test("a season starts on the 21st of the month before the calendar's", () => {
    expect([on("2026-11-20"), on("2026-11-21")]).toEqual(["autumn", "winter"]);
    expect([on("2027-02-20"), on("2027-02-21")]).toEqual(["winter", "spring"]);
    expect([on("2027-05-20"), on("2027-05-21")]).toEqual(["spring", "summer"]);
    expect([on("2027-08-20"), on("2027-08-21")]).toEqual(["summer", "autumn"]);
    expect([on("2026-12-31"), on("2027-01-01")]).toEqual(["winter", "winter"]);
  });

  test("the day is UTC's, and a leap day is spring", () => {
    expect(seasonIdFor(new Date("2026-11-20T23:30:00Z"))).toBe("autumn");
    expect(seasonIdFor(new Date("2026-11-21T00:00:00Z"))).toBe("winter");
    expect(on("2028-02-29")).toBe("spring");
  });

  test("every day of a leap year has one of the four seasons", () => {
    const seen = new Set<string>();
    for (let day = 0; day < 366; day += 1) {
      const season = seasonIdFor(new Date(Date.UTC(2028, 0, 1 + day)));
      expect(isSeasonId(season)).toBe(true);
      seen.add(season);
    }
    expect([...seen].sort()).toEqual([...SEASON_IDS].sort());
  });

  test("the agentic store's own calendar names the same season on every day", () => {
    for (let day = 0; day < 366; day += 1) {
      const date = new Date(Date.UTC(2028, 0, 1 + day));
      expect(seasonFor(date).id, date.toISOString()).toBe(seasonIdFor(date));
    }
  });

  test("only the four names are seasons", () => {
    for (const id of SEASON_IDS) expect(isSeasonId(id)).toBe(true);
    for (const value of ["Winter", "fall", "", " winter", null, undefined, 3]) {
      expect(isSeasonId(value)).toBe(false);
    }
  });
});
