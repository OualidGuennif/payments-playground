// Spec: knowledge/components/adyen-digital.md
// "How a payment travels" (ADR-025): the story's steps, and the method lists its capture chapter
// reads from the capability table, never typed by hand. Pure data, safe in the browser: the server
// page passes the table in, so nothing here imports the server-only platform package.

/** Display names for the methods of PAYMENT_METHOD_CAPABILITIES; story.test.ts keeps them in step. */
export const METHOD_NAMES: Record<string, string> = {
  scheme: "Cards",
  googlepay: "Google Pay",
  applepay: "Apple Pay",
  paypal: "PayPal",
  klarna: "Klarna Pay later",
  klarna_account: "Klarna Pay over time",
  klarna_paynow: "Klarna Pay now",
  alma: "Alma",
  facilypay_3x: "Oney 3x",
  facilypay_4x: "Oney 4x",
  sepadirectdebit: "SEPA Direct Debit",
  ancv: "ANCV",
  giftcard: "Gift cards",
  ideal: "iDEAL",
  mbway: "MB WAY",
  wero: "Wero",
  wechatpayQR: "WeChat Pay",
  paybybank: "Pay by Bank",
};

/** The two facts of the capability table the story needs. */
export interface CaptureFacts {
  paymentMethod: string;
  separateCapture: boolean;
  automaticCapture: boolean;
}

export function methodName(paymentMethod: string): string {
  return METHOD_NAMES[paymentMethod] ?? paymentMethod;
}

/** Common nouns, written in lower case inside a sentence ("PayPal and gift cards"). */
const COMMON_NOUNS = new Set(["scheme", "giftcard"]);

function nameInSentence(paymentMethod: string): string {
  const name = methodName(paymentMethod);
  return COMMON_NOUNS.has(paymentMethod) ? name.toLowerCase() : name;
}

/** Methods Adyen captures on authorisation by design: they have no separate capture at all. */
export function immediateByDesign(table: Record<string, CaptureFacts>): string[] {
  return Object.values(table)
    .filter((method) => !method.separateCapture)
    .map((method) => methodName(method.paymentMethod));
}

/** Methods that could wait for a capture, but this TEST account captures on authorisation; named
 * for a sentence. */
export function immediateOnThisAccount(table: Record<string, CaptureFacts>): string[] {
  return Object.values(table)
    .filter((method) => method.separateCapture && method.automaticCapture)
    .map((method) => nameInSentence(method.paymentMethod));
}

/** "A, B and C". */
export function listInWords(items: string[]): string {
  if (items.length < 2) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

export type ChapterId = "front" | "back" | "after";

export const CHAPTERS: Array<{ id: ChapterId; label: string; title: string }> = [
  { id: "front", label: "Chapter 1", title: "The front end" },
  { id: "back", label: "Chapter 2", title: "The back end" },
  { id: "after", label: "Chapter 3", title: "After the payment" },
];

export interface StoryStep {
  /** The drawing's scene: s1 to s12. */
  scene: string;
  chapter: ChapterId;
  title: string;
  body: string[];
  /** What the drawing shows, in words: read by screen readers, and shown when scripts are off. */
  drawing: string;
}

export const STORY_STEPS: StoryStep[] = [
  {
    scene: "s1",
    chapter: "front",
    title: "One order, three places",
    body: [
      "Follow one order of €42.00 from start to finish. It passes through three places: the shopper's browser, your server and Adyen.",
      "Each of them knows things the other two must not.",
    ],
    drawing:
      "Three columns side by side: the shopper's browser, your server and Adyen. A €42.00 order sits in the browser.",
  },
  {
    scene: "s2",
    chapter: "front",
    title: "Adyen Web draws the form",
    body: [
      "Your checkout page loads Adyen Web, Adyen's JavaScript library, and it draws the payment form: Drop-in with every method, or one Component for a single method.",
      "The card fields are small frames served by Adyen. The card number is typed into Adyen's page, so your page never sees it.",
    ],
    drawing:
      "A payment form appears in the browser. Its three card fields are outlined as frames that belong to Adyen.",
  },
  {
    scene: "s3",
    chapter: "front",
    title: "It tells your code what happens",
    body: [
      "As the shopper fills in the form, Adyen Web calls functions you gave it: onChange while they type, beforeSubmit or onSubmit when they press Pay, and onPaymentCompleted or onPaymentFailed at the end.",
      "These callbacks drive your page: a spinner, an error, the confirmation. The playground's inspector lists each one.",
    ],
    drawing:
      "Three labels come out of the form one after the other: onChange, beforeSubmit and onPaymentCompleted.",
  },
  {
    scene: "s4",
    chapter: "front",
    title: "What the browser never holds",
    body: [
      "Anyone can open the browser's developer tools, so whatever the page holds is public. It gets a client key, which only loads Adyen Web on the sites you allowed, and the session your server created.",
      "The API key, which can move money, and the HMAC key, which proves a webhook came from Adyen, stay on your server.",
    ],
    drawing:
      "Your server is locked with the API key and the HMAC key inside. The browser holds only the client key and the session.",
  },
  {
    scene: "s5",
    chapter: "back",
    title: "Your server opens a session",
    body: [
      "When the checkout page opens, your server calls Adyen: POST /sessions with the amount, the country and the page to come back to, signed with the API key.",
      "Adyen answers with a session id and sessionData. The server hands those two values to the browser, and Adyen Web starts from them.",
    ],
    drawing:
      "An arrow labelled POST /sessions goes from your server to Adyen. The answer, id and sessionData, comes back to the server and on to the browser.",
  },
  {
    scene: "s6",
    chapter: "back",
    title: "The shopper pays",
    body: [
      "The shopper presses Pay. With Sessions, Adyen Web sends the encrypted card straight to Adyen and gets a resultCode back: Authorised, Refused, or an action to perform first, such as a 3D Secure challenge.",
      "With the Advanced flow, that same request goes through your server as POST /payments, so your code sees each step.",
    ],
    drawing:
      "An encrypted packet travels from the browser over your server to Adyen, and Authorised comes back to the browser.",
  },
  {
    scene: "s7",
    chapter: "back",
    title: "The webhook has the last word",
    body: [
      "The browser's answer can get lost: a closed tab, a dropped connection, a shopper who never comes back from their bank. So Adyen also tells your server, with an AUTHORISATION webhook signed with your HMAC key.",
      "The server checks the signature, answers [accepted] and only then marks the order paid. This playground does exactly that.",
    ],
    drawing:
      "An envelope marked AUTHORISATION goes from Adyen to your server. A check mark shows the signature is valid, and [accepted] goes back to Adyen.",
  },
  {
    scene: "s8",
    chapter: "after",
    title: "Authorised means reserved",
    body: [
      "Authorised means the shopper's bank has set €42.00 aside for you. No money has moved yet.",
      "From here the payment is either captured, which takes the money, or cancelled, which releases it. An authorisation does not hold forever; how long depends on the method and the card scheme.",
    ],
    drawing:
      "A bar for €42.00 between the shopper's account and yours, marked reserved. Nothing has reached your account.",
  },
  {
    scene: "s9",
    chapter: "after",
    title: "Capture moves the money",
    body: [
      "With immediate capture, Adyen captures the payment as soon as it is authorised. With manual capture, it waits for you, for example until the parcel ships, and you capture it from the Back Office, the Customer Area or the /captures API.",
      "You choose in the Customer Area, for the whole merchant account or per payment method (the capture delay), or for one payment with captureDelayHours. Either way, a CAPTURE webhook confirms it.",
    ],
    drawing:
      "The €42.00 bar fills towards your account: at once with immediate capture, or when Capture is pressed with manual capture.",
  },
  {
    scene: "s10",
    chapter: "after",
    title: "Some methods capture at once, by design",
    body: [
      "Some payment methods have no separate capture. The money moves the moment the shopper approves, in their bank or in an app on their phone, so there is nothing to capture later and nothing to cancel.",
      "For these, the Back Office offers neither capture nor cancel, and says why: you refund instead.",
    ],
    drawing: "The methods that capture at once are listed, each with its bar already full.",
  },
  {
    scene: "s11",
    chapter: "after",
    title: "Partial capture, refunds and cancel",
    body: [
      "Before capture you can cancel, or capture less than the full amount: two items out of three shipped, €28.00 captured. After capture you refund, all at once or in parts, never more than was captured.",
      "Adyen first answers each request with received. The result comes later, in a CAPTURE, CANCELLATION or REFUND webhook, and a failure can still arrive days afterwards.",
    ],
    drawing:
      "The bar splits: €28.00 captured, the rest released, then €10.00 refunded. Each change is confirmed by its own webhook.",
  },
  {
    scene: "s12",
    chapter: "after",
    title: "Now try it",
    body: [
      "Make the same payment in the Sessions flow with a test card and watch each of these steps in the inspector. Then open the order in the Back Office and capture or refund it.",
    ],
    drawing:
      "The whole journey at once: browser, server and Adyen, joined by every arrow seen so far.",
  },
];
