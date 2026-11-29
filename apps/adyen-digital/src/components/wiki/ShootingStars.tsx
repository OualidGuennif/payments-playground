"use client";
// Spec: knowledge/components/adyen-digital.md
// Shooting stars over the tips, now and then (owner, 2026-11-29): three faint streaks, each
// crossing in about a second and then waiting most of a minute, in CSS (wiki-tips.css). They are
// ambience: the footer's "Hide ambience" stops them too, and reduced motion never shows them.
import { useAmbienceHidden } from "@suite/ui/SeasonalAmbience.tsx";

export function ShootingStars() {
  if (useAmbienceHidden()) return null;
  return (
    <div className="wk-stars" aria-hidden="true">
      <span />
      <span />
      <span />
    </div>
  );
}
