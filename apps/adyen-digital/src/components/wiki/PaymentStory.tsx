"use client";
// Spec: knowledge/components/adyen-digital.md
// "How a payment travels" (ADR-025): the steps scroll beside a sticky drawing; the step crossing
// the reading line picks the drawing's scene. CSS shows the scene's parts, so the drawing is right
// without motion; GSAP only adds the entrances, and only when the reader allows motion.
import { useEffect, useRef, useState } from "react";
import { gsap, MOTION_OK, useGSAP } from "./gsap";
import { StoryStage } from "./StoryStage.tsx";
import { CHAPTERS, listInWords, STORY_STEPS } from "./story.ts";
import { scrollToStep, useActiveStep } from "./useActiveStep";

type CaptureMode = "manual" | "immediate";

const CAPTURE_STEP = STORY_STEPS.findIndex((step) => step.scene === "s9");

/** The parts of `entering` that carry `selector`, themselves or inside them. */
function within(entering: Element[], selector: string): Element[] {
  return entering.flatMap((element) => [
    ...(element.matches(selector) ? [element] : []),
    ...Array.from(element.querySelectorAll(selector)),
  ]);
}

/** One scene's entrance: what was not on the drawing before rises, pops, grows or travels in. */
function playScene(root: HTMLElement, scene: string, from: string | null) {
  const inScene = gsap.utils.toArray<Element>(`[data-on~="${scene}"]`, root);
  const entering = from
    ? inScene.filter((element) => !element.matches(`[data-on~="${from}"]`))
    : inScene;
  // Expo-out: a part arrives fast and settles slowly, the same feel as the guide's demo.
  const timeline = gsap.timeline({ defaults: { ease: "expo.out" } });

  const rise = within(entering, ".wk-rise");
  if (rise.length) timeline.fromTo(rise, { y: 18 }, { y: 0, duration: 0.8, stagger: 0.08 }, 0);

  const flows = entering.filter((element) => element.matches(".wk-flow"));
  flows.forEach((flow, index) => {
    const at = 0.15 + index * 0.5;
    const arrow = flow.querySelector(".wk-arrow");
    const label = flow.querySelector(".wk-flow__label");
    const packet = flow.querySelector<SVGCircleElement>(".wk-packet");
    if (arrow) {
      timeline.fromTo(
        arrow,
        { strokeDasharray: "1 1", strokeDashoffset: 1 },
        { strokeDashoffset: 0, duration: 0.6, ease: "power2.inOut" },
        at,
      );
    }
    if (label)
      timeline.fromTo(label, { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.6 }, at + 0.2);
    if (packet) {
      const dx = Number(packet.dataset.dx ?? 0);
      timeline
        .fromTo(packet, { opacity: 1, x: 0 }, { x: dx, duration: 0.6, ease: "power2.inOut" }, at)
        .to(packet, { opacity: 0, duration: 0.2 }, at + 0.6);
    }
  });

  const grow = within(entering, ".wk-grow");
  if (grow.length) {
    timeline.fromTo(
      grow,
      { scaleX: 0 },
      { scaleX: 1, transformOrigin: "0% 50%", duration: 0.9, ease: "expo.inOut", stagger: 0.6 },
      0.2,
    );
  }

  const pop = within(entering, ".wk-pop");
  if (pop.length) {
    timeline.fromTo(
      pop,
      { opacity: 0, scale: 0.7 },
      {
        opacity: 1,
        scale: 1,
        transformOrigin: "50% 50%",
        duration: 0.6,
        ease: "back.out(1.6)",
        stagger: 0.28,
      },
      flows.length ? 0.15 + Math.min(flows.length, 2) * 0.5 : grow.length ? 0.6 : 0.15,
    );
  }
}

export function PaymentStory(props: { byDesign: string[]; onThisAccount: string[] }) {
  const scope = useRef<HTMLDivElement>(null);
  const active = useActiveStep(scope);
  const step = STORY_STEPS[active] ?? STORY_STEPS[0];
  const [mode, setMode] = useState<CaptureMode>("manual");
  const [capturedByHand, setCapturedByHand] = useState(false);
  const [replays, setReplays] = useState(0);
  const [live, setLive] = useState(false);
  const shown = useRef({ scene: step.scene, replays: 0 });
  const captured = mode === "immediate" || capturedByHand;

  // Until this runs, the "In the drawing" notes stay visible: without scripts the drawing is
  // stuck on its first scene, so the words carry each step.
  useEffect(() => setLive(true), []);

  useGSAP(
    () => {
      const before = shown.current;
      shown.current = { scene: step.scene, replays };
      const replay = replays !== before.replays;
      if (!replay && before.scene === step.scene) return;
      const root = scope.current;
      if (!root) return;
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => playScene(root, step.scene, replay ? null : before.scene));
      return () => mm.revert();
    },
    { scope, dependencies: [step.scene, replays], revertOnUpdate: true },
  );

  function chooseMode(next: CaptureMode) {
    setMode(next);
    setCapturedByHand(false);
  }

  function capture() {
    setCapturedByHand(true);
    if (active !== CAPTURE_STEP) scrollToStep(scope.current, CAPTURE_STEP);
  }

  const chapterIndex = CHAPTERS.findIndex((chapter) => chapter.id === step.chapter);

  return (
    <div className={`wk-story${live ? " is-live" : ""}`} ref={scope}>
      <div className="wk-story__stage">
        <div className="wk-stage-card">
          <div className="wk-stage-card__head">
            <ol className="wk-chapters" aria-hidden="true">
              {CHAPTERS.map((chapter, index) => (
                <li key={chapter.id} className={index === chapterIndex ? "is-current" : undefined}>
                  {chapter.title}
                </li>
              ))}
            </ol>
            <button
              type="button"
              className="wk-replay"
              onClick={() => setReplays((count) => count + 1)}
              aria-label="Replay this step's drawing"
            >
              Replay
            </button>
          </div>
          <StoryStage scene={step.scene} captured={captured} byDesign={props.byDesign} />
          <p className="wk-stage-card__step" aria-hidden="true">
            {active + 1} / {STORY_STEPS.length} · {step.title}
          </p>
        </div>
      </div>

      <div className="wk-story__text">
        {CHAPTERS.map((chapter) => (
          <section
            key={chapter.id}
            className="wk-chapter"
            aria-labelledby={`chapter-${chapter.id}`}
          >
            <h2 id={`chapter-${chapter.id}`} className="wk-chapter__title">
              <span>{chapter.label}</span> {chapter.title}
            </h2>
            <ol className="wk-story__steps">
              {STORY_STEPS.filter((item) => item.chapter === chapter.id).map((item) => {
                const index = STORY_STEPS.indexOf(item);
                return (
                  <li
                    key={item.scene}
                    className={`wk-sstep${index === active ? " is-active" : ""}`}
                    data-step
                  >
                    <h3>{item.title}</h3>
                    {item.body.map((sentence) => (
                      <p key={sentence}>{sentence}</p>
                    ))}
                    {item.scene === "s9" ? (
                      <CaptureControls
                        mode={mode}
                        captured={captured}
                        onMode={chooseMode}
                        onCapture={capture}
                        onThisAccount={props.onThisAccount}
                      />
                    ) : null}
                    {item.scene === "s10" ? (
                      <p>
                        Among the methods this playground offers, these have no separate capture:{" "}
                        <strong>{listInWords(props.byDesign)}</strong>. With MB WAY, for example,
                        the shopper approves the payment in the MB WAY app on their phone.
                      </p>
                    ) : null}
                    {item.scene === "s12" ? (
                      <p className="wk-sstep__links">
                        <a className="button button--primary" href="/sessions">
                          Open Sessions
                        </a>
                        <a className="button button--secondary" href="/back-office">
                          Open the Back Office
                        </a>
                        <a
                          href="https://docs.adyen.com/online-payments/capture"
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Capture, in Adyen's docs
                        </a>
                      </p>
                    ) : null}
                    <p className="wk-drawing-note">
                      <span>In the drawing:</span> {item.drawing}
                    </p>
                  </li>
                );
              })}
            </ol>
          </section>
        ))}
      </div>
    </div>
  );
}

function CaptureControls(props: {
  mode: CaptureMode;
  captured: boolean;
  onMode: (mode: CaptureMode) => void;
  onCapture: () => void;
  onThisAccount: string[];
}) {
  return (
    <div className="wk-capture">
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset brings its own border, padding and min-width into the segmented control. */}
      <div className="segmented-control" role="group" aria-label="Capture setting">
        <button
          type="button"
          aria-pressed={props.mode === "immediate"}
          onClick={() => props.onMode("immediate")}
        >
          Immediate
        </button>
        <button
          type="button"
          aria-pressed={props.mode === "manual"}
          onClick={() => props.onMode("manual")}
        >
          Manual
        </button>
      </div>
      <div className="wk-capture__row">
        {props.mode === "manual" ? (
          <button
            type="button"
            className="button button--primary"
            onClick={props.onCapture}
            disabled={props.captured}
          >
            {props.captured ? "Captured" : "Capture €42.00"}
          </button>
        ) : null}
        <span className="wk-capture__or">or keep scrolling</span>
      </div>
      <p className="wk-capture__status" aria-live="polite">
        {props.mode === "immediate"
          ? "Immediate: Adyen captured the €42.00 as soon as it was authorised."
          : props.captured
            ? "Captured: the €42.00 is on its way to your account, and the CAPTURE webhook confirms it."
            : "Manual: the €42.00 stays reserved until you capture it."}
      </p>
      {props.onThisAccount.length ? (
        <p>
          On this playground's TEST account, {listInWords(props.onThisAccount)}{" "}
          {props.onThisAccount.length === 1 ? "is" : "are"} captured at once. Cards and the other
          methods that allow it wait for a manual capture in the Back Office.
        </p>
      ) : null}
    </div>
  );
}
