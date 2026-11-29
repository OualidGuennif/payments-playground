"use client";
// Spec: knowledge/components/adyen-digital.md
// The ten tips, scrolled (ADR-027): the story's reading line without its drawing. A sticky rail
// rolls a numeral from 01 to 10 as each tip reaches the line. The rail is decoration: every tip
// carries its own number, and the page reads in full without script or with reduced motion.
// A tip says little (owner, 2026-11-29): a title of a few lines, two short paragraphs at most.
import { useEffect, useRef, useState } from "react";
import { gsap, MOTION_OK, useGSAP } from "./gsap.ts";
import { TIPS, type Tip, type TipBlock, type TipLink, tipNumber, titleText } from "./tips.ts";
import { readingLine, useActiveStep } from "./useActiveStep.ts";

/** What rises after a tip's title, in reading order. */
const TIP_PARTS =
  ".wk-tip__num, .wk-tip__aside, .wk-tip__body > *, .wk-tip__card > .wk-tip__links li, .wk-detail, .wk-tip__also";

/** "+200 payment methods": a line that opens with a plus and a number counts up to it. */
const COUNTED = /^\+(\d+)(.*)$/;

/** Where a count starts: the smallest number as wide as its end, so the line never changes width. */
const countStart = (end: number) => 10 ** (String(end).length - 1);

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

/** One line of a title behind its own mask, so each line can rise on its own. */
function TitleLine(props: { text: string }) {
  const counted = COUNTED.exec(props.text);
  return (
    <span className="wk-tip__line">
      <span>
        {counted ? (
          <>
            +<span data-count={counted[1]}>{counted[1]}</span>
            {counted[2]}
          </>
        ) : (
          props.text
        )}
      </span>
    </span>
  );
}

/** The title, one idea per line. Its name is fixed, so a number still counting is never read out. */
function Title(props: { lines: readonly string[] }) {
  const classes = props.lines.length > 2 ? "wk-tip__title wk-tip__title--stack" : "wk-tip__title";
  return (
    <h2 className={classes} aria-label={titleText(props.lines)}>
      {props.lines.map((line) => (
        <TitleLine text={line} key={line} />
      ))}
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
  const classes = ["wk-tip", props.active ? "is-active" : "", tip.lift ? "wk-tip--lift" : ""]
    .filter(Boolean)
    .join(" ");
  return (
    <li className={classes} data-step data-lift={tip.lift} id={`tip-${number}`}>
      <div className="wk-tip__card">
        <p className="wk-tip__num">
          <span className="sr-only">Tip </span>
          {number}
        </p>
        <Title lines={tip.title} />
        {tip.aside ? <p className="wk-tip__aside">{tip.aside}</p> : null}
        <div className="wk-tip__body">
          <Blocks blocks={tip.body} />
        </div>
        {tip.more ? (
          <details className="wk-detail">
            <summary>{tip.more.label}</summary>
            <div className="wk-tip__body">
              <Blocks blocks={tip.more.body} />
            </div>
          </details>
        ) : null}
        <TipLinks links={tip.links} />
        {tip.also ? (
          <aside className="wk-tip__also">
            <p className="wk-tip__tag">{tip.also.tag}</p>
            <h3>{tip.also.title}</h3>
            <p>{tip.also.body}</p>
            <TipLinks links={tip.also.links} />
          </aside>
        ) : null}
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
      mm.add(MOTION_OK, () => {
        const fill = root.querySelector(".wk-rail__fill");
        const list = root.querySelector(".wk-tips__list");
        if (fill && list) {
          gsap.fromTo(
            fill,
            { scaleX: 0 },
            {
              scaleX: 1,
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
        }
        const counters = gsap.utils.toArray<HTMLElement>("[data-count]", root);
        for (const tip of gsap.utils.toArray<HTMLElement>(".wk-tip", root)) {
          if (tip.getBoundingClientRect().top <= window.innerHeight) continue;
          const lines = tip.querySelectorAll(".wk-tip__line > span");
          const parts = tip.querySelectorAll(TIP_PARTS);
          gsap.set(lines, { yPercent: 110 });
          gsap.set(parts, { opacity: 0, y: 22 });
          const entrance = gsap
            .timeline({
              defaults: { ease: "expo.out" },
              scrollTrigger: { trigger: tip, start: "top 84%", once: true },
            })
            .to(lines, { yPercent: 0, duration: 0.9, stagger: 0.09 })
            .to(parts, { opacity: 1, y: 0, duration: 0.8, stagger: 0.06 }, 0.15);
          for (const counter of counters.filter((entry) => tip.contains(entry))) {
            const text = counter.firstChild;
            const end = Number(counter.dataset.count);
            if (!text || !Number.isFinite(end)) continue;
            const count = { value: countStart(end) };
            text.nodeValue = String(count.value);
            entrance.to(
              count,
              {
                value: end,
                duration: 0.9,
                ease: "power2.out",
                snap: { value: 1 },
                onUpdate: () => {
                  text.nodeValue = String(count.value);
                },
              },
              0.25,
            );
          }
        }
        // A revert puts transforms back; a number is text, so it is put back here.
        return () => {
          for (const counter of counters) {
            if (counter.firstChild) counter.firstChild.nodeValue = counter.dataset.count ?? "";
          }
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
          <span className="wk-rail__of">/ {TIPS.length}</span>
        </p>
        <p className="wk-rail__line">
          <span className="wk-rail__fill" />
        </p>
        <p className="wk-rail__name">Implementation Journey</p>
      </div>
      <ol className="wk-tips__list">
        {TIPS.map((tip, index) => (
          <TipItem tip={tip} index={index} active={index === active} key={tip.id} />
        ))}
      </ol>
    </div>
  );
}
