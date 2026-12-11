"use client";
// Spec: knowledge/components/adyen-digital.md
// The wiki's boarding pass on the front page (ADR-028), a cousin of the guide's receipt: it comes
// out of a slot and its board turns to TEST and LIVE. The entrance is CSS (home.css), so it runs
// from the first paint and without script. The script here turns the board's tiles and tilts the
// paper under a mouse; without it, or with reduced motion, the pass is simply there. Then the
// plane keeps crossing from TEST to LIVE (owner, 2026-11-29) until the footer's switch hides the
// ambience.
import { useAmbienceHidden, useSeason } from "@suite/ui/SeasonalAmbience.tsx";
import type { SeasonId } from "@suite/ui/seasons.ts";
import { useRef, useSyncExternalStore } from "react";
import { gsap, MOTION_OK, useGSAP } from "../../lib/gsap.ts";
import { PASS_NUMBER, passNumberAt, printedDigits } from "./barcode.ts";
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

/** False on the server and while hydrating, true once this page's script runs. The route's endless
    loop waits for it: only a running script can stop the loop (the footer's "Hide ambience"), so a
    page whose script was blocked or failed keeps the one-run take-off. */
const noChanges = () => () => {};
const useScriptRuns = () =>
  useSyncExternalStore(
    noChanges,
    () => true,
    () => false,
  );

/** Tells the pass when the reader's clock reaches a new minute, and when the page is looked at
    again after a timer slept in a hidden tab. */
function everyMinute(changed: () => void): () => void {
  let timer: ReturnType<typeof setTimeout>;
  const arm = () => {
    timer = setTimeout(
      () => {
        changed();
        arm();
      },
      60_000 - (Date.now() % 60_000) + 50,
    );
  };
  arm();
  document.addEventListener("visibilitychange", changed);
  return () => {
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", changed);
  };
}

/** The twelve digits under the strip: the reader's date and time (owner, 2026-12-05), and the
    fixed number on the server and while hydrating, where no reader's clock exists. */
const usePassNumber = () =>
  useSyncExternalStore(
    everyMinute,
    () => passNumberAt(new Date()),
    () => PASS_NUMBER,
  );

/** The drawn strip the pass has always had (home.css), its number printed small along its foot:
    the owner kept the strip and asked only for the digits, across its whole width (2026-11-29). */
function Barcode() {
  // Thirteen digits, check digit included.
  const printed = [...printedDigits(usePassNumber())];
  return (
    <span className="home-pass__code" aria-hidden="true">
      <span className="home-pass__barcode" />
      <span className="home-pass__number">
        {printed.map((digit, index) => (
          // A digit's place is its identity here, so its index is its key.
          <span key={index}>{digit}</span>
        ))}
      </span>
    </span>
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
  const scriptRuns = useScriptRuns();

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
      data-loop={scriptRuns && !still ? "" : undefined}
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
                  <span className="home-pass__sky">
                    <span className="home-pass__wake" />
                  </span>
                  <span className="home-pass__flight">
                    <span className="home-pass__plane">
                      {/* An airliner seen from above, nose to the right: fuselage, swept wings,
                          tailplane. Drawn for the pass (owner, 2026-11-29: a plain plane icon). */}
                      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                        <path d="M22 12c0-.7-.8-1.2-2-1.2h-6.5L8.5 3.5h-2l3.5 7.3H5L3 7.6H1.8l1 3.2v2.4l-1 3.2H3l2-3.2h5l-3.5 7.3h2l5-7.3H20c1.2 0 2-.5 2-1.2Z" />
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
