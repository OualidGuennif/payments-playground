"use client";
// Spec: knowledge/components/adyen-digital.md
// Where the guide sends the reader once the demo has run (ADR-025): each place a name and one
// line, on one grid. The rows rise as they scroll into view.
import { useRef } from "react";
import { GUIDE_NEXT } from "./demo.ts";
import { useReveal } from "./useReveal.ts";

export function GuideNext() {
  const scope = useRef<HTMLElement>(null);
  useReveal(scope, ".wk-more__row");
  return (
    <section className="wk-more" aria-labelledby="wk-more-title" ref={scope}>
      <h2 id="wk-more-title" className="wk-more__title">
        Where to go next
      </h2>
      <ul className="wk-more__list">
        {GUIDE_NEXT.map((item) => {
          const external = item.href.startsWith("http");
          return (
            <li key={item.id} className="wk-more__row">
              <h3 className="wk-more__name">
                <a
                  className="wk-more__go"
                  href={item.href}
                  {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                >
                  {item.title}
                  {external ? (
                    <span className="sr-only"> ({new URL(item.href).hostname}, new tab)</span>
                  ) : null}
                </a>
              </h3>
              <p className="wk-more__body">{item.body}</p>
              <span className="wk-more__arrow" aria-hidden="true">
                {external ? "↗" : "→"}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
