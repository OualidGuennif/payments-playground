"use client";
// Spec: knowledge/components/agentic-storefront.md
// The season's ambience (owner 2026-12-11): sparse, slow particles on one canvas and a low drift
// at the foot of the page. The server sends the empty layer and the drift; the particles start
// after mount, never under reduced motion.
import { useEffect, useRef } from "react";
import { driftPath, startAmbienceField } from "@/lib/ambience-field";
import type { SeasonId } from "@/lib/seasons";

/** Two banks, the back one paler and taller, so the drift has depth. */
const DRIFT_BACK = driftPath(7, 20);
const DRIFT_FRONT = driftPath(31, 27);

export function SeasonalAmbience({ seasonId }: { seasonId: SeasonId }) {
  const layer = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!canvas.current || !layer.current) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const root = layer.current;
    // The layer's computed colour is the token resolved for the current theme, which a canvas
    // can read where it cannot read light-dark() or a custom property.
    return startAmbienceField(canvas.current, seasonId, () => getComputedStyle(root).color);
  }, [seasonId]);

  return (
    <div
      ref={layer}
      aria-hidden="true"
      data-season={seasonId}
      className="seasonal-ambience pointer-events-none fixed inset-0 z-10 overflow-hidden"
    >
      <canvas ref={canvas} className="ambience-field absolute inset-0 size-full" />
      {seasonId === "summer" ? (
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
