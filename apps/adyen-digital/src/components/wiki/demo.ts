// Spec: knowledge/components/adyen-digital.md
// The guide's live demo (ADR-025): one real TEST Sessions payment. What the session asks for, the
// steps the coach walks through, and how far the run has got, read from the same events the
// inspector lists. Copy rule (owner, 2026-11-28): a title names the thing, a body is one or two
// short sentences of fact.
import type { TimelineEntry } from "../inspector/Timeline.tsx";

export const DEMO = {
  amount: { value: 4200, currency: "EUR" },
  country: "FR",
  locale: "en-US",
  // The owner's list (2026-11-28): the demo is a card checkout and offers nothing else.
  allowedPaymentMethods: ["cartebancaire", "visa", "mc", "amex", "discover", "diners", "cup"],
} as const;

/** Written out: the page renders on the server too, where the browser's locale is unknown. */
export const DEMO_AMOUNT_TEXT = "€42.00";

/** Stands for what the server sets when the session starts: the order's id and its reference. */
export const NOT_YET = "…";

export interface DemoRequest {
  merchantAccount: string;
  reference: string;
  returnUrl: string;
  shopperReference: string;
}

/**
 * The fields of the demo's /sessions body that the account and the host decide (owner,
 * 2026-11-28: show Adyen's required fields). The merchant account is the one of the profile in
 * use, chosen in Settings. The server builds the return URL on the origin the browser posts from
 * (`requestOrigin`): `pageOrigin` once the page runs in a browser, the public origin before. The
 * shopper reference is the visitor's own (ADR-026), which the server derives from their session:
 * the page asks for it once loaded, and shows a gap until then.
 */
export function demoRequest(
  merchantAccount: string | undefined,
  webhookUrl: string,
  pageOrigin?: string | null,
  shopperReference?: string | null,
): DemoRequest {
  let origin = pageOrigin ?? "";
  if (!pageOrigin) {
    try {
      origin = new URL(webhookUrl).origin;
    } catch {
      origin = "";
    }
  }
  return {
    merchantAccount: merchantAccount || NOT_YET,
    reference: `digital-${NOT_YET}`,
    returnUrl: `${origin}/result?orderId=${NOT_YET}`,
    shopperReference: shopperReference || `shopper-${NOT_YET}`,
  };
}

export type DemoStepId = "session" | "card" | "submit" | "result" | "webhook";

/** The side that runs the step (owner, 2026-11-28): the shopper's browser or your server. */
export type DemoSide = "front" | "back";

export const SIDE_LABEL: Record<DemoSide, string> = {
  front: "Front-end",
  back: "Back-end",
};

export interface DemoStep {
  id: DemoStepId;
  side: DemoSide;
  title: string;
  /** One or two short sentences: what happens at this step, nothing else. */
  body: string;
  /** Where to look while the step is the current one. */
  focus: "checkout" | "inspector";
}

export const DEMO_STEPS: DemoStep[] = [
  {
    id: "session",
    side: "back",
    title: "Create a session",
    body: "The server sends POST /sessions with the amount, the country and the card brands.",
    focus: "checkout",
  },
  {
    id: "card",
    side: "front",
    title: "Enter a test card",
    body: "The card fields are Adyen iframes, so this page never sees the number.",
    focus: "checkout",
  },
  {
    id: "submit",
    side: "front",
    title: "Press Pay",
    body: "Adyen Web sends the payment to Adyen. The server makes no call.",
    focus: "checkout",
  },
  {
    id: "result",
    side: "front",
    title: "Read the result",
    body: "Adyen Web passes the result code to onPaymentCompleted or onPaymentFailed.",
    focus: "inspector",
  },
  {
    id: "webhook",
    side: "back",
    title: "Wait for the webhook",
    body: "Adyen sends an AUTHORISATION webhook, and the server updates the order once its HMAC is valid.",
    focus: "inspector",
  },
];

export interface DemoProgress {
  /** Steps reached, in order: a later event implies the earlier steps. */
  done: boolean[];
  /** The step to do or wait for next; `DEMO_STEPS.length` once every step is done. */
  current: number;
  /** How long Adyen took to answer POST /sessions, when the server recorded it. */
  sessionMs?: number;
  resultCode?: string;
  /** True when Adyen Web reported the payment through onPaymentFailed. */
  failed: boolean;
  webhook?: { name: string; hmacValid: boolean };
}

function payloadField(entry: TimelineEntry | undefined, key: string): unknown {
  const payload = entry?.payload;
  return payload && typeof payload === "object"
    ? (payload as Record<string, unknown>)[key]
    : undefined;
}

/** Where an attempt starts from: set when the reader presses Try again. */
export interface DemoAttempt {
  /** The ids of the callbacks already listed: they stay in the inspector and tick nothing. */
  earlier: ReadonlySet<string>;
  /** The payments of this session that failed before this attempt. */
  failedBefore: number;
}

export const FIRST_ATTEMPT: DemoAttempt = { earlier: new Set(), failedBefore: 0 };

function isSessionCall(entry: TimelineEntry): boolean {
  return entry.kind === "api_call" && entry.name.endsWith("/sessions");
}

/** Adyen sends `success` as the text "true" or "false". Anything else is unknown. */
function webhookSuccess(entry: TimelineEntry): boolean | undefined {
  const text = String(payloadField(entry, "success")).toLowerCase();
  if (text === "true") return true;
  return text === "false" ? false : undefined;
}

/**
 * When Adyen says the event happened (`eventDate`): one clock for every webhook, whatever order
 * they were delivered in. A webhook without a date it can read falls back to its arrival.
 */
function eventTime(entry: TimelineEntry): number {
  const dated = Date.parse(String(payloadField(entry, "eventDate")));
  return Number.isNaN(dated) ? Date.parse(entry.occurredAt) : dated;
}

/**
 * The AUTHORISATION webhook that answers the attempt's result. The webhook of a refused payment
 * often arrives after the reader pressed Try again, so neither its arrival nor the poll that
 * brought it says which payment it is for; what it says does. A paid attempt is answered by the
 * session's success webhook. A failed attempt is answered by a refusal webhook, as was each
 * failed attempt before it: its own is the one after theirs in the order Adyen dates them, since
 * two refusals can be delivered out of order (review of 22cb8c5). If an earlier failure never
 * gets a webhook, a later failed attempt keeps waiting, which is the safe side.
 */
function answeringWebhook(
  sessionWebhooks: TimelineEntry[],
  outcome: TimelineEntry,
  failedBefore: number,
): TimelineEntry | undefined {
  if (outcome.name === "onPaymentCompleted") {
    return sessionWebhooks.findLast((entry) => webhookSuccess(entry) === true);
  }
  return sessionWebhooks
    .filter((entry) => webhookSuccess(entry) === false)
    .sort((left, right) => eventTime(left) - eventTime(right))[failedBefore];
}

/**
 * How far one attempt has got. `events` is the inspector's list: this browser's Adyen Web
 * callbacks and what the server recorded (API calls, webhooks). The page holds a session only
 * after the server answered, so `sessionStarted` counts before the first poll brings the API row.
 * After "Try again" the callbacks in `attempt.earlier` stay in the inspector but no longer tick
 * the steps. Ids, not times: the browser's clock and the server's are two clocks.
 */
export function demoProgress(
  events: TimelineEntry[],
  sessionStarted: boolean,
  attempt: DemoAttempt = FIRST_ATTEMPT,
): DemoProgress {
  const sessionCall = events.findLast(isSessionCall);
  const callbacks = events.filter(
    (entry) => entry.kind === "frontend_callback" && !attempt.earlier.has(entry.id),
  );
  const outcome = callbacks.findLast(
    (entry) => entry.name === "onPaymentCompleted" || entry.name === "onPaymentFailed",
  );
  // A webhook stamped before the current session was created (both times are the server's)
  // belongs to the session it replaced.
  const sessionWebhooks = events
    .filter(
      (entry) =>
        entry.kind === "webhook" &&
        entry.name === "AUTHORISATION" &&
        (!sessionCall || entry.occurredAt >= sessionCall.occurredAt),
    )
    .sort((left, right) => left.occurredAt.localeCompare(right.occurredAt));
  const webhook = outcome
    ? answeringWebhook(sessionWebhooks, outcome, attempt.failedBefore)
    : undefined;
  const reached = [
    sessionStarted || Boolean(sessionCall),
    callbacks.some((entry) => entry.name === "onChange" && payloadField(entry, "isValid") === true),
    callbacks.some((entry) => entry.name === "beforeSubmit"),
    Boolean(outcome),
    Boolean(webhook),
  ];
  const last = reached.lastIndexOf(true);
  const resultCode = payloadField(outcome, "resultCode");
  return {
    done: reached.map((_, index) => index <= last),
    current: last + 1,
    sessionMs: sessionCall?.durationMs,
    resultCode: typeof resultCode === "string" ? resultCode : undefined,
    failed: outcome?.name === "onPaymentFailed",
    webhook: webhook ? { name: webhook.name, hmacValid: webhook.hmacValid === true } : undefined,
  };
}

/** True when Adyen cannot reach this server's webhook URL: a local host has no public address. */
export function webhookUnreachable(webhookUrl: string): boolean {
  try {
    const host = new URL(webhookUrl).hostname;
    return (
      host === "localhost" ||
      host === "[::1]" ||
      host.endsWith(".localhost") ||
      /^127\.|^10\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\./.test(host)
    );
  } catch {
    // An unreadable URL is not a public one.
    return true;
  }
}

/** Where the guide sends the reader once the demo has run: the place's name and what it does. */
export interface GuideLink {
  id: string;
  title: string;
  body: string;
  href: string;
}

export const GUIDE_NEXT: GuideLink[] = [
  {
    id: "home",
    title: "Home",
    body: "All five flows: Sessions, Advanced, API only, Pay by Link and merchant-initiated payments.",
    href: "/",
  },
  {
    id: "sessions",
    title: "Sessions",
    body: "The same checkout, with your country, currency and amount.",
    href: "/sessions",
  },
  {
    id: "test-cards",
    title: "Test cards",
    body: "Adyen's full list of TEST card numbers.",
    href: "https://docs.adyen.com/development-resources/test-cards-and-credentials/test-card-numbers",
  },
  {
    // Adyen's own extension (github.com/adyen-examples/adyen-testcards-extension); the owner asked
    // for the Chrome Web Store page (2026-11-28).
    id: "test-cards-extension",
    title: "Chrome extension",
    body: "Adyen Test Cards copies a test card, or fills Drop-in with it in one click.",
    href: "https://chromewebstore.google.com/detail/adyen-test-cards/icllkfleeahmemjgoibajcmeoehkeoag",
  },
  {
    id: "back-office",
    title: "Back Office",
    body: "Capture, refund or cancel each order.",
    href: "/back-office",
  },
  {
    id: "settings",
    title: "Settings",
    body: "Add your own TEST account and find the webhook URL to give Adyen.",
    href: "/settings",
  },
];

/** One row of the receipt under the Start button: a name and Adyen's own figure for it. */
export interface AdyenFact {
  id: string;
  label: string;
  value: string;
}

/**
 * The owner asked for a "Did you know?" in Adyen's favour (2026-11-28). Each figure is the one
 * adyen.com's home page showed that day, and the receipt links to it, so a figure that has moved
 * can be seen.
 */
export const ADYEN_FACTS_SOURCE = "https://www.adyen.com/";

export const ADYEN_FACTS: AdyenFact[] = [
  { id: "uptime", label: "Historical uptime", value: "99.999%" },
  { id: "volume", label: "Processed a year", value: "€1.4 trillion" },
  { id: "currencies", label: "Currencies", value: "150+" },
  { id: "methods", label: "Local payment methods", value: "200+" },
  { id: "licences", label: "Banking licences", value: "US, UK, EU" },
];

export const ADYEN_FACTS_LINES = [
  "One platform for payments, data and financial products.",
  "One API for every channel.",
];
