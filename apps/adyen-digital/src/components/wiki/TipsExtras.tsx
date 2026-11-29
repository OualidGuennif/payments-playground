"use client";
// Spec: knowledge/components/adyen-digital.md
// What follows the ten tips (ADR-027): the owner's signed note, then the bonus, the two request
// bodies this playground sends. The note is plain text, a letter and no card (owner, 2026-11-29).
// A body opens when the reader asks for it. The bodies come from the server as text; this module
// never imports the builders, so nothing of the server reaches the browser bundle.
import { useRef } from "react";
import { TipLinks } from "./JourneyTips.tsx";
import { OWNER_NOTE, SECURITY_WATCH } from "./tips.ts";
import { useReveal } from "./useReveal.ts";

function Payload(props: { flow: string; call: string; body: string }) {
  return (
    <details className="wk-payload wk-rise-in">
      <summary>
        <span>{props.flow}</span>
        <code>{props.call}</code>
      </summary>
      <pre>
        <code>{props.body}</code>
      </pre>
    </details>
  );
}

export function TipsExtras(props: { session: string; payment: string }) {
  const scope = useRef<HTMLDivElement>(null);
  useReveal(scope, ".wk-rise-in");
  return (
    <div className="wk-extras" ref={scope}>
      <figure className="wk-note">
        <blockquote>
          <h2 className="wk-note__title wk-rise-in">{OWNER_NOTE.title}</h2>
          {OWNER_NOTE.body.map((paragraph) => (
            <p className="wk-rise-in" key={paragraph}>
              {paragraph}
            </p>
          ))}
          <TipLinks links={OWNER_NOTE.links} className="wk-tip__links wk-rise-in" />
          <h3 className="wk-note__watch wk-rise-in">{OWNER_NOTE.watch}</h3>
          <TipLinks links={SECURITY_WATCH} className="wk-note__sources wk-rise-in" />
        </blockquote>
        <figcaption className="wk-note__signature wk-rise-in">{OWNER_NOTE.signature}</figcaption>
      </figure>

      <section className="wk-bonus" aria-labelledby="wk-bonus-title">
        <p className="wk-bonus__tag wk-rise-in">Bonus</p>
        <h2 className="wk-bonus__title wk-rise-in" id="wk-bonus-title">
          You made it this far: you deserve the bonus 🙂
        </h2>
        <p className="wk-bonus__lead wk-rise-in">
          The state-of-the-art payload: it lifts your authorisation rate and helps banks and schemes
          score your merchant ID. The values in capitals are yours to fill.
        </p>
        <div className="wk-bonus__bodies">
          <Payload flow="Sessions flow" call="POST /sessions" body={props.session} />
          <Payload flow="Advanced flow" call="POST /payments" body={props.payment} />
        </div>
        <p className="wk-bonus__ota wk-rise-in">
          <strong>An OTA, or any merchant who takes reservations?</strong> Add{" "}
          <code>deliverAt</code>, the date and time of the stay, the flight or the booking. For you
          it is mandatory.
          <code className="wk-bonus__field">"deliverAt": "2027-07-14T15:00:00+02:00"</code>
        </p>
      </section>
    </div>
  );
}
