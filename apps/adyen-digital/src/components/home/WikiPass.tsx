"use client";
// Spec: knowledge/components/adyen-digital.md
// The wiki's boarding pass on the front page (ADR-028), a cousin of the guide's receipt: it comes
// out of a slot and its board turns to TEST and LIVE. The entrance is CSS (home.css), so it runs
// from the first paint and without script. The script here turns the board's tiles and tilts the
// paper under a mouse; without it, or with reduced motion, the pass is simply there. The route
// keeps moving softly (owner, 2026-11-29) until the footer's switch hides the ambience.
import { useAmbienceHidden, useSeason } from "@suite/ui/SeasonalAmbience.tsx";
import type { SeasonId } from "@suite/ui/seasons.ts";
import { useRef } from "react";
import { gsap, MOTION_OK, useGSAP } from "../wiki/gsap.ts";
import { ean13, PASS_NUMBER } from "./barcode.ts";
import { flapRun } from "./flaps.ts";

/** The pass is named after the season the ambience shows (ADR-029), a month ahead like it. */
const SEASON_NAMES: Record<SeasonId, string> = {
  winter: "Winter",
  spring: "Spring",
  summer: "Summer",
  autumn: "Autumn",
};

/** A finger has no hover to follow, so the tilt is for a mouse, and never under reduced motion. */
const TILT_OK = `${MOTION_OK} and (hover: hover) and (pointer: fine)`;
const MAX_TILT_DEGREES = 3;
/** Letters a tile shows before its own, and half of one turn in seconds. */
const TURNS = 4;
const HALF_TURN = 0.08;
/** The paper is out of its slot by then (home.css), so the board turns in full view. */
const BOARD_STARTS = 1;

/** The barcode's box, in modules: room for the first digit, the 95 bars, a quiet zone. */
const CODE = ean13(PASS_NUMBER);
const QUIET = 9;
const BAR = 26;
const GUARD = 31;
const DIGITS_AT = 39;
/** Where each printed digit sits: the first before the bars, then six under each half. */
const digitX = (index: number) =>
  index === 0 ? QUIET / 2 : QUIET + (index < 7 ? 3 : 8) + 7 * (index - 1) + 3.5;

function Barcode() {
  return (
    <svg
      className="home-pass__code"
      viewBox={`0 0 ${QUIET + 95 + 7} 40`}
      shapeRendering="crispEdges"
      aria-hidden="true"
      focusable="false"
    >
      {CODE.bars.map((bar) => (
        <rect
          key={bar.x}
          x={QUIET + bar.x}
          y={0}
          width={bar.width}
          height={bar.guard ? GUARD : BAR}
        />
      ))}
      {[...CODE.digits].map((digit, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a digit's place is its identity here.
        <text key={index} x={digitX(index)} y={DIGITS_AT} textAnchor="middle">
          {digit}
        </text>
      ))}
    </svg>
  );
}

function Board(props: { word: string }) {
  let seen = 0;
  return (
    <span className="home-pass__board">
      {[...props.word].map((letter) => {
        seen += 1;
        return (
          <span className="home-pass__flap" key={`${seen}-${letter}`}>
            <span data-letter={letter}>{letter}</span>
          </span>
        );
      })}
    </span>
  );
}

export function WikiPass() {
  const scope = useRef<HTMLElement>(null);
  const season = useSeason();
  const still = useAmbienceHidden();

  useGSAP(
    () => {
      const root = scope.current;
      if (!root) return;
      const mm = gsap.matchMedia();

      mm.add(MOTION_OK, () => {
        const letters = gsap.utils.toArray<HTMLElement>("[data-letter]", root);
        letters.forEach((letter, index) => {
          const text = letter.firstChild;
          const run = flapRun(letter.dataset.letter ?? "", TURNS);
          if (!text || run.length < 2) return;
          const turning = gsap.timeline({ delay: BOARD_STARTS + index * 0.07 });
          for (const shown of run) {
            turning
              .to(letter, { scaleY: 0, duration: HALF_TURN, ease: "power1.in" })
              .call(() => {
                text.nodeValue = shown;
              })
              .to(letter, { scaleY: 1, duration: HALF_TURN, ease: "power1.out" });
          }
        });
        // A revert puts the transforms back; the letters are text, so they are put back here.
        return () => {
          for (const letter of letters) {
            if (letter.firstChild) letter.firstChild.nodeValue = letter.dataset.letter ?? "";
          }
        };
      });

      mm.add(TILT_OK, () => {
        const sheet = root.querySelector<HTMLElement>(".home-pass__tilt");
        const main = root.querySelector<HTMLElement>(".home-pass__main");
        const glow = root.querySelector<HTMLElement>(".home-pass__glow");
        if (!sheet || !main || !glow) return;
        const turnX = gsap.quickTo(sheet, "rotationX", { duration: 0.5, ease: "power3.out" });
        const turnY = gsap.quickTo(sheet, "rotationY", { duration: 0.5, ease: "power3.out" });
        gsap.set(glow, { xPercent: -50, yPercent: -50 });
        const glowX = gsap.quickTo(glow, "x", { duration: 0.35, ease: "power3.out" });
        const glowY = gsap.quickTo(glow, "y", { duration: 0.35, ease: "power3.out" });
        const fade = gsap.quickTo(glow, "opacity", { duration: 0.3, ease: "power2.out" });
        const follow = (event: PointerEvent) => {
          const box = root.getBoundingClientRect();
          turnY(((event.clientX - box.left) / box.width - 0.5) * 2 * MAX_TILT_DEGREES);
          turnX((0.5 - (event.clientY - box.top) / box.height) * 2 * MAX_TILT_DEGREES);
          const paper = main.getBoundingClientRect();
          glowX(event.clientX - paper.left);
          glowY(event.clientY - paper.top);
          fade(1);
        };
        const rest = () => {
          turnX(0);
          turnY(0);
          fade(0);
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
    <section
      className="home-pass"
      aria-labelledby="home-pass-title"
      data-still={still ? "" : undefined}
      ref={scope}
    >
      <div className="home-pass__tilt">
        <div className="home-pass__feed">
          <div className="home-pass__paper">
            <div className="home-pass__main">
              <span className="home-pass__glow" aria-hidden="true" />
              <h2 className="home-pass__carrier" id="home-pass-title">
                {season ? `${SEASON_NAMES[season]} boarding pass` : "Boarding pass"}
                <span className="sr-only">: the wiki</span>
              </h2>
              <div className="home-pass__route" aria-hidden="true">
                <Board word="TEST" />
                <span className="home-pass__track">
                  <span className="home-pass__dashes" />
                  <span className="home-pass__flight">
                    <span className="home-pass__plane">
                      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                        <path d="M2 11.2 22 3l-7.6 18-3.2-7.4L2 11.2Zm9.9 1.5 2.2 5 4.6-10.9-6.8 5.9Z" />
                      </svg>
                    </span>
                  </span>
                </span>
                <Board word="LIVE" />
              </div>
            </div>
            <div className="home-pass__stub">
              {/* The owner's words for the two ways in (2026-11-29): the guide is where a reader
                  checks in, the tips are the boarding. */}
              <a className="button button--primary" href="/wiki">
                Check-in here
              </a>
              <a className="button button--secondary" href="/wiki/tips">
                Onboarding
              </a>
              <Barcode />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
