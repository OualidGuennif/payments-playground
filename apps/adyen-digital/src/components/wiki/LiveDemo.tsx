"use client";
// Spec: knowledge/components/adyen-digital.md
// The guide (ADR-025): one real TEST Sessions payment, run by the reader. A coach names each step
// and ticks it when its real event arrives; the checkout and the inspector beside it are the
// workbench's own. The session, its callbacks and its renewal follow FlowWorkbench.tsx, narrowed
// to one scenario: France, EUR 42.00, Drop-in, cards only.
import type { Core } from "@adyen/adyen-web";
import { unwrap } from "@suite/ui/client.ts";
import { TEST_CARDS } from "@suite/ui/testData.ts";
import { currentTheme, THEME_CHANGE_EVENT } from "@suite/ui/theme.ts";
import { useCopy } from "@suite/ui/useCopy.ts";
import { useEffect, useRef, useState } from "react";
import { api, field, type MountedComponent, type PaymentOutcome } from "../../checkout/client.ts";
import {
  type Bootstrap,
  closesSession,
  expiredSession,
  recordSafe,
  SESSION_REFUSAL_LIMIT,
} from "../../checkout/flow-helpers.ts";
import { countsAsRefusal, RenewalRefused, retryModeFor } from "../../checkout/session-renewal.ts";
import {
  createSession,
  type NewSession,
  renewSession,
  sessionExpiry,
} from "../../checkout/sessions.ts";
import { FlowInspector } from "../inspector/FlowInspector.tsx";
import type { TimelineEntry } from "../inspector/Timeline.tsx";
import { useTimelinePolling } from "../inspector/useTimeline.ts";
import { type Renewal, ResultCard, type RetryMode } from "../workbench/ResultCard.tsx";
import {
  DEMO,
  DEMO_AMOUNT_TEXT,
  DEMO_BRAND_NAMES,
  DEMO_STEPS,
  type DemoProgress,
  type DemoStepId,
  demoProgress,
  SOURCE_LABEL,
  webhookUnreachable,
} from "./demo.ts";
import { gsap, MOTION_OK, useGSAP } from "./gsap.ts";

type DemoCheckout = typeof import("./demoCheckout.ts");
type Phase = "idle" | "starting" | "open";

const CARD = TEST_CARDS[0];
// Adyen's TEST card that always asks for a 3DS2 challenge (the workbench's Test cards lists it).
const CHALLENGE_CARD = "4917 6100 0000 0000";
const SESSION_SETTINGS = {
  integration: "dropin",
  country: DEMO.country,
  locale: DEMO.locale,
  installments: false,
  nativeThreeDS: true,
  allowedPaymentMethods: DEMO.allowedPaymentMethods,
} as const;

/** What the demo needs of the bootstrap; the page passes nothing else to the browser. */
export type DemoBootstrap = Pick<Bootstrap, "profile" | "clientKey" | "webhookUrl">;

export function LiveDemo(props: { bootstrap: DemoBootstrap }) {
  const { bootstrap } = props;
  const profile = bootstrap.profile;
  const clientKey = profile.isConfigured ? bootstrap.clientKey : null;

  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [correlationId, setCorrelationId] = useState<string | null>(null);
  const [callbacks, setCallbacks] = useState<TimelineEntry[]>([]);
  const [timeline, setTimeline] = useState<TimelineEntry[]>([]);
  const [outcome, setOutcome] = useState<PaymentOutcome | null>(null);
  const [renewal, setRenewal] = useState<Renewal | null>(null);
  const [attemptSince, setAttemptSince] = useState("");
  const [checkoutMounted, setCheckoutMounted] = useState(false);
  // Until the script runs every step shows its text; then only the current one does.
  const [live, setLive] = useState(false);

  const scope = useRef<HTMLElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const mounted = useRef<MountedComponent | null>(null);
  const checkoutRef = useRef<Core | null>(null);
  const adyenRef = useRef<DemoCheckout | null>(null);
  const correlationRef = useRef<string | null>(null);
  const runRef = useRef(0);
  const outcomeRef = useRef(false);
  const sessionExpiresAtRef = useRef<number | null>(null);
  const refusalsRef = useRef(0);
  const closedRef = useRef(false);
  const expiredRef = useRef(false);
  // A renewed session whose checkout failed to mount: the next try mounts it, the server has
  // already replaced the old one.
  const renewedRef = useRef<NewSession | null>(null);
  const inspectorBody = useRef<HTMLDivElement | null>(null);
  const followEvents = useRef(true);
  outcomeRef.current = Boolean(outcome);

  function addCallback(name: string, payload: unknown, explicitCorrelation?: string) {
    const safePayload = recordSafe(payload);
    const entry: TimelineEntry = {
      id: crypto.randomUUID(),
      kind: "frontend_callback",
      name,
      status: "received",
      occurredAt: new Date().toISOString(),
      payload: safePayload,
    };
    setCallbacks((current) => [...current, entry]);
    // The ref, not the state: Adyen Web keeps the handlers of the render that created it.
    const id = explicitCorrelation ?? correlationRef.current;
    if (!id) return;
    api(profile.id)
      .api.callbacks.post({
        correlationId: id,
        name,
        occurredAt: entry.occurredAt,
        payload: safePayload,
      })
      .then((result) => unwrap(result))
      .catch(() => undefined);
  }

  function unmountCheckout() {
    mounted.current?.unmount();
    mounted.current = null;
    host.current?.replaceChildren();
    setCheckoutMounted(false);
  }

  function mountDropin() {
    const checkout = checkoutRef.current;
    const adyen = adyenRef.current;
    if (!checkout || !adyen || !host.current) return;
    mounted.current?.unmount();
    host.current.replaceChildren();
    mounted.current = adyen.mountDemoDropin(checkout, host.current, {
      merchantAccount: profile.merchantAccount,
      theme: currentTheme(),
      addCallback,
    });
    setCheckoutMounted(true);
  }

  function finish(result: unknown) {
    setOutcome({
      resultCode: field(result, "resultCode") ?? (closesSession(result) ? "Error" : undefined),
    });
  }

  function noteClosed(answer: unknown): boolean {
    if (!closesSession(answer)) return false;
    closedRef.current = true;
    expiredRef.current = expiredSession(answer);
    return true;
  }

  async function open(adyen: DemoCheckout, data: NewSession, stale: () => boolean) {
    if (!clientKey) return;
    correlationRef.current = data.correlationId;
    setCorrelationId(data.correlationId);
    const checkout = await adyen.createDemoCheckout({
      clientKey,
      correlationId: data.correlationId,
      session: { id: data.session.id, sessionData: data.session.sessionData },
      addCallback,
      onCompleted: finish,
      onFailed: (result) => {
        if (countsAsRefusal(result)) refusalsRef.current += 1;
        noteClosed(result);
        finish(result);
      },
      onError: (cause) => {
        // onPaymentFailed reports a closed session too, with a way out; no second banner.
        if (noteClosed(cause)) return;
        setError(cause instanceof Error ? cause.message : "Adyen Web reported an error.");
      },
    });
    // A newer run owns the host now; the previous checkout stays up until then.
    if (stale() || !host.current) return;
    checkoutRef.current = checkout;
    adyenRef.current = adyen;
    sessionExpiresAtRef.current = sessionExpiry(data.session);
    refusalsRef.current = 0;
    closedRef.current = false;
    expiredRef.current = false;
    mountDropin();
    setPhase("open");
  }

  // One click, one TEST order: nothing starts on its own when the page loads.
  async function start() {
    if (!clientKey) return;
    const run = ++runRef.current;
    const stale = () => run !== runRef.current;
    setError(null);
    setOutcome(null);
    setRenewal(null);
    setCallbacks([]);
    setTimeline([]);
    setAttemptSince("");
    setCorrelationId(null);
    correlationRef.current = null;
    checkoutRef.current = null;
    renewedRef.current = null;
    followEvents.current = true;
    unmountCheckout();
    setPhase("starting");
    try {
      const [adyen, data] = await Promise.all([
        import("./demoCheckout.ts"),
        createSession({
          ...SESSION_SETTINGS,
          profileId: profile.id,
          amount: DEMO.amount.value,
          currency: DEMO.amount.currency,
        }),
      ]);
      if (stale()) return;
      await open(adyen, data, stale);
    } catch (cause) {
      if (stale()) return;
      setError(cause instanceof Error ? cause.message : "The session could not start.");
      setPhase(checkoutRef.current ? "open" : "idle");
    }
  }

  function retryMode(): RetryMode {
    const expired =
      sessionExpiresAtRef.current !== null && Date.now() >= sessionExpiresAtRef.current;
    return retryModeFor({
      flow: "sessions",
      expired: expired || expiredRef.current,
      renewalRefused: renewal?.phase === "failed" && renewal.refused,
      refusals: refusalsRef.current,
      closed: closedRef.current,
      limit: SESSION_REFUSAL_LIMIT,
    });
  }

  // After a failed payment: the same session while Adyen takes payments in it, a new session on
  // the same order when the server says so (ADR-022), a new order only once this one is over.
  function retry() {
    const mode = retryMode();
    if (mode === "renew" && correlationRef.current) {
      void renew(correlationRef.current);
      return;
    }
    if (mode !== "same" || !checkoutRef.current) {
      void start();
      return;
    }
    setOutcome(null);
    setError(null);
    setAttemptSince(new Date().toISOString());
    mountDropin();
  }

  async function renew(orderId: string) {
    const run = ++runRef.current;
    const stale = () => run !== runRef.current;
    setError(null);
    setRenewal({ phase: "waiting", refusals: null, limit: SESSION_REFUSAL_LIMIT });
    try {
      const kept = renewedRef.current?.correlationId === orderId ? renewedRef.current : null;
      const [adyen, data] = await Promise.all([
        import("./demoCheckout.ts"),
        kept ??
          renewSession(
            { ...SESSION_SETTINGS, profileId: profile.id, orderId },
            (wait) => setRenewal({ phase: "waiting", refusals: wait.refusals, limit: wait.limit }),
            stale,
          ),
      ]);
      if (!data || stale()) return;
      renewedRef.current = data;
      await open(adyen, data, stale);
      if (stale()) return;
      renewedRef.current = null;
      setRenewal(null);
      setOutcome(null);
      setAttemptSince(new Date().toISOString());
    } catch (cause) {
      if (stale()) return;
      setRenewal({
        phase: "failed",
        message: cause instanceof Error ? cause.message : "The server opened no new session.",
        refused: cause instanceof RenewalRefused,
      });
    }
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once; mountDropin is rebuilt every render and reads only refs.
  useEffect(() => {
    setLive(true);
    // Secured fields take their colours at mount only: a theme change mounts the form again.
    const remount = () => {
      if (mounted.current && !outcomeRef.current) mountDropin();
    };
    globalThis.addEventListener(THEME_CHANGE_EVENT, remount);
    return () => {
      globalThis.removeEventListener(THEME_CHANGE_EVENT, remount);
      runRef.current += 1;
      mounted.current?.unmount();
    };
  }, []);

  useTimelinePolling(correlationId ? [correlationId] : [], true, setTimeline);

  // One list, as in the workbench: callbacks as they happen, plus what the server recorded. The
  // server's copy of each callback is the same event and is left out.
  const events = [
    ...callbacks,
    ...timeline.filter((entry) => entry.kind !== "frontend_callback"),
  ].sort((left, right) => left.occurredAt.localeCompare(right.occurredAt));
  const names = new Set(events.map((entry) => entry.name));
  const progress = demoProgress(events, Boolean(correlationId), attemptSince);
  const steps: Array<[string, boolean]> = [
    [
      "Checkout ready",
      events.some((entry) => entry.kind === "api_call" && entry.name.endsWith("/sessions")),
    ],
    ["Submitted", names.has("beforeSubmit")],
    ["Result", Boolean(outcome)],
    ["Webhook", events.some((entry) => entry.kind === "webhook")],
  ];

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new event is what scrolls the list to its end.
  useEffect(() => {
    const body = inspectorBody.current;
    if (body && followEvents.current) body.scrollTop = body.scrollHeight;
  }, [events.length]);

  const doneCount = progress.done.filter(Boolean).length;
  const currentStep = DEMO_STEPS[progress.current];
  const animatedStep = useRef(progress.current);

  // Motion answers what the reader did: a step ticked, the form or the result arriving. The page
  // loads still, and the markup is each state's final state.
  useGSAP(
    () => {
      if (animatedStep.current === progress.current) return;
      animatedStep.current = progress.current;
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        const root = scope.current;
        const justDone = gsap.utils.toArray<HTMLElement>(
          `.wk-cstep[data-index="${progress.current - 1}"]`,
          root,
        );
        for (const step of justDone) {
          gsap.fromTo(
            step.querySelector(".wk-cstep__node"),
            { scale: 0.55 },
            { scale: 1, duration: 0.7, ease: "back.out(2.2)" },
          );
          gsap.fromTo(
            step.querySelector(".wk-check path"),
            { strokeDashoffset: 1 },
            { strokeDashoffset: 0, duration: 0.5, delay: 0.12, ease: "power2.out" },
          );
          gsap.fromTo(
            step.querySelector(".wk-cstep__fact"),
            { opacity: 0, x: -8 },
            { opacity: 1, x: 0, duration: 0.6, delay: 0.18, ease: "expo.out" },
          );
        }
        gsap.fromTo(
          gsap.utils.toArray<HTMLElement>(".wk-cstep.is-current .wk-cstep__body > *", root),
          { opacity: 0, y: 14 },
          { opacity: 1, y: 0, duration: 0.7, delay: 0.1, ease: "expo.out", stagger: 0.07 },
        );
        gsap.fromTo(
          gsap.utils.toArray<HTMLElement>(".wk-coach__after", root),
          { opacity: 0, y: 14 },
          { opacity: 1, y: 0, duration: 0.7, delay: 0.25, ease: "expo.out" },
        );
      });
      return () => mm.revert();
    },
    { scope, dependencies: [progress.current], revertOnUpdate: true },
  );

  const view = outcome ? "result" : phase === "idle" ? "launch" : checkoutMounted ? "form" : "wait";
  const animatedView = useRef(view);
  useGSAP(
    () => {
      if (animatedView.current === view) return;
      animatedView.current = view;
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        gsap.fromTo(
          gsap.utils.toArray<HTMLElement>("[data-enter]", scope.current),
          { opacity: 0, y: 18 },
          { opacity: 1, y: 0, duration: 0.75, ease: "expo.out", stagger: 0.08 },
        );
      });
      return () => mm.revert();
    },
    { scope, dependencies: [view], revertOnUpdate: true },
  );

  return (
    <section
      className={`wk-live${live ? " is-live" : ""}`}
      data-focus={phase === "idle" ? "checkout" : (currentStep?.focus ?? "inspector")}
      aria-labelledby="wk-live-title"
      ref={scope}
    >
      <div className="wk-coach">
        <p className="wk-coach__eyebrow">
          <span className="wk-coach__dot" aria-hidden="true" />
          Live demo · Adyen TEST
        </p>
        <h2 id="wk-live-title" className="wk-coach__title">
          One payment, every message
        </h2>
        <p className="wk-coach__count" role="status">
          {doneCount} of {DEMO_STEPS.length} steps done
        </p>
        <div className="wk-coach__bar" aria-hidden="true">
          <span data-done={doneCount} />
        </div>
        <ol className="wk-coach__steps">
          {DEMO_STEPS.map((step, index) => {
            const done = progress.done[index];
            const current = index === progress.current;
            const fact = done ? stepFact(step.id, progress) : null;
            return (
              <li
                key={step.id}
                className={`wk-cstep${done ? " is-done" : ""}${current ? " is-current" : ""}`}
                data-index={index}
                aria-current={current ? "step" : undefined}
              >
                <span className="wk-cstep__node" aria-hidden="true">
                  {done ? <Check /> : index + 1}
                </span>
                <div className="wk-cstep__main">
                  <h3 className="wk-cstep__title">
                    {step.title}
                    <span className={`wk-src wk-src--${step.source}`}>
                      {SOURCE_LABEL[step.source]}
                    </span>
                    {done ? <span className="sr-only">, done</span> : null}
                  </h3>
                  {fact ? <p className="wk-cstep__fact">{fact}</p> : null}
                  <div className="wk-cstep__body">
                    {step.body.map((sentence) => (
                      <p key={sentence}>{sentence}</p>
                    ))}
                    {step.id === "session" ? (
                      <p className="wk-cstep__hint">
                        Press Start a TEST session in the payment card.
                      </p>
                    ) : null}
                    {step.id === "card" ? (
                      <ul className="wk-cstep__tips">
                        <li>
                          The test card sits above the form: tap a value to copy it. Any name works.
                        </li>
                        <li>
                          For a 3D Secure challenge, use {CHALLENGE_CARD}; the test issuer's
                          password is “password”.
                        </li>
                        <li>For a refusal, type DECLINED as the name.</li>
                      </ul>
                    ) : null}
                    {step.id === "webhook" && webhookUnreachable(bootstrap.webhookUrl) ? (
                      <p className="wk-cstep__hint">
                        This server runs on a local address Adyen cannot reach, so no webhook will
                        arrive here. On a public URL it follows the result.
                      </p>
                    ) : null}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
        {progress.done[3] ? (
          <p className="wk-coach__after">
            {progress.failed
              ? "A refusal ends an attempt, not the order. Try again stays in the same session; after five refusals the server opens a new one on the same order."
              : "The order is now in the Back Office. Open it from the result card to capture, refund or cancel it."}
          </p>
        ) : null}
      </div>

      <div className="checkout-card wk-live__checkout">
        <section className="checkout-pay" aria-busy={phase === "starting"}>
          <div className="checkout-pay__head">
            <h2>Payment</h2>
            <p className="wk-live__meta">{DEMO_AMOUNT_TEXT} · France · cards only</p>
          </div>
          {!clientKey ? (
            <div className="notice notice--warning" role="note">
              <div>
                <strong>This profile is incomplete</strong>
                <p>
                  {profile.missingFields.length
                    ? `Missing: ${profile.missingFields.join(", ")}. `
                    : "It has no client key. "}
                  Add them in <a href="/settings">Settings</a>, then start the demo.
                </p>
              </div>
            </div>
          ) : null}
          {error ? (
            <div className="notice notice--danger" role="alert">
              <div>
                <strong>Something went wrong</strong>
                <p>{error}</p>
              </div>
            </div>
          ) : null}
          {view === "launch" ? (
            <div className="wk-launch">
              <RequestPreview />
              <p className="wk-launch__note">
                Cards only: {DEMO_BRAND_NAMES.join(", ")}. The server adds its merchant account, a
                reference and a return URL; the whole request shows in the inspector once sent.
              </p>
              <button
                className="button button--primary wk-launch__start"
                type="button"
                onClick={start}
                disabled={!clientKey}
              >
                Start a TEST session
              </button>
              <p className="wk-launch__fine">Creates one TEST order. No real money moves.</p>
              <noscript>
                <p className="wk-launch__fine">
                  The demo needs JavaScript. The steps beside it describe the same run.
                </p>
              </noscript>
            </div>
          ) : null}
          {outcome ? (
            <div data-enter>
              <ResultCard
                outcome={outcome}
                amountText={DEMO_AMOUNT_TEXT}
                orderId={correlationId}
                onRestart={start}
                onRetry={retry}
                retryMode={retryMode()}
                renewal={renewal}
              />
            </div>
          ) : null}
          {view === "form" ? <TestCard /> : null}
          <div
            className={`dropin-host${view === "form" || view === "wait" ? "" : " is-hidden"}`}
            aria-live="polite"
            data-enter={view === "form" ? "" : undefined}
          >
            <div ref={host} />
            {view === "wait" ? (
              <div className="pay-skeleton" role="status" aria-label="Loading the checkout">
                <span />
                <span />
                <span />
              </div>
            ) : null}
          </div>
        </section>
      </div>

      <FlowInspector
        entries={events}
        steps={steps}
        correlationId={correlationId}
        body={inspectorBody}
        follow={followEvents}
      />
    </section>
  );
}

/** What the done step shows under its title: the real answer, in a few words. */
function stepFact(id: DemoStepId, progress: DemoProgress): string {
  switch (id) {
    case "session":
      return progress.sessionMs === undefined
        ? "Adyen answered with a session."
        : `Adyen answered in ${Math.round(progress.sessionMs)} ms.`;
    case "card":
      return "onChange reported a valid card.";
    case "submit":
      return "beforeSubmit fired; Adyen Web sent the payment.";
    case "result":
      return `${progress.failed ? "onPaymentFailed" : "onPaymentCompleted"}: ${progress.resultCode ?? "no result code"}.`;
    case "webhook":
      return progress.webhook
        ? `${progress.webhook.name} received, HMAC ${progress.webhook.hmacValid ? "valid" : "not valid"}.`
        : "A webhook arrived.";
  }
}

function Check() {
  return (
    <svg className="wk-check" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path d="M3.5 8.4l3 3 6-6.6" pathLength={1} />
    </svg>
  );
}

/** The body the demo's session is made from, as the server sends it to Adyen (in part). */
function RequestPreview() {
  const brands = DEMO.allowedPaymentMethods;
  const row = (types: readonly string[], last: boolean) => (
    <>
      {"    "}
      {types.map((type, index) => (
        <span key={type}>
          <span className="wk-s">"{type}"</span>
          {index < types.length - 1 || !last ? "," : ""}
          {index < types.length - 1 ? " " : ""}
        </span>
      ))}
      {"\n"}
    </>
  );
  return (
    <figure className="wk-request">
      <figcaption>
        <span className="wk-src wk-src--api">API</span>
        <code className="wk-request__call">POST /sessions</code>
      </figcaption>
      <pre>
        <code className="wk-request__body">
          {"{\n  "}
          <span className="wk-k">"amount"</span>
          {": {\n    "}
          <span className="wk-k">"value"</span>
          {": "}
          <span className="wk-n">{DEMO.amount.value}</span>
          {",\n    "}
          <span className="wk-k">"currency"</span>
          {": "}
          <span className="wk-s">"{DEMO.amount.currency}"</span>
          {"\n  },\n  "}
          <span className="wk-k">"countryCode"</span>
          {": "}
          <span className="wk-s">"{DEMO.country}"</span>
          {",\n  "}
          <span className="wk-k">"allowedPaymentMethods"</span>
          {": [\n"}
          {row(brands.slice(0, 3), false)}
          {row(brands.slice(3), true)}
          {"  ]\n}"}
        </code>
      </pre>
    </figure>
  );
}

/** Adyen's TEST Visa beside the form it goes into: one tap copies a value. */
function TestCard() {
  const { copied, copy } = useCopy();
  const values: Array<[string, string]> = [
    ["Card number", CARD.pan],
    ["Expiry date", CARD.expiry],
    ["Security code", CARD.cvc],
  ];
  return (
    <div className="wk-testcard" data-enter>
      <span className="wk-testcard__label">Test card</span>
      {values.map(([label, value]) => (
        <button key={label} type="button" className="wk-copy" onClick={() => copy(value)}>
          <span className="sr-only">Copy the {label.toLowerCase()}: </span>
          <span className="mono">{value}</span>
          <span className="wk-copy__state" aria-live="polite">
            {copied === value ? "Copied" : ""}
          </span>
        </button>
      ))}
    </div>
  );
}
