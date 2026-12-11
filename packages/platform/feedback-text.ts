// Spec: knowledge/components/platform-package.md
// A feedback's topic and message (ADR-037). Pure, so the dialog shows the same count and the same
// refusals the server applies. The message is plain text: characters that hide or reorder text
// are stripped, and anything that looks like a card number, a CVC or a credential is replaced
// before it is stored, so the console never holds one.

export const FEEDBACK_TOPICS = {
  general: "General",
  wiki: "The Wiki",
  styling: "The Styling",
  sessions: "Sessions flow",
  advanced: "Advanced flow",
  "api-only": "API only",
  "pay-by-link": "Pay by Link",
  mit: "MIT",
  "back-office": "Back Office",
} as const;

export type FeedbackTopic = keyof typeof FEEDBACK_TOPICS;

export const isFeedbackTopic = (value: unknown): value is FeedbackTopic =>
  typeof value === "string" && Object.hasOwn(FEEDBACK_TOPICS, value);

export const MESSAGE_MIN = 10;
export const MESSAGE_MAX = 4000;

// C0 controls but tab and line feed, DEL and C1 controls; bidirectional marks, embeddings,
// overrides and isolates; zero-width spaces, joiners and the byte-order mark; tag characters.
// Written with String.raw so the source holds escapes, never the invisible characters themselves.
const HIDDEN = new RegExp(
  String.raw`[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u061c\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff\u{e0000}-\u{e007f}]`,
  "gu",
);

/** The message as it will be counted and kept: NFC, line feeds only, hidden characters gone. */
export function cleanMessage(raw: string): string {
  return raw.normalize("NFC").replace(/\r\n?/g, "\n").replace(HIDDEN, "").trim();
}

/** Characters as a reader counts them (code points), the measure of the 10 to 4,000 rule. */
export const messageLength = (text: string) => [...text].length;

function luhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i += 1) {
    let digit = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return sum % 10 === 0;
}

// A number pasted from a page or a mail may be grouped by a no-break or narrow space, a dot or any
// dash, not only a space or a hyphen.
const CARD_GAP = "[ \\u00a0\\u2007\\u202f.\\u2010-\\u2015-]";
const CARD = new RegExp(`(?<![\\d-])\\d(?:${CARD_GAP}?\\d){12,18}(?![\\d-])`, "g");
const CVC = /\b(cvc2?|cvv2?|cvn|csc|cid|security code)(\s*[:=#-]?\s*)\d{3,4}\b/gi;
const CREDENTIALS: readonly [RegExp, string][] = [
  [/\bAQE[A-Za-z0-9+/=_.-]{20,}/g, "[API key removed]"],
  [/\bsk-[A-Za-z0-9_-]{16,}/g, "[API key removed]"],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}/g, "[token removed]"],
  [/\bBasic\s+[A-Za-z0-9+/]{8,}={0,2}/g, "Basic [credential removed]"],
];

/** The message with card numbers that pass Luhn, CVCs and credentials replaced. */
export function redactMessage(text: string): string {
  let out = text.replace(CARD, (match) =>
    luhn(match.replace(/\D/g, "")) ? "[card number removed]" : match,
  );
  out = out.replace(CVC, (_match, label: string, gap: string) => `${label}${gap}[removed]`);
  for (const [pattern, replacement] of CREDENTIALS) out = out.replace(pattern, replacement);
  return out;
}

/** The text to store, or why the message is refused. */
export function checkMessage(raw: unknown): { text: string } | { error: string } {
  if (typeof raw !== "string") return { error: "Write a message." };
  const text = cleanMessage(raw);
  const length = messageLength(text);
  if (length < MESSAGE_MIN) return { error: `Write ${MESSAGE_MIN} characters at least.` };
  if (length > MESSAGE_MAX) return { error: `Keep the message under ${MESSAGE_MAX} characters.` };
  return { text: redactMessage(text) };
}
