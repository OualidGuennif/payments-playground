// Spec: knowledge/components/agentic-storefront.md
// What the home page and the Ask panel suggest in each season, and the day's turn of the pieces:
// a winter visitor is never asked about a spring outfit (owner, 2026-11-30). The turn is read from
// the UTC day, so the server's page and the tests agree, and it changes once a day.
import { type SeasonId, seasonFor } from "./seasons";

export interface SeasonEdit {
  // The home hero's Ask question.
  ask: string;
  // The hero's line on the collection's materials.
  materials: string;
  // The three questions on the home page's Personal Shopper band.
  prompts: [string, string, string];
  // The shop page's third Ask chip.
  chip: string;
  // Pieces the hero picture turns through, one a day.
  heroes: string[];
  // Pieces the home page's edit turns through, eight a day.
  picks: string[];
}

const GIFT = "Find me a gift under €100";

export const SEASON_EDITS: Record<SeasonId, SeasonEdit> = {
  winter: {
    ask: "Help me pick an outfit for a winter evening",
    materials: "Wool, cashmere and leather",
    prompts: [GIFT, "What goes with the wool blazer?", "Dress me for a winter dinner in Paris"],
    chip: "A warm layer for winter",
    heroes: [
      "velune-camel-overcoat",
      "velune-wool-blazer",
      "velune-suede-jacket",
      "velune-cashmere-cardigan",
      "velune-velvet-dress",
    ],
    picks: [
      "velune-camel-overcoat",
      "velune-cashmere-rollneck",
      "velune-wool-blazer",
      "velune-chelsea-boots",
      "velune-flannel-trousers",
      "velune-satin-evening-bag",
      "velune-cashmere-cardigan",
      "velune-cable-scarf",
      "velune-suede-jacket",
      "velune-velvet-dress",
      "velune-lug-boots",
      "velune-travel-wrap",
      "velune-merino-crew",
      "velune-velvet-slippers",
      "velune-cashmere-beanie",
      "velune-ankle-boots",
    ],
  },
  spring: {
    ask: "Help me pick an outfit for spring",
    materials: "Linen, cotton and leather",
    prompts: [GIFT, "What goes with the linen trench?", "Pack a weekend bag for Lisbon in May"],
    chip: "Something for a spring wedding",
    heroes: ["velune-trench", "velune-midi-dress", "velune-overshirt"],
    picks: [
      "velune-trench",
      "velune-oxford-shirt",
      "velune-midi-dress",
      "velune-leather-sneakers",
      "velune-silk-scarf",
      "velune-overshirt",
      "velune-bucket-bag",
      "velune-penny-loafers",
      "velune-market-tote",
      "velune-rain-parka",
      "velune-wide-trousers",
      "velune-jersey-tee",
    ],
  },
  summer: {
    ask: "Help me pick an outfit for a summer weekend",
    materials: "Linen, cotton and silk",
    prompts: [GIFT, "What goes with the midi dress?", "Something for a summer wedding"],
    chip: "Something for a summer wedding",
    heroes: ["velune-midi-dress", "velune-market-tote", "velune-sunglasses"],
    picks: [
      "velune-sunglasses",
      "velune-midi-dress",
      "velune-jersey-tee",
      "velune-market-tote",
      "velune-oxford-shirt",
      "velune-silk-scarf",
      "velune-leather-sneakers",
      "velune-weekender",
      "velune-mesh-runners",
      "velune-sling-pack",
      "velune-card-holder",
      "velune-penny-loafers",
    ],
  },
  autumn: {
    ask: "Help me pick an outfit for autumn",
    materials: "Merino, cotton and suede",
    prompts: [GIFT, "What goes with the overshirt?", "Pack a weekend bag for Florence in October"],
    chip: "A coat for autumn rain",
    heroes: ["velune-rain-parka", "velune-overshirt", "velune-suede-jacket"],
    picks: [
      "velune-rain-parka",
      "velune-overshirt",
      "velune-merino-crew",
      "velune-chelsea-boots",
      "velune-flannel-trousers",
      "velune-cashmere-cardigan",
      "velune-laptop-backpack",
      "velune-suede-jacket",
      "velune-wool-beanie",
      "velune-trench",
      "velune-weekender",
      "velune-lug-boots",
    ],
  },
};

export const editFor = (date: Date = new Date()): SeasonEdit => SEASON_EDITS[seasonFor(date).id];

const DAY_MS = 86_400_000;

// The list turned by one place a day, from the UTC day count: every piece leads in turn.
export function turnOf<T>(list: readonly T[], date: Date = new Date()): T[] {
  if (list.length === 0) return [];
  const start = Math.floor(date.getTime() / DAY_MS) % list.length;
  return [...list.slice(start), ...list.slice(0, start)];
}
