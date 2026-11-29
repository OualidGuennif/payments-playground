"use client";
// Spec: knowledge/components/ui-package.md
// The season's ambience behind every page (ADR-029): a few slow particles, decoration only. The
// season is the browser's day, read after mount, so a page built last week shows today's season;
// before that, with reduced motion (ambience.css) or once the reader hides it, nothing is drawn.
import { useEffect, useState, useSyncExternalStore } from "react";
import { isSeasonId, type SeasonId, seasonIdFor } from "./seasons.ts";

const STORAGE_KEY = "playground-ambience";
const CHANGE_EVENT = "playground-ambiencechange";

/** One span per particle; ambience.css places and times each by its position in the list. */
const PARTICLES = Array.from({ length: 16 }, (_, index) => `particle-${index + 1}`);

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

// The choice made on this page. It answers first, so a browser that refuses storage still hides
// the ambience when asked, and only forgets the choice at the next page.
let chosen: boolean | undefined;

function readHidden(): boolean {
  if (chosen !== undefined) return chosen;
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "hidden";
  } catch {
    return false;
  }
}

/** True once the reader has hidden the ambience. An app's own ambient decoration follows it,
 *  so the footer's switch stops every loop at once. */
export const useAmbienceHidden = () => useSyncExternalStore(subscribe, readHidden, () => false);

/** The season on the shared calendar for the browser's day, or the one `?season=summer`
 *  previews. Null until mounted: a page built ahead of time cannot know the reader's day. */
export function useSeason(): SeasonId | null {
  const [season, setSeason] = useState<SeasonId | null>(null);
  useEffect(() => {
    const asked = new URLSearchParams(window.location.search).get("season");
    setSeason(isSeasonId(asked) ? asked : seasonIdFor(new Date()));
  }, []);
  return season;
}

export function SeasonalAmbience() {
  const hidden = useAmbienceHidden();
  const season = useSeason();

  if (!season || hidden) return null;
  return (
    <div className="ambience" data-season={season} aria-hidden="true">
      {PARTICLES.map((particle) => (
        <span key={particle} />
      ))}
    </div>
  );
}

/** The reader's way to stop the loop: it runs longer than five seconds (UI policy, motion). */
export function AmbienceToggle() {
  const hidden = useAmbienceHidden();
  const toggle = () => {
    chosen = !hidden;
    try {
      window.localStorage.setItem(STORAGE_KEY, chosen ? "hidden" : "shown");
    } catch {
      // Storage refused: the choice holds for this page.
    }
    window.dispatchEvent(new Event(CHANGE_EVENT));
  };
  return (
    <button type="button" className="ambience-toggle" onClick={toggle}>
      {hidden ? "Show ambience" : "Hide ambience"}
    </button>
  );
}
