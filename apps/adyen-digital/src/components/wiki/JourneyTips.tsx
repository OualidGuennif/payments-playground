"use client";
// Spec: knowledge/components/adyen-digital.md
// The ten tips, scrolled (ADR-027): the story's reading line without its drawing. A sticky rail
// rolls a numeral from 01 to 10 as each tip reaches the line, beside a line that fills with the
// scroll: upright next to the numeral, lying flat in a phone's bar. The rail is decoration: a tip
// shows only its text (owner, 2026-11-29) and says its number to a screen reader, and the page
// reads in full without script or with reduced motion.
// A tip says little (owner, 2026-11-29): a title, and under it only what the title cannot say.
import { useEffect, useRef, useState } from "react";
import { GapSign } from "./GapSign.tsx";
import { gsap, MOTION_OK, ScrollTrigger, useGSAP } from "../../lib/gsap.ts";
import { Sage } from "./Sage.tsx";
import { TIPS, type Tip, type TipBlock, type TipLink, tipNumber, titleText } from "./tips.ts";
import { readingLine, useActiveStep } from "./useActiveStep.ts";

/** What rises after a tip's title, in reading order. */
const TIP_PARTS =
  ".wk-tip__mark, .wk-flip__pause, .wk-tip__aside, .wk-tip__body > *, .wk-tip__card > .wk-tip__links li, .wk-detail";

export function TipLinks(props: { links: readonly TipLink[]; className?: string }) {
  return (
    <ul className={props.className ?? "wk-tip__links"}>
      {props.links.map((link) => (
        <li key={link.href}>
          <a href={link.href} target="_blank" rel="noopener noreferrer">
            {link.label}
            <span aria-hidden="true">↗</span>
            <span className="sr-only"> ({new URL(link.href).hostname}, new tab)</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

function Block(props: { block: TipBlock }) {
  const { block } = props;
  if (typeof block === "string") return <p>{block}</p>;
  if ("code" in block) {
    return (
      <figure className="wk-snippet">
        <figcaption>{block.label}</figcaption>
        <pre>
          <code>{block.code.join("\n")}</code>
        </pre>
      </figure>
    );
  }
  if ("regions" in block) {
    return (
      <dl className="wk-regions">
        {block.regions.map((region) => (
          <div key={region.code}>
            <dt>{region.code}</dt>
            <dd>{region.name}</dd>
          </div>
        ))}
      </dl>
    );
  }
  const { table } = block;
  return (
    <table className="wk-hosts">
      <caption>{table.caption}</caption>
      <thead>
        <tr>
          <th scope="col">{table.head[0]}</th>
          <th scope="col">{table.head[1]}</th>
        </tr>
      </thead>
      <tbody>
        {table.rows.map(([name, host]) => (
          <tr key={name}>
            <th scope="row">{name}</th>
            <td>
              <code>{host}</code>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Several ideas in one line's room: each flips to the next, in CSS (wiki-tips.css). The loop
 *  never ends, so it has a pause button. Without script or with reduced motion the lines stay a
 *  list and the button is not shown. The name is fixed: a screen reader hears all of them once. */
function FlipTitle(props: { lines: readonly string[] }) {
  const [paused, setPaused] = useState(false);
  // Between two lines the title is empty for a moment, and a pause there would keep it empty.
  // So the reader's pause is held back until a line is fully shown, 0.8 s later at most.
  const [atRest, setAtRest] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!paused) return;
    let frame = 0;
    const settle = () => {
      const lines = title.current?.querySelectorAll(".wk-flip__line") ?? [];
      if (Array.from(lines).some((line) => getComputedStyle(line).opacity === "1")) setAtRest(true);
      else frame = requestAnimationFrame(settle);
    };
    settle();
    return () => cancelAnimationFrame(frame);
  }, [paused]);
  return (
    <>
      <h2
        ref={title}
        className="wk-tip__title wk-tip__title--flip"
        aria-label={titleText(props.lines)}
        data-paused={paused && atRest ? "" : undefined}
      >
        <span className="wk-tip__line">
          <span className="wk-flip">
            {props.lines.map((line) => (
              <span className="wk-flip__line" key={line}>
                {line}
              </span>
            ))}
          </span>
        </span>
      </h2>
      <button
        type="button"
        className="wk-flip__pause"
        aria-pressed={paused}
        aria-label="Pause the title"
        onClick={() => {
          setAtRest(false);
          setPaused((value) => !value);
        }}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          {paused ? (
            <path d="M8.5 5.5v13l10.5-6.5z" />
          ) : (
            <path d="M7 5.5h3.4v13H7zm6.6 0H17v13h-3.4z" />
          )}
        </svg>
      </button>
    </>
  );
}

/** A title written the way an agent writes (owner, 2026-11-29): a prompt, then one character
 *  at a time with a caret behind the last. The markup holds the whole title; the script hides
 *  its characters and writes them when the title comes into view (`write`, below). */
function TypedTitle(props: { text: string }) {
  return (
    <h2 className="wk-tip__title wk-type" aria-label={props.text}>
      <span aria-hidden="true">
        <span className="wk-type__prompt">&gt; </span>
        {[...props.text].map((char, position) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a character has no id of its own
          <span className="wk-type__char" key={position}>
            {char}
          </span>
        ))}
      </span>
    </h2>
  );
}

/** Writes a typed title: a tween that shows its characters in turn, and what undoes it. The run
 *  ends with the title, and the caret blinks three times in CSS, then stays. */
function write(title: HTMLElement) {
  const chars = Array.from(title.querySelectorAll(".wk-type__char"));
  const pen = { at: 0 };
  let written = 0;
  title.classList.add("is-writing");
  const tween = gsap.to(pen, {
    at: chars.length,
    duration: chars.length * 0.055,
    ease: "none",
    onUpdate: () => {
      const reached = Math.min(chars.length, Math.ceil(pen.at));
      while (written < reached) {
        chars[written - 1]?.classList.remove("is-caret");
        chars[written]?.classList.add("is-written", "is-caret");
        written += 1;
      }
    },
  });
  const undo = () => {
    title.classList.remove("is-writing");
    for (const char of chars) char.classList.remove("is-written", "is-caret");
  };
  return { tween, undo };
}

/** The title behind a mask, so it can rise into place. */
function Title(props: { lines: readonly string[] }) {
  if (props.lines.length > 1) return <FlipTitle lines={props.lines} />;
  return (
    <h2 className="wk-tip__title">
      <span className="wk-tip__line">
        <span>{props.lines[0]}</span>
      </span>
    </h2>
  );
}

function Blocks(props: { blocks: readonly TipBlock[] }) {
  return props.blocks.map((block, position) => (
    // The blocks of a tip are fixed data in a fixed order.
    // biome-ignore lint/suspicious/noArrayIndexKey: a paragraph has no id of its own
    <Block block={block} key={position} />
  ));
}

function TipItem(props: { tip: Tip; index: number; active: boolean }) {
  const { tip, index } = props;
  const number = tipNumber(index);
  const classes = [
    "wk-tip",
    props.active ? "is-active" : "",
    tip.lift ? "wk-tip--lift" : "",
    tip.look ? `wk-tip--${tip.look}` : "",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <li className={classes} data-step data-lift={tip.lift} id={`tip-${number}`}>
      <div className="wk-tip__card">
        {tip.mark ? (
          <span className={`wk-tip__mark wk-tip__mark--${tip.mark}`}>
            {tip.mark === "gap" ? <GapSign /> : <Sage />}
          </span>
        ) : null}
        <p className="sr-only">Tip {number}</p>
        {tip.look === "terminal" ? (
          <TypedTitle text={titleText(tip.title)} />
        ) : (
          <Title lines={tip.title} />
        )}
        {tip.aside ? <p className="wk-tip__aside">{tip.aside}</p> : null}
        {tip.body.length > 0 ? (
          <div className="wk-tip__body">
            <Blocks blocks={tip.body} />
          </div>
        ) : null}
        {tip.more ? (
          <details className="wk-detail">
            <summary>{tip.more.label}</summary>
            <div className="wk-tip__body">
              <Blocks blocks={tip.more.body} />
            </div>
          </details>
        ) : null}
        <TipLinks links={tip.links} />
      </div>
      {tip.lift ? <span className="wk-tip__shadow" aria-hidden="true" /> : null}
    </li>
  );
}

export function JourneyTips() {
  const scope = useRef<HTMLDivElement>(null);
  const active = useActiveStep(scope);
  const [live, setLive] = useState(false);

  // Until this runs every title keeps its full ink: without scripts no tip is "the one being
  // read", so none may look set aside.
  useEffect(() => setLive(true), []);

  // Entrances, once, for the tips still below the window, and the line that fills with the scroll.
  useGSAP(
    () => {
      const root = scope.current;
      if (!root) return;
      const mm = gsap.matchMedia();
      // The line fills along its own length: down beside the numeral, across in a phone's bar.
      const fillAlong = (axis: "scaleX" | "scaleY") => () => {
        const fill = root.querySelector(".wk-rail__fill");
        const list = root.querySelector(".wk-tips__list");
        if (!fill || !list) return;
        gsap.fromTo(
          fill,
          { [axis]: 0 },
          {
            [axis]: 1,
            ease: "none",
            scrollTrigger: {
              trigger: list,
              start: () => `top ${readingLine()}`,
              end: () => `bottom ${readingLine()}`,
              scrub: 0.4,
              invalidateOnRefresh: true,
            },
          },
        );
      };
      mm.add(`${MOTION_OK} and (min-width: 900px)`, fillAlong("scaleY"));
      mm.add(`${MOTION_OK} and (max-width: 899px)`, fillAlong("scaleX"));
      // A phone's bar is clear until it pins, then glass: whatever the motion setting, since it is
      // what keeps the numeral readable over the tips. The bar is the first row of `root`, the
      // trigger, so it pins when root's top reaches the window's.
      mm.add("(max-width: 899px)", () => {
        const rail = root.querySelector(".wk-rail");
        if (!rail) return;
        ScrollTrigger.create({
          trigger: root,
          start: "top top",
          end: "bottom top",
          toggleClass: { targets: rail, className: "is-stuck" },
        });
      });
      mm.add(MOTION_OK, () => {
        const undone: (() => void)[] = [];
        for (const tip of gsap.utils.toArray<HTMLElement>(".wk-tip", root)) {
          if (tip.getBoundingClientRect().top <= window.innerHeight) continue;
          const lines = tip.querySelectorAll(".wk-tip__line > span");
          const parts = tip.querySelectorAll(TIP_PARTS);
          const typed = tip.querySelector<HTMLElement>(".wk-type");
          gsap.set(parts, { opacity: 0, y: 22 });
          const rise = { opacity: 1, y: 0, duration: 0.8, stagger: 0.06 };
          if (typed) {
            // Written once the title itself is in view, then the rest of the card comes up.
            const { tween, undo } = write(typed);
            undone.push(undo);
            gsap
              .timeline({
                defaults: { ease: "expo.out" },
                scrollTrigger: { trigger: typed, start: "top 80%", once: true },
              })
              .add(tween)
              .to(parts, rise, ">-0.2");
            continue;
          }
          // After the typed branch: a typed title has no masked line, and GSAP warns in the
          // console when it is handed an empty list.
          gsap.set(lines, { yPercent: 110 });
          gsap
            .timeline({
              defaults: { ease: "expo.out" },
              scrollTrigger: { trigger: tip, start: "top 84%", once: true },
            })
            .to(lines, { yPercent: 0, duration: 0.9, stagger: 0.09 })
            .to(parts, rise, 0.15);
        }
        return () => {
          for (const undo of undone) undo();
        };
      });
      return () => mm.revert();
    },
    { scope },
  );

  // The tip that levitates rises and settles three times when it becomes the one being read.
  // The run ends by itself, well under five seconds. The tip that rises does so once, in CSS.
  useGSAP(
    () => {
      const root = scope.current;
      if (!root) return;
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        const tip = root.querySelector<HTMLElement>('.wk-tip[data-lift="levitates"].is-active');
        const card = tip?.querySelector(".wk-tip__card");
        const shadow = tip?.querySelector(".wk-tip__shadow");
        if (!card || !shadow) return;
        const float = { duration: 0.78, ease: "sine.inOut", yoyo: true, repeat: 5 };
        gsap.to(card, { y: -16, ...float });
        gsap.to(shadow, { scaleX: 0.86, opacity: 0.45, ...float });
      });
      return () => mm.revert();
    },
    { scope, dependencies: [active], revertOnUpdate: true },
  );

  return (
    <div className={`wk-tips${live ? " is-live" : ""}`} data-active={active} ref={scope}>
      <div className="wk-rail" aria-hidden="true">
        <p className="wk-rail__count">
          <span className="wk-rail__reel">
            <span className="wk-rail__strip">
              {TIPS.map((tip, index) => (
                <span key={tip.id}>{tipNumber(index)}</span>
              ))}
            </span>
          </span>
        </p>
        <p className="wk-rail__line">
          <span className="wk-rail__fill" />
        </p>
      </div>
      <ol className="wk-tips__list">
        {TIPS.map((tip, index) => (
          <TipItem tip={tip} index={index} active={index === active} key={tip.id} />
        ))}
      </ol>
    </div>
  );
}
