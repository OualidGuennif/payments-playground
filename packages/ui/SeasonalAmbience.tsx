"use client";
// Spec: knowledge/components/ui-package.md
// The season's ambience (ADR-029): sparse, slow particles on a canvas behind the page, and at its
// foot, over everything but a dialog, a drift they land on. Decoration only. The season is the
// browser's day, read after mount, so a page built last week shows today's season; before that,
// with reduced motion or once the reader hides it, nothing is drawn.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  type AmbienceTone,
  driftPath,
  driftProfile,
  startAmbienceField,
} from "./ambience-field.ts";
import { isSeasonId, type SeasonId, seasonIdFor } from "./seasons.ts";

const STORAGE_KEY = "playground-ambience";
const CHANGE_EVENT = "playground-ambiencechange";

/** Two banks, the back one paler and taller, so the drift has depth; a particle lands on
 *  whichever top is higher. */
const BANKS: [seed: number, crest: number][] = [
  [7, 20],
  [31, 27],
];
const DRIFT_BACK = driftPath(...(BANKS[0] as [number, number]));
const DRIFT_FRONT = driftPath(...(BANKS[1] as [number, number]));
const PROFILE = driftProfile(BANKS);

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

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

function subscribeMotion(onChange: () => void): () => void {
  const query = window.matchMedia(REDUCED_MOTION);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/** Reduced motion as the reader sets it now: turned on while a page is open, it stops the loop. */
const useReducedMotion = () =>
  useSyncExternalStore(
    subscribeMotion,
    () => window.matchMedia(REDUCED_MOTION).matches,
    () => true,
  );

/** `tone="quiet"` on a working page (a flow, a form): fewer and smaller particles. */
export function SeasonalAmbience({ tone = "full" }: { tone?: AmbienceTone }) {
  const hidden = useAmbienceHidden();
  const reduced = useReducedMotion();
  const season = useSeason();
  const layer = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLCanvasElement>(null);
  const front = useRef<HTMLCanvasElement>(null);
  const drift = useRef<SVGSVGElement>(null);

  useEffect(() => {
    if (!season || hidden || reduced || !back.current || !layer.current) return;
    const root = layer.current;
    // The layer's computed colour is the token resolved for the current theme, which a canvas
    // can read where it cannot read a custom property.
    return startAmbienceField(
      { back: back.current, front: front.current },
      season,
      () => getComputedStyle(root).color,
      { profile: PROFILE, height: () => drift.current?.getBoundingClientRect().height ?? 0 },
      tone,
    );
  }, [season, hidden, reduced, tone]);

  if (!season || hidden) return null;
  return (
    <>
      <div ref={layer} className="ambience" data-season={season} aria-hidden="true">
        <canvas ref={back} className="ambience-field" />
      </div>
      {/* The page's foot sits over everything but a dialog: the drift, and each particle once it
          comes that low, are never hidden behind a form (owner, 2026-12-11). */}
      <div className="ambience-front" data-season={season} aria-hidden="true">
        {season === "summer" ? (
          <div className="ambience-haze" />
        ) : (
          <>
            <div className="ambience-glow" />
            <svg
              ref={drift}
              className="ambience-drift"
              viewBox="0 0 1000 40"
              preserveAspectRatio="none"
              focusable="false"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="ambience-drift-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" className="ambience-drift-crest" />
                  <stop offset="1" className="ambience-drift-base" />
                </linearGradient>
              </defs>
              <path className="ambience-drift-back" d={DRIFT_BACK} />
              <path className="ambience-drift-front" d={DRIFT_FRONT} />
            </svg>
          </>
        )}
        <canvas ref={front} className="ambience-field" />
      </div>
    </>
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
