"use client";
// Spec: knowledge/components/adyen-digital.md
// Which step of a scrolled page is being read: the one crossing a line across the viewport. On a
// phone the drawing is pinned at the top, so the line sits lower, in the text below it.
import { type RefObject, useState } from "react";
import { gsap, ScrollTrigger, useGSAP } from "./gsap";

const NARROW = "(max-width: 899px)";

export function useActiveStep(scope: RefObject<HTMLElement | null>): number {
  const [active, setActive] = useState(0);
  useGSAP(
    () => {
      const steps = gsap.utils.toArray<HTMLElement>("[data-step]", scope.current);
      const line = () => (window.matchMedia(NARROW).matches ? "78%" : "52%");
      for (const [index, step] of steps.entries()) {
        ScrollTrigger.create({
          trigger: step,
          start: () => `top ${line()}`,
          end: () => `bottom ${line()}`,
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
