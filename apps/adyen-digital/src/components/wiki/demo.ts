// Spec: knowledge/components/adyen-digital.md
// The guide's live demo (ADR-025): one real TEST Sessions payment. What the session asks for, the
// steps the coach walks through, and how far the run has got, read from the same events the
// inspector lists. Every sentence states what the playground does today.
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

export const DEMO_BRAND_NAMES = [
  "Cartes Bancaires",
  "Visa",
  "Mastercard",
  "American Express",
  "Discover",
  "Diners Club",
  "UnionPay",
];

export type DemoStepId = "session" | "card" | "submit" | "result" | "webhook";

/** Who speaks at this step, named as the inspector's filters name them. */
export type DemoSource = "api" | "sdk" | "webhook";

export const SOURCE_LABEL: Record<DemoSource, string> = {
  api: "API",
  sdk: "Adyen Web",
  webhook: "Webhook",
};

export interface DemoStep {
  id: DemoStepId;
  source: DemoSource;
  title: string;
  body: string[];
  /** Where to look while the step is the current one. */
  focus: "checkout" | "inspector";
}

export const DEMO_STEPS: DemoStep[] = [
  {
    id: "session",
    source: "api",
    title: "Ask Adyen for a session",
    body: [
      "Your server makes one call, POST /sessions, with the amount, the country and the cards it accepts. Adyen answers with a session id and its data, which is all the checkout needs.",
    ],
    focus: "checkout",
  },
  {
    id: "card",
    source: "sdk",
    title: "Type a test card",
    body: [
      "Adyen Web drew this form from the session. The number, the expiry date and the security code are typed into Adyen iframes, so the page never sees them.",
      "Watch onChange land in the inspector while you type.",
    ],
    focus: "checkout",
  },
  {
    id: "submit",
    source: "sdk",
    title: "Press Pay",
    body: [
      "Adyen Web fires beforeSubmit, then sends the payment to Adyen itself. In Sessions your server makes no call here, so no API row appears. In Advanced, this is where it calls /payments.",
    ],
    focus: "checkout",
  },
  {
    id: "result",
    source: "sdk",
    title: "Read the result",
    body: [
      "Adyen answers the browser with a result code, and Adyen Web hands it to onPaymentCompleted or onPaymentFailed. Open that row in the inspector to read it.",
    ],
    focus: "inspector",
  },
  {
    id: "webhook",
    source: "webhook",
    title: "Wait for the webhook",
    body: [
      "Adyen now tells the server, with an AUTHORISATION webhook signed with HMAC. Only a valid one marks the order paid: the result code was for the shopper's screen.",
    ],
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

/**
 * How far one attempt has got. `events` is the inspector's list: this browser's Adyen Web
 * callbacks and what the server recorded (API calls, webhooks). The page holds a session only
 * after the server answered, so `sessionStarted` counts before the first poll brings the API row.
 * `since` is when the current attempt began: after "Try again" the earlier attempt's callbacks
 * stay in the inspector but no longer tick the steps.
 */
export function demoProgress(
  events: TimelineEntry[],
  sessionStarted: boolean,
  since = "",
): DemoProgress {
  const sessionCall = events.find(
    (entry) => entry.kind === "api_call" && entry.name.endsWith("/sessions"),
  );
  const attempt = events.filter((entry) => entry.occurredAt >= since);
  const callbacks = attempt.filter((entry) => entry.kind === "frontend_callback");
  const outcome = callbacks.findLast(
    (entry) => entry.name === "onPaymentCompleted" || entry.name === "onPaymentFailed",
  );
  // A webhook of the attempt before can still arrive during this one: it answers nothing here.
  const webhook = outcome ? attempt.findLast((entry) => entry.kind === "webhook") : undefined;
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

/** Where the guide sends the reader once the demo has run. */
export interface GuideLink {
  id: string;
  title: string;
  body: string;
  href: string;
  label: string;
}

export const GUIDE_NEXT: GuideLink[] = [
  {
    id: "flows",
    title: "Five flows, one inspector",
    body: "Home lists five flows. Sessions is the one you just ran. Advanced and API only show what your own server does in its place; Pay by Link and merchant-initiated payments sit beyond the checkout.",
    href: "/",
    label: "Open Home",
  },
  {
    id: "scenario",
    title: "Your market, your amount",
    body: "The demo fixed France, €42.00 and cards. In Sessions, the chip at the top sets the country, language, currency and amount, switches between Drop-in and a single Component, and turns native 3D Secure on or off.",
    href: "/sessions",
    label: "Open Sessions",
  },
  {
    id: "test-cards",
    title: "Every test method",
    body: "Test cards, next to the chip, lists Adyen's TEST card numbers and the other payment methods. Tap a value to copy it.",
    href: "https://docs.adyen.com/development-resources/test-cards-and-credentials/test-card-numbers",
    label: "Adyen's test card numbers",
  },
  {
    id: "back-office",
    title: "Capture, refund, cancel",
    body: "Each order lands in the Back Office under its correlation id. You capture, refund or cancel it there. A button that cannot be used says why, and one waiting for its webhook says so too.",
    href: "/back-office",
    label: "Open the Back Office",
  },
  {
    id: "own-account",
    title: "Your own TEST account",
    body: "Settings shows the profile in use and the webhook URL to give Adyen. Add your own TEST account there under an alias only you recognise. Only this browser can open it.",
    href: "/settings",
    label: "Open Settings",
  },
];
