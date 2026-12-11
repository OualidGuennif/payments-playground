"use client";
// Spec: knowledge/components/adyen-digital.md
// The receipt under the guide's Start button (ADR-025): what Adyen says of itself, set like a till
// receipt after bfcm.adyen.com (owner, 2026-11-28). Its entrance is CSS (wiki.css), so it runs
// without script; the script here only tilts the paper under a mouse.
import { useRef } from "react";
import { ADYEN_FACTS, ADYEN_FACTS_LINES, ADYEN_FACTS_SOURCE } from "./demo.ts";
import { gsap, MOTION_OK, useGSAP } from "../../lib/gsap.ts";

/** A finger has no hover to follow, so the tilt is for a mouse, and never under reduced motion. */
const TILT_OK = `${MOTION_OK} and (hover: hover) and (pointer: fine)`;
const MAX_TILT_DEGREES = 5;

export function AdyenFacts() {
  const scope = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(TILT_OK, () => {
        const root = scope.current;
        const sheet = root?.querySelector<HTMLElement>(".wk-receipt__tilt");
        if (!root || !sheet) return;
        const turnX = gsap.quickTo(sheet, "rotationX", { duration: 0.5, ease: "power3.out" });
        const turnY = gsap.quickTo(sheet, "rotationY", { duration: 0.5, ease: "power3.out" });
        const follow = (event: PointerEvent) => {
          const box = root.getBoundingClientRect();
          turnY(((event.clientX - box.left) / box.width - 0.5) * 2 * MAX_TILT_DEGREES);
          turnX((0.5 - (event.clientY - box.top) / box.height) * 2 * MAX_TILT_DEGREES);
        };
        const rest = () => {
          turnX(0);
          turnY(0);
        };
        root.addEventListener("pointermove", follow);
        root.addEventListener("pointerleave", rest);
        return () => {
          root.removeEventListener("pointermove", follow);
          root.removeEventListener("pointerleave", rest);
        };
      });
      return () => mm.revert();
    },
    { scope },
  );

  return (
    <aside className="wk-receipt" aria-labelledby="wk-receipt-title" ref={scope}>
      <div className="wk-receipt__tilt">
        <div className="wk-receipt__feed">
          <div className="wk-receipt__paper">
            <div className="wk-receipt__head">
              <p className="wk-receipt__shop">Adyen</p>
              <h3 className="wk-receipt__title" id="wk-receipt-title">
                Did you know?
              </h3>
              {ADYEN_FACTS_LINES.map((line) => (
                <p className="wk-receipt__line" key={line}>
                  {line}
                </p>
              ))}
            </div>
            <dl className="wk-receipt__rows">
              {ADYEN_FACTS.map((fact) => (
                <div className="wk-receipt__row" key={fact.id}>
                  <dt>{fact.label}</dt>
                  <dd>
                    <span>{fact.value}</span>
                  </dd>
                </div>
              ))}
            </dl>
            <p className="wk-receipt__foot">
              <span className="wk-receipt__barcode" aria-hidden="true" />
              <a href={ADYEN_FACTS_SOURCE} target="_blank" rel="noreferrer">
                adyen.com
                <span className="sr-only"> (the source of these figures, new tab)</span>
              </a>
            </p>
          </div>
        </div>
      </div>
    </aside>
  );
}
