"use client";
// Spec: knowledge/components/adyen-digital.md
// What follows the ten tips (ADR-027): the owner's note, then the bonus, the two request bodies
// this playground sends. The note is plain text with no card: his words on agents as a quote,
// his name after them, then security, its links behind a disclosure (owner, 2026-11-29).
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
      <section className="wk-note" aria-labelledby="wk-note-title">
        <h2 className="wk-note__title wk-rise-in" id="wk-note-title">
          {OWNER_NOTE.title}
        </h2>
        <figure className="wk-note__quote wk-rise-in">
          <blockquote>
            <p>“{OWNER_NOTE.quote}”</p>
          </blockquote>{" "}
          <figcaption className="wk-note__by">{OWNER_NOTE.signature}</figcaption>
        </figure>
        <TipLinks links={[OWNER_NOTE.examples]} className="wk-tip__links wk-rise-in" />
        <div className="wk-note__security">
          <p className="wk-rise-in">{OWNER_NOTE.security}</p>
          <details className="wk-detail wk-rise-in">
            <summary>{OWNER_NOTE.beyond.label}</summary>
            <TipLinks links={OWNER_NOTE.beyond.links} />
            <TipLinks links={SECURITY_WATCH} className="wk-note__sources" />
          </details>
        </div>
      </section>

      <section className="wk-bonus" aria-labelledby="wk-bonus-title">
        <h2 className="wk-bonus__title wk-rise-in" id="wk-bonus-title">
          You made it this far!
        </h2>
        <p className="wk-bonus__lead wk-rise-in">
          Take a look at the state-of-the-art payload. It lifts your authorisation rate as high as
          it will go and, where 3DS is enforced, improves your frictionless and authentication
          success rates.
        </p>
        <div className="wk-bonus__bodies">
          <Payload flow="Sessions flow" call="POST /sessions" body={props.session} />
          <Payload flow="Advanced flow" call="POST /payments" body={props.payment} />
        </div>
        <p className="wk-bonus__ota wk-rise-in">
          <strong>An OTA, or any merchant who takes reservations?</strong> Add{" "}
          <code>deliverAt</code>, the date and time of the stay, the flight or the booking
          (mandatory for scheme compliance).
          <code className="wk-bonus__field">"deliverAt": "2027-07-14T15:00:00+02:00"</code>
        </p>
      </section>
    </div>
  );
}
