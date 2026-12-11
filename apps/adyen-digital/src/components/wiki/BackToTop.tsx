"use client";
// Spec: knowledge/components/adyen-digital.md
// The way back up from the end of the tips (owner, 2026-11-29): a glass disc whose arrow rises and
// settles three times each time it comes into view. The run ends by itself, well under five
// seconds, so it needs no pause control. A link to "#top": the browser scrolls there and moves the
// keyboard's place with it, with or without script.
import { useRef } from "react";
import { gsap, MOTION_OK, useGSAP } from "../../lib/gsap.ts";

export function BackToTop() {
  const link = useRef<HTMLAnchorElement>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        gsap.to(".wk-top__arrow", {
          y: -6,
          duration: 0.7,
          ease: "sine.inOut",
          yoyo: true,
          repeat: 5,
          scrollTrigger: {
            trigger: link.current,
            start: "top 96%",
            toggleActions: "restart none none none",
          },
        });
      });
      return () => mm.revert();
    },
    { scope: link },
  );

  return (
    <p className="wk-top">
      <a className="wk-top__link" href="#top" ref={link}>
        <svg className="wk-top__arrow" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M12 19V5.5M5.5 12 12 5.5l6.5 6.5" />
        </svg>
        <span className="sr-only">Back to top</span>
      </a>
    </p>
  );
}
