"use client";
// Spec: knowledge/components/ui-package.md
// The season's ambience behind every page (ADR-029): sparse, slow particles on one canvas and a
// low drift at the foot of the page, decoration only. The season is the browser's day, read after
// mount, so a page built last week shows today's season; before that, with reduced motion or once
// the reader hides it, nothing is drawn.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { driftPath, startAmbienceField } from "./ambience-field.ts";
import { isSeasonId, type SeasonId, seasonIdFor } from "./seasons.ts";

const STORAGE_KEY = "playground-ambience";
const CHANGE_EVENT = "playground-ambiencechange";

/** Two banks a season, the back one paler and taller, so the drift has depth. */
const DRIFT_BACK = driftPath(7, 20);
const DRIFT_FRONT = driftPath(31, 27);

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

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function SeasonalAmbience() {
  const hidden = useAmbienceHidden();
  const season = useSeason();
  const layer = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!season || hidden || !canvas.current || !layer.current || reducedMotion()) return;
    const root = layer.current;
    // The layer's computed colour is the token resolved for the current theme, which a canvas
    // can read where it cannot read light-dark() or a custom property.
    return startAmbienceField(canvas.current, season, () => getComputedStyle(root).color);
  }, [season, hidden]);

  if (!season || hidden) return null;
  return (
    <div ref={layer} className="ambience" data-season={season} aria-hidden="true">
      <canvas ref={canvas} className="ambience-field" />
      {season === "summer" ? (
        <div className="ambience-haze" />
      ) : (
        <svg
          className="ambience-drift"
          viewBox="0 0 1000 40"
          preserveAspectRatio="none"
          focusable="false"
          aria-hidden="true"
        >
          <path className="ambience-drift-back" d={DRIFT_BACK} />
          <path className="ambience-drift-front" d={DRIFT_FRONT} />
        </svg>
      )}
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
