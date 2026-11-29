"use client";
// Spec: knowledge/components/adyen-digital.md
// The season's ambience behind every page (ADR-029): a few slow particles, decoration only. The
// season is the browser's day, read after mount, so a page built last week shows today's season;
// before that, with reduced motion (ambience.css) or once the reader hides it, nothing is drawn.
import { isSeasonId, type SeasonId, seasonIdFor } from "@suite/ui/seasons.ts";
import { useEffect, useState, useSyncExternalStore } from "react";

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

const useAmbienceHidden = () => useSyncExternalStore(subscribe, readHidden, () => false);

export function SeasonalAmbience() {
  const hidden = useAmbienceHidden();
  const [season, setSeason] = useState<SeasonId | null>(null);

  useEffect(() => {
    // `?season=summer` previews a season; anything else is today's.
    const asked = new URLSearchParams(window.location.search).get("season");
    setSeason(isSeasonId(asked) ? asked : seasonIdFor(new Date()));
  }, []);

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
