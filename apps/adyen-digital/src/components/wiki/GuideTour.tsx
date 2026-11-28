"use client";
// Spec: knowledge/components/adyen-digital.md
// The guide (ADR-025): the steps beside a drawing of the Sessions workbench. The step crossing the
// reading line lights its part of the drawing. The drawing is decorative (aria-hidden): every step
// says in words what it points at, and with reduced motion the region still lights, without motion.
import { useRef } from "react";
import { GUIDE_STEPS } from "./guide";
import { gsap, MOTION_OK, useGSAP } from "./gsap";
import { scrollToStep, useActiveStep } from "./useActiveStep";

export function GuideTour() {
  const scope = useRef<HTMLDivElement>(null);
  const active = useActiveStep(scope);
  const step = GUIDE_STEPS[active] ?? GUIDE_STEPS[0];
  const first = useRef(true);

  useGSAP(
    () => {
      // The page loads on step one already lit; motion only answers a change the reader made.
      if (first.current) {
        first.current = false;
        return;
      }
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        const lit = gsap.utils.toArray<HTMLElement>(
          `[data-region~="${step.region}"]`,
          scope.current,
        );
        gsap.fromTo(
          lit,
          { scale: 0.96 },
          { scale: 1, duration: 0.5, ease: "back.out(2.4)", stagger: 0.05 },
        );
        const rows = gsap.utils.toArray<HTMLElement>(
          `.wk-row[data-kind="${step.region}"]`,
          scope.current,
        );
        if (rows.length) {
          gsap.fromTo(
            rows,
            { opacity: 0, x: 10 },
            { opacity: 1, x: 0, duration: 0.35, ease: "power2.out", stagger: 0.09 },
          );
        }
      });
      return () => mm.revert();
    },
    { scope, dependencies: [step.region], revertOnUpdate: true },
  );

  return (
    <div className="wk-tour" ref={scope}>
      <div className="wk-tour__stage">
        <WorkbenchDrawing region={step.region} />
        <nav className="wk-dots" aria-label="Guide steps">
          {GUIDE_STEPS.map((item, index) => (
            <a
              key={item.id}
              href={`#${item.id}`}
              aria-current={index === active ? "step" : undefined}
              onClick={(event) => {
                event.preventDefault();
                scrollToStep(scope.current, index);
                history.replaceState(null, "", `#${item.id}`);
              }}
            >
              <span className="sr-only">
                Step {index + 1}: {item.title}
              </span>
            </a>
          ))}
        </nav>
      </div>
      <ol className="wk-tour__steps">
        {GUIDE_STEPS.map((item, index) => (
          <li
            key={item.id}
            id={item.id}
            className={`wk-step${index === active ? " is-active" : ""}`}
            data-step
          >
            <span className="wk-step__num" aria-hidden="true">
              {String(index + 1).padStart(2, "0")}
            </span>
            <h2>{item.title}</h2>
            {item.body.map((sentence) => (
              <p key={sentence}>{sentence}</p>
            ))}
            <a
              className="wk-step__link"
              href={item.link.href}
              {...(item.link.href.startsWith("http")
                ? { target: "_blank", rel: "noopener noreferrer" }
                : {})}
            >
              {item.link.label}
              <span aria-hidden="true">→</span>
            </a>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** A small, faithful drawing of the Sessions workbench; `data-region` ties each part to a step. */
function WorkbenchDrawing(props: { region: string }) {
  return (
    <div className="wk-stage">
      <div className="wk-mock" data-active={props.region} aria-hidden="true">
        <div className="wk-mock__chrome">
          <span />
          <span />
          <span />
          <em>digital.payments-playground.com/sessions</em>
        </div>
        <div className="wk-mock__top">
          <strong>Digital Checkout</strong>
          <span>Home</span>
          <span>Back Office</span>
          <span className="wk-mock__gear" data-region="settings">
            Settings
          </span>
        </div>
        <div className="wk-mock__bar">
          <span className="wk-mock__flow" data-region="flow">
            <i /> Sessions Flow
          </span>
          <span className="wk-mock__chip" data-region="scenario">
            FR · France · €42.00 · Drop-in
          </span>
          <span className="wk-mock__pill" data-region="pay">
            Test cards
          </span>
          <span className="wk-mock__pill is-on">Inspector</span>
        </div>
        <div className="wk-mock__body">
          <div className="wk-mock__checkout">
            <div className="wk-mock__form" data-region="pay">
              <b>Cards</b>
              <span className="wk-mock__field">4111 1111 4111 1111</span>
              <span className="wk-mock__split">
                <span className="wk-mock__field">03/30</span>
                <span className="wk-mock__field">737</span>
              </span>
              <span className="wk-mock__pay">Pay €42.00</span>
            </div>
            <div className="wk-mock__result" data-region="result">
              <span className="wk-mock__tick">✓</span>
              <b>Authorised</b>
              <span>€42.00 · resultCode Authorised</span>
              <span className="wk-mock__open">Open in Back Office</span>
            </div>
          </div>
          <div className="wk-mock__inspector">
            <div className="wk-mock__ihead">
              <b>Inspector</b>
              <span className="wk-mock__live">Live</span>
            </div>
            <div className="wk-mock__progress">
              <span className="is-done">Checkout ready</span>
              <span className="is-done">Submitted</span>
              <span className="is-done">Result</span>
              <span className="is-done" data-region="webhook">
                Webhook
              </span>
            </div>
            <div className="wk-mock__filters">
              <span className="is-on">All</span>
              <span data-region="sdk">Adyen Web</span>
              <span data-region="api">API</span>
              <span data-region="webhook">Webhooks</span>
            </div>
            <div className="wk-row" data-kind="api">
              <i />
              <code>POST /sessions</code>
              <small>201 · 312 ms</small>
            </div>
            <div className="wk-row" data-kind="sdk">
              <i />
              <code>onChange</code>
              <small>card valid</small>
            </div>
            <div className="wk-row" data-kind="sdk">
              <i />
              <code>beforeSubmit</code>
              <small>scheme</small>
            </div>
            <div className="wk-row" data-kind="sdk">
              <i />
              <code>onPaymentCompleted</code>
              <small>Authorised</small>
            </div>
            <div className="wk-row" data-kind="webhook">
              <i />
              <code>AUTHORISATION</code>
              <small>HMAC valid</small>
            </div>
            <div className="wk-mock__curl" data-region="api">
              Copy cURL
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
