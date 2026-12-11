"use client";
// Spec: knowledge/components/adyen-digital.md
// The soft green light under the pointer, as on the front page's pass (owner, 2026-11-29), for a
// whole page: it follows a mouse over the page it is mounted in, behind that page's text.
// Decoration: a finger has no hover to follow, and reduced motion gets none.
import { useRef } from "react";
import { gsap, MOTION_OK, useGSAP } from "../../lib/gsap.ts";

const GLOW_OK = `${MOTION_OK} and (hover: hover) and (pointer: fine)`;

export function PointerGlow() {
  const glow = useRef<HTMLSpanElement>(null);

  useGSAP(
    () => {
      const light = glow.current;
      const page = light?.parentElement;
      if (!light || !page) return;
      const mm = gsap.matchMedia();
      mm.add(GLOW_OK, () => {
        gsap.set(light, { xPercent: -50, yPercent: -50 });
        const moveX = gsap.quickTo(light, "x", { duration: 0.35, ease: "power3.out" });
        const moveY = gsap.quickTo(light, "y", { duration: 0.35, ease: "power3.out" });
        const fade = gsap.quickTo(light, "opacity", { duration: 0.3, ease: "power2.out" });
        // The light comes on where the pointer is: it never slides in from the page's corner.
        let lit = false;
        const follow = (event: PointerEvent) => {
          if (!lit) gsap.set(light, { x: event.clientX, y: event.clientY });
          lit = true;
          moveX(event.clientX);
          moveY(event.clientY);
          fade(1);
        };
        const rest = () => {
          lit = false;
          fade(0);
        };
        page.addEventListener("pointermove", follow);
        page.addEventListener("pointerleave", rest);
        return () => {
          page.removeEventListener("pointermove", follow);
          page.removeEventListener("pointerleave", rest);
        };
      });
      return () => mm.revert();
    },
    { scope: glow },
  );

  return <span className="wk-glow" aria-hidden="true" ref={glow} />;
}
