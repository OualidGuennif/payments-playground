"use client";
// Spec: knowledge/components/adyen-digital.md
// GSAP for the whole app, registered once (UI policy, Motion with GSAP; ADR-025, ADR-037): the
// wiki and the header's like. Tweens run only under MOTION_OK; the markup's own state is complete,
// so reduced motion and a page before hydration read in full.
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

if (typeof window !== "undefined") gsap.registerPlugin(useGSAP, ScrollTrigger);

export const MOTION_OK = "(prefers-reduced-motion: no-preference)";

/** True when the reader allows motion; false on the server and under reduced motion. */
export function motionAllowed(): boolean {
  return typeof window !== "undefined" && window.matchMedia(MOTION_OK).matches;
}

export { gsap, ScrollTrigger, useGSAP };
