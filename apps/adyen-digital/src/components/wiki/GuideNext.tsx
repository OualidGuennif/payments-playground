"use client";
// Spec: knowledge/components/adyen-digital.md
// Where the guide sends the reader once the demo has run (ADR-025): the full workbench, in five
// rows that rise as they scroll into view.
import { useRef } from "react";
import { GUIDE_NEXT } from "./demo.ts";
import { useReveal } from "./useReveal.ts";

export function GuideNext() {
  const scope = useRef<HTMLElement>(null);
  useReveal(scope, ".wk-more__row");
  return (
    <section className="wk-more" aria-labelledby="wk-more-title" ref={scope}>
      <div className="wk-more__intro">
        <p className="eyebrow">After the demo</p>
        <h2 id="wk-more-title" className="wk-more__title">
          The same tools, at full size
        </h2>
        <p className="wk-more__lede">
          The demo fixed one scenario. The workbench lets you change all of it and follow each order
          to its end.
        </p>
      </div>
      <ol className="wk-more__list">
        {GUIDE_NEXT.map((item, index) => {
          const external = item.href.startsWith("http");
          return (
            <li key={item.id} className="wk-more__row">
              <span className="wk-more__num" aria-hidden="true">
                {String(index + 1).padStart(2, "0")}
              </span>
              <div className="wk-more__text">
                <h3 className="wk-more__name">{item.title}</h3>
                <p className="wk-more__body">{item.body}</p>
                <a
                  className="wk-more__go"
                  href={item.href}
                  {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                >
                  {item.label}
                  <span aria-hidden="true">{external ? "↗" : "→"}</span>
                </a>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
