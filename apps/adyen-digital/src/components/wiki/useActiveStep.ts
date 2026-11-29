"use client";
// Spec: knowledge/components/adyen-digital.md
// Which step of a scrolled page is being read: the one crossing a line across the viewport, just
// under the middle on a wide screen. On a phone a tip fills the screen, so the line sits higher:
// a tip is "read" once its title has cleared the bar pinned at the top.
import { type RefObject, useState } from "react";
import { gsap, ScrollTrigger, useGSAP } from "./gsap";

const NARROW = "(max-width: 899px)";

/** Where the reading line sits in the window, as a ScrollTrigger position. */
export const readingLine = () => (window.matchMedia(NARROW).matches ? "42%" : "52%");

export function useActiveStep(scope: RefObject<HTMLElement | null>): number {
  const [active, setActive] = useState(0);
  useGSAP(
    () => {
      const steps = gsap.utils.toArray<HTMLElement>("[data-step]", scope.current);
      for (const [index, step] of steps.entries()) {
        ScrollTrigger.create({
          trigger: step,
          start: () => `top ${readingLine()}`,
          end: () => `bottom ${readingLine()}`,
          invalidateOnRefresh: true,
          onToggle: (self) => {
            if (self.isActive) setActive(index);
          },
        });
      }
    },
    { scope },
  );
  return active;
}

/** Brings a step to the reading line, smoothly unless the reader asked for reduced motion. */
export function scrollToStep(scope: HTMLElement | null, index: number) {
  const step = scope?.querySelectorAll<HTMLElement>("[data-step]")[index];
  if (!step) return;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  step.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
}
