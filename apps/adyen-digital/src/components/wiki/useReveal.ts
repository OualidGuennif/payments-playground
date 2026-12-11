"use client";
// Spec: knowledge/components/adyen-digital.md
// Rows that rise into place as they scroll into view. Only rows still below the window when the
// script runs are hidden first: what the reader already sees never blinks, and with reduced motion
// or no script every row is simply there.
import type { RefObject } from "react";
import { gsap, MOTION_OK, ScrollTrigger, useGSAP } from "../../lib/gsap.ts";

export function useReveal(scope: RefObject<HTMLElement | null>, selector: string) {
  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        const below = gsap.utils
          .toArray<HTMLElement>(selector, scope.current)
          .filter((row) => row.getBoundingClientRect().top > window.innerHeight);
        if (!below.length) return;
        gsap.set(below, { opacity: 0, y: 40 });
        ScrollTrigger.batch(below, {
          start: "top 88%",
          once: true,
          onEnter: (batch) =>
            gsap.to(batch, {
              opacity: 1,
              y: 0,
              duration: 0.9,
              ease: "expo.out",
              stagger: 0.09,
              overwrite: true,
            }),
        });
        // The page above can change height after load (a checkout mounting, a result card): the
        // rows' positions are measured again, or a row could come into view still hidden.
        let frame = 0;
        const observer = new ResizeObserver(() => {
          cancelAnimationFrame(frame);
          frame = requestAnimationFrame(() => ScrollTrigger.refresh());
        });
        observer.observe(document.body);
        return () => {
          cancelAnimationFrame(frame);
          observer.disconnect();
        };
      });
      return () => mm.revert();
    },
    { scope },
  );
}
