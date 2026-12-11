"use client";
// Spec: knowledge/components/agentic-storefront.md
// The season's ambience (owner 2026-12-11): sparse, slow particles on a canvas, and at the page's
// foot, over the page but under the open Shopper and a modal, a drift they land on. The server
// sends the empty layers and the drift; the particles start after mount, never under reduced
// motion. The store takes digital's quiet tone: at full it buried the flagship in snow (owner,
// 2026-12-11).
import { useEffect, useRef, useSyncExternalStore } from "react";
import { driftPath, driftProfile, startAmbienceField } from "@/lib/ambience-field";
import type { SeasonId } from "@/lib/seasons";

/** Two banks, the back one paler and taller, so the drift has depth; a particle lands on
 *  whichever top is higher. The same banks as packages/ui's ambience. */
const BANKS: [seed: number, crest: number][] = [
  [7, 20],
  [31, 27],
];
const DRIFT_BACK = driftPath(...(BANKS[0] as [number, number]));
const DRIFT_FRONT = driftPath(...(BANKS[1] as [number, number]));
const PROFILE = driftProfile(BANKS);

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

export function SeasonalAmbience({ seasonId }: { seasonId: SeasonId }) {
  const layer = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLCanvasElement>(null);
  const front = useRef<HTMLCanvasElement>(null);
  const drift = useRef<SVGSVGElement>(null);
  const reduced = useReducedMotion();

  useEffect(() => {
    if (reduced || !back.current || !layer.current) return;
    const root = layer.current;
    // The layer's computed colour is the token resolved for the current theme, which a canvas
    // can read where it cannot read light-dark() or a custom property.
    return startAmbienceField(
      { back: back.current, front: front.current },
      seasonId,
      () => getComputedStyle(root).color,
      { profile: PROFILE, height: () => drift.current?.getBoundingClientRect().height ?? 0 },
      "quiet",
    );
  }, [seasonId, reduced]);

  return (
    <>
      <div
        ref={layer}
        aria-hidden="true"
        data-season={seasonId}
        className="seasonal-ambience pointer-events-none fixed inset-0 z-10 overflow-hidden"
      >
        <canvas ref={back} className="absolute inset-0 size-full" />
      </div>
      <div aria-hidden="true" data-season={seasonId} className="ambience-front">
        {seasonId === "summer" ? (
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
        <canvas ref={front} className="absolute inset-0 size-full" />
      </div>
    </>
  );
}
