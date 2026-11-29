"use client";
// Spec: knowledge/components/adyen-digital.md
// What follows the ten tips (ADR-027): the owner's signed note, then the bonus, the two request
// bodies this playground sends. The bodies come from the server as text; this module never
// imports the builders, so nothing of the server reaches the browser bundle.
import { useRef } from "react";
import { TipLinks } from "./JourneyTips.tsx";
import { OWNER_NOTE, SECURITY_WATCH } from "./tips.ts";
import { useReveal } from "./useReveal.ts";

function Payload(props: { flow: string; call: string; body: string }) {
  return (
    <figure className="wk-payload wk-rise-in">
      <figcaption>
        <span>{props.flow}</span>
        <code>{props.call}</code>
      </figcaption>
      <pre>
        <code>{props.body}</code>
      </pre>
    </figure>
  );
}

export function TipsExtras(props: { session: string; payment: string }) {
  const scope = useRef<HTMLDivElement>(null);
  useReveal(scope, ".wk-rise-in");
  return (
    <div className="wk-extras" ref={scope}>
      <figure className="wk-note wk-rise-in">
        <blockquote>
          <h2 className="wk-note__title">{OWNER_NOTE.title}</h2>
          {OWNER_NOTE.body.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
          <TipLinks links={OWNER_NOTE.links} />
          <h3 className="wk-note__watch">My weekly security watch</h3>
          <TipLinks links={SECURITY_WATCH} className="wk-note__sources" />
        </blockquote>
        <figcaption className="wk-note__signature">{OWNER_NOTE.signature}</figcaption>
      </figure>

      <section className="wk-bonus" aria-labelledby="wk-bonus-title">
        <p className="wk-bonus__tag wk-rise-in">Bonus</p>
        <h2 className="wk-bonus__title wk-rise-in" id="wk-bonus-title">
          You made it this far: you deserve the bonus 🙂
        </h2>
        <p className="wk-bonus__lead wk-rise-in">
          The state-of-the-art payload, to lift your authorisation rate and to help banks and
          schemes score your merchant ID. Both bodies are what this playground sends, built by its
          own code. The values in capitals are yours to fill.
        </p>
        <div className="wk-bonus__grid">
          <Payload flow="Sessions flow" call="POST /sessions" body={props.session} />
          <Payload flow="Advanced flow" call="POST /payments" body={props.payment} />
        </div>
        <p className="wk-bonus__ota wk-rise-in">
          <strong>An OTA, or any merchant who takes reservations?</strong> Add{" "}
          <code>deliverAt</code>: the date and time the purchase is delivered, which for you is the
          stay, the flight or the booking. For you it is mandatory. This playground sells goods, so
          it leaves the field out.
          <code className="wk-bonus__field">"deliverAt": "2027-07-14T15:00:00+02:00"</code>
        </p>
      </section>
    </div>
  );
}
