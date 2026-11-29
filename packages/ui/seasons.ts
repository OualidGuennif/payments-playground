// Spec: knowledge/components/ui-package.md
// The playgrounds' seasons start a month ahead of the calendar's (ADR-020, ADR-029). The day is
// read in UTC so a server's page, a browser and the tests name the same season.

export type SeasonId = "winter" | "spring" | "summer" | "autumn";

export const SEASON_IDS: readonly SeasonId[] = ["winter", "spring", "summer", "autumn"];

// Month and day as one number (21 November is 1121), so each boundary is one comparison and a
// leap day falls inside its season without a special case.
export function seasonIdFor(date: Date = new Date()): SeasonId {
  const md = (date.getUTCMonth() + 1) * 100 + date.getUTCDate();
  if (md >= 1121 || md <= 220) return "winter";
  if (md <= 520) return "spring";
  if (md <= 820) return "summer";
  return "autumn";
}

export const isSeasonId = (value: unknown): value is SeasonId =>
  typeof value === "string" && (SEASON_IDS as readonly string[]).includes(value);
