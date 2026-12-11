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
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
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
import { bringIntoView } from "../../lib/bring-into-view.ts";
import { FlowInspector } from "../inspector/FlowInspector.tsx";
import type { TimelineEntry } from "../inspector/Timeline.tsx";
import { useTimelinePolling } from "../inspector/useTimeline.ts";
import { type Renewal, ResultCard, type RetryMode } from "../workbench/ResultCard.tsx";
import { AdyenFacts } from "./AdyenFacts.tsx";
import {
  DEMO,
  DEMO_AMOUNT_TEXT,
  DEMO_STEPS,
  type DemoProgress,
  type DemoRequest,
  type DemoStepId,
  demoProgress,
  demoRequest,
  FIRST_ATTEMPT,
  SIDE_LABEL,
  webhookUnreachable,
} from "./demo.ts";
import { gsap, MOTION_OK, useGSAP } from "../../lib/gsap.ts";

type DemoCheckout = typeof import("./demoCheckout.ts");
type Phase = "idle" | "starting" | "open";

const CARD = TEST_CARDS[0];

type CardOutcome = "authorised" | "challenge" | "refused";

/** What to type for each result. `extra` is the one value that differs from a plain payment. */
const CARD_OUTCOMES: Array<{
  id: CardOutcome;
  label: string;
  pan: string;
  extra: { label: string; value: string } | null;
}> = [
  { id: "authorised", label: "Authorised", pan: CARD.pan, extra: null },
  {
    id: "challenge",
    label: "3D Secure",
    // Adyen's TEST card that always asks for a 3DS2 challenge (the workbench's Test cards lists it).
    pan: "4917 6100 0000 0000",
    extra: { label: "Issuer password", value: "password" },
  },
  {
    id: "refused",
    label: "Refused",
    pan: CARD.pan,
    extra: { label: "Name on card", value: "DECLINED" },
  },
];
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
  // Where the current attempt starts from (see demoProgress).
  const [attempt, setAttempt] = useState(FIRST_ATTEMPT);
  const [checkoutMounted, setCheckoutMounted] = useState(false);
  // On one column, once the script runs, only the current step keeps its text (wiki.css).
  const [live, setLive] = useState(false);
  const [shopperReference, setShopperReference] = useState<string | null>(null);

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
  // Every failed payment of the session, refused or not (see demoProgress).
  const failedRef = useRef(0);
  const closedRef = useRef(false);
  const expiredRef = useRef(false);
  // A renewed session whose checkout failed to mount: the next try mounts it, the server has
  // already replaced the old one.
  const renewedRef = useRef<NewSession | null>(null);
  const inspectorBody = useRef<HTMLDivElement | null>(null);
  const followEvents = useRef(true);
  const eventsRef = useRef<TimelineEntry[]>([]);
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
        failedRef.current += 1;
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
    failedRef.current = 0;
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
    setAttempt(FIRST_ATTEMPT);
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

  // What is listed now belongs to the attempts before; a new session starts its count again.
  function beginAttempt() {
    setAttempt({
      earlier: new Set(eventsRef.current.map((entry) => entry.id)),
      failedBefore: failedRef.current,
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
    beginAttempt();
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
      beginAttempt();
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
    // The request shown before the start names the visitor's own shopper (ADR-026). Only the
    // server knows it, and no payment is made by asking.
    api(profile.id)
      .api.digital.shopper.get()
      .then((result) => setShopperReference(unwrap(result).shopperReference))
      .catch(() => undefined);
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
  eventsRef.current = events;
  const progress = demoProgress(events, Boolean(correlationId), attempt);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new event is what scrolls the list to its end.
  useEffect(() => {
    const body = inspectorBody.current;
    if (body && followEvents.current) body.scrollTop = body.scrollHeight;
  }, [events.length]);

  const doneCount = progress.done.filter(Boolean).length;
  const localWebhook = webhookUnreachable(bootstrap.webhookUrl);
  // The address bar's origin, which the server's HTML cannot know: a local run is reached on
  // localhost or 127.0.0.1 alike, and the return URL follows the one in use.
  const pageOrigin = useSyncExternalStore(
    subscribeNever,
    () => window.location.origin,
    () => null,
  );
  const currentStep = DEMO_STEPS[progress.current];
  const animatedStep = useRef(progress.current);

  // Script motion answers what the reader did: a step ticked, the form or the result arriving.
  // The page's entrance is CSS (wiki.css), and the markup is each state's final state.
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
          gsap.utils.toArray<HTMLElement>(".wk-cstep.is-current .wk-cstep__body", root),
          { opacity: 0, y: 14 },
          { opacity: 1, y: 0, duration: 0.7, delay: 0.1, ease: "expo.out" },
        );
      });
      return () => mm.revert();
    },
    { scope, dependencies: [progress.current], revertOnUpdate: true },
  );

  const view = outcome ? "result" : phase === "idle" ? "launch" : checkoutMounted ? "form" : "wait";
  // On a phone the steps fold once the demo starts, which left the screen on the inspector: the
  // checkout comes back under the thumb (owner, 2026-12-06).
  useEffect(() => {
    if (view === "wait" || view === "form") bringIntoView(host.current?.closest(".checkout-card"));
  }, [view]);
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
        {/* The panes have no header row (owner, 2026-11-28: it said nothing the steps and the
            form do not): their names and the count stay for screen readers. */}
        <h2 id="wk-live-title" className="sr-only">
          Live demo
        </h2>
        <p className="sr-only" role="status">
          {doneCount} of {DEMO_STEPS.length} steps done
        </p>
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
                <h3 className="wk-cstep__title">
                  {step.title}
                  {done ? <span className="sr-only">, done</span> : null}
                </h3>
                <span className={`wk-src wk-src--${step.side}`}>{SIDE_LABEL[step.side]}</span>
                {fact ? <p className="wk-cstep__fact">{fact}</p> : null}
                <p className="wk-cstep__body">
                  {step.id === "webhook" && localWebhook
                    ? "Adyen cannot reach a local address, so no webhook arrives here."
                    : step.body}
                </p>
              </li>
            );
          })}
        </ol>
      </div>

      <div className="checkout-card wk-live__checkout">
        <section className="checkout-pay" aria-busy={phase === "starting"}>
          <h2 className="sr-only">Payment</h2>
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
              <RequestPreview
                request={demoRequest(
                  profile.merchantAccount,
                  bootstrap.webhookUrl,
                  pageOrigin,
                  shopperReference,
                )}
              />
              <button
                className="button button--primary wk-launch__start"
                type="button"
                onClick={start}
                disabled={!clientKey}
              >
                <span className="wk-launch__play">
                  <svg viewBox="0 0 10 10" aria-hidden="true" focusable="false">
                    <path d="M2 1v8l7-4z" />
                  </svg>
                </span>
                Start a session
              </button>
              <noscript>
                <p className="wk-launch__fine">The demo needs JavaScript.</p>
              </noscript>
              <AdyenFacts />
            </div>
          ) : null}
          {outcome ? (
            <div className="wk-result" data-enter>
              <ResultCard
                outcome={outcome}
                amountText={DEMO_AMOUNT_TEXT}
                // No "Open in Back Office" here (owner, 2026-11-28): the Back Office is a row
                // under the demo.
                orderId={null}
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
      return "beforeSubmit fired.";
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

function subscribeNever() {
  return () => undefined;
}

/** The main fields of the body the demo's session is made from, as the server sends it to Adyen. */
function RequestPreview(props: { request: DemoRequest }) {
  const { request } = props;
  const brands = DEMO.allowedPaymentMethods;
  const key = (name: string) => <span className="wk-k">"{name}"</span>;
  const text = (value: string) => <span className="wk-s">"{value}"</span>;
  const list = (types: readonly string[], last: boolean) =>
    types.map((type, index) => (
      <span key={type}>
        {text(type)}
        {index < types.length - 1 ? ", " : last ? "" : ","}
      </span>
    ));
  return (
    <figure className="wk-request">
      <figcaption>
        <span className="wk-src wk-src--back">{SIDE_LABEL.back}</span>
        <code className="wk-request__call">POST /sessions</code>
      </figcaption>
      <pre>
        <code className="wk-request__body">
          <span className="wk-line">{"{"}</span>
          <span className="wk-line wk-line--1">
            {key("merchantAccount")}: {text(request.merchantAccount)},
          </span>
          <span className="wk-line wk-line--1">
            {key("amount")}: {"{"}
          </span>
          <span className="wk-line wk-line--2">
            {key("value")}: <span className="wk-n">{DEMO.amount.value}</span>,
          </span>
          <span className="wk-line wk-line--2">
            {key("currency")}: {text(DEMO.amount.currency)}
          </span>
          <span className="wk-line wk-line--1">{"},"}</span>
          <span className="wk-line wk-line--1">
            {key("reference")}: {text(request.reference)},
          </span>
          <span className="wk-line wk-line--1">
            {key("returnUrl")}: {text(request.returnUrl)},
          </span>
          <span className="wk-line wk-line--1">
            {key("shopperReference")}: {text(request.shopperReference)},
          </span>
          <span className="wk-line wk-line--1">
            {key("countryCode")}: {text(DEMO.country)},
          </span>
          <span className="wk-line wk-line--1">{key("allowedPaymentMethods")}: [</span>
          <span className="wk-line wk-line--2">{list(brands.slice(0, 3), false)}</span>
          <span className="wk-line wk-line--2">{list(brands.slice(3), true)}</span>
          <span className="wk-line wk-line--1">]</span>
          <span className="wk-line">{"}"}</span>
        </code>
      </pre>
    </figure>
  );
}

/** Adyen's TEST card beside the form it goes into: pick the result to see, tap a value to copy. */
function TestCard() {
  const { copied, copy } = useCopy();
  const [outcome, setOutcome] = useState<CardOutcome>("authorised");
  const chosen = CARD_OUTCOMES.find((item) => item.id === outcome) ?? CARD_OUTCOMES[0];
  const chip = (label: string, value: string) => (
    <button
      key={label}
      type="button"
      className={`wk-copy${copied === value ? " is-copied" : ""}`}
      onClick={() => copy(value)}
    >
      <span className="sr-only">Copy the {label.toLowerCase()}: </span>
      <span className="wk-copy__value">{value}</span>
      <span className="wk-copy__done" aria-hidden="true">
        <Check />
      </span>
      <span className="sr-only" aria-live="polite">
        {copied === value ? "Copied" : ""}
      </span>
    </button>
  );
  return (
    <div className="wk-testcard" data-enter>
      <div className="wk-testcard__head">
        <span className="wk-testcard__label" id="wk-testcard-label">
          Test card
        </span>
        {/* biome-ignore lint/a11y/useSemanticElements: a fieldset brings its own border, padding and min-width into the segmented control. */}
        <div
          className="segmented-control wk-testcard__switch"
          role="group"
          aria-labelledby="wk-testcard-label"
        >
          {CARD_OUTCOMES.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={item.id === outcome}
              onClick={() => setOutcome(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>
      <div className="wk-testcard__values">
        {chip("Card number", chosen.pan)}
        {chip("Expiry date", CARD.expiry)}
        {chip("Security code", CARD.cvc)}
      </div>
      <p className="wk-testcard__extra">
        {chosen.extra ? (
          <>
            {chosen.extra.label}
            {chip(chosen.extra.label, chosen.extra.value)}
          </>
        ) : (
          "Any name on the card works."
        )}
      </p>
    </div>
  );
}
