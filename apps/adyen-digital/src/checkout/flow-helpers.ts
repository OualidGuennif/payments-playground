// Spec: knowledge/components/adyen-digital.md
import {
  currencyForCountry,
  detectCountryFromLanguages,
  FALLBACK_COUNTRY,
  localeForCountry,
  ZERO_DECIMAL_CURRENCIES,
} from "@suite/platform/markets.ts";
import type { Theme } from "@suite/ui/theme.ts";
import type { Flow } from "./flows.ts";
// field() below reads strings only; orders and balances are objects and numbers.
import { field as valueAt } from "../lib/read.ts";

export interface PublicProfile {
  id: string;
  label: string;
  isConfigured: boolean;
  missingFields: string[];
  merchantAccount?: string;
}

export interface AvailableComponent {
  type: string;
  name: string;
}

export interface Bootstrap {
  profile: PublicProfile;
  profiles: PublicProfile[];
  clientKey: string | null;
  webhookUrl: string;
}

export interface StoredMethod {
  id: string;
  brand?: string;
  lastFour?: string;
  expiryMonth?: string;
  expiryYear?: string;
  name?: string;
  supportedRecurringProcessingModels?: string[];
}

export type RecurringModel = "UnscheduledCardOnFile" | "Subscription";

export const MARKETS = [
  ["AE", "United Arab Emirates"],
  ["AT", "Austria"],
  ["AU", "Australia"],
  ["BE", "Belgium"],
  ["BR", "Brazil"],
  ["CA", "Canada"],
  ["CH", "Switzerland"],
  ["CN", "China"],
  ["CZ", "Czech Republic"],
  ["DE", "Germany"],
  ["DK", "Denmark"],
  ["ES", "Spain"],
  ["FI", "Finland"],
  ["FR", "France"],
  ["GB", "United Kingdom"],
  ["HK", "Hong Kong"],
  ["ID", "Indonesia"],
  ["IN", "India"],
  ["IT", "Italy"],
  ["JP", "Japan"],
  ["KE", "Kenya"],
  ["KR", "South Korea"],
  ["MX", "Mexico"],
  ["MY", "Malaysia"],
  ["NL", "Netherlands"],
  ["NO", "Norway"],
  ["NZ", "New Zealand"],
  ["PH", "Philippines"],
  ["PL", "Poland"],
  ["PT", "Portugal"],
  ["SE", "Sweden"],
  ["SG", "Singapore"],
  ["TH", "Thailand"],
  ["US", "United States"],
  ["VN", "Vietnam"],
  ["ZA", "South Africa"],
] as const;

// Every market's own locale/currency, so both dropdowns cover the same set
// the per-country defaults are actually drawn from.
export const LOCALE_OPTIONS = [...new Set(MARKETS.map(([code]) => localeForCountry(code)))].sort();
export const CURRENCY_OPTIONS = [
  ...new Set(MARKETS.map(([code]) => currencyForCountry(code))),
].sort();

export const VALIDITY_OPTIONS: Array<[number, string]> = [
  [1, "1 hour"],
  [24, "24 hours"],
  [24 * 7, "7 days"],
  [24 * 30, "30 days"],
  [24 * 70, "70 days (maximum)"],
];

/**
 * Market to open on: pay-by-link keeps its NL default, everything else is
 * guessed from the browser's languages and falls back to a European market.
 * Returns the fallback during SSR, where there is no navigator.
 */
export function detectInitialCountry(flow: Flow): string {
  if (flow === "pay-by-link" || typeof navigator === "undefined") return FALLBACK_COUNTRY;
  const languages = navigator.languages?.length
    ? navigator.languages
    : [navigator.language].filter(Boolean);
  const guess = detectCountryFromLanguages(languages, FALLBACK_COUNTRY);
  return MARKETS.some(([code]) => code === guess) ? guess : FALLBACK_COUNTRY;
}

// The API-only card form (owner, 2026-12-05: its own look, no borrowed Drop-in classes). Card
// number first with the detected network's logo, expiry and security code on one row, then the
// name. Each data-cse span becomes an Adyen-hosted Secure Field; the wrapper around it is ours and
// carries the focus, valid and error states (checkout.css, `.card-form`).
const secureField = (field: string, label: string, extra = "") => `
      <div class="card-form__field" data-field="${field}">
        <span class="card-form__label">${label}</span>
        <div class="card-form__control">
          <span class="card-form__frame" data-cse="${field}"></span>${extra}
        </div>
        <p class="card-form__error" data-role="error"></p>
      </div>`;

export const CUSTOM_CARD_MARKUP = `
  <div class="card-form" data-state="loading">
    ${secureField(
      "encryptedCardNumber",
      "Card number",
      '<img class="card-form__brand" data-role="brand" alt="" hidden />',
    )}
    <div class="card-form__row">
      ${secureField("encryptedExpiryDate", "Expiry date")}
      ${secureField("encryptedSecurityCode", "Security code")}
    </div>
    <div class="card-form__field">
      <label class="card-form__label" for="customCardHolderName">Name on card</label>
      <div class="card-form__control">
        <input
          id="customCardHolderName"
          class="card-form__input"
          autocomplete="cc-name"
          placeholder="J. Smith"
        />
      </div>
    </div>
    <p class="card-form__status" data-role="status" aria-live="polite"></p>
    <button type="button" class="card-form__pay" data-role="submit" disabled>
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
        <path d="M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" />
      </svg>
      <span data-role="submit-label">Pay now</span>
    </button>
  </div>
`;

/** What the three Secure Fields show while empty. */
export const CUSTOM_CARD_PLACEHOLDERS = {
  cardNumber: "1234 5678 9012 3456",
  expiryDate: "MM/YY",
  securityCodeThreeDigits: "3 digits",
  securityCodeFourDigits: "4 digits",
} as const;

const FALLBACK_FIELD_ERROR = "Check this field.";

/**
 * A Secure Field's error in the shopper's language, or nothing when it has none. Adyen Web keeps
 * an entry for a field without error, its `error` empty, so only the words decide.
 */
export function fieldErrorWords(error: unknown): string {
  if (!error || typeof error !== "object") return "";
  const { error: code, errorI18n, errorMessage } = error as Record<string, unknown>;
  for (const words of [errorI18n, errorMessage])
    if (typeof words === "string" && words) return words;
  return code ? FALLBACK_FIELD_ERROR : "";
}

/**
 * The form's Secure Fields take the page's own tokens, read where the form sits: an iframe cannot
 * see this page's CSS, so the values go in as `styles`, in light and in dark. 16px keeps iOS from
 * zooming on focus.
 */
export function customCardStyles(host: HTMLElement): Record<string, unknown> {
  const tokens = getComputedStyle(host);
  const token = (name: string) => tokens.getPropertyValue(name).trim();
  return {
    base: {
      color: token("--color-ink"),
      caretColor: token("--color-ink"),
      fontSize: "16px",
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      fontSmoothing: "antialiased",
    },
    placeholder: { color: token("--color-ink-subtle") },
    error: { color: token("--color-red") },
  };
}

/**
 * The 3D Secure popup's size, one of EMV 3DS's fixed windows: 500 × 600 ("03") where it fits with
 * the popup's 32 px margins, else Adyen's default 390 × 400 ("02"), else the whole screen ("05"),
 * which is what a phone gets. An unknown screen keeps the default.
 */
export function challengeWindowSize(width: number, height: number): "02" | "03" | "05" {
  if (!Number.isFinite(width) || !Number.isFinite(height)) return "02";
  if (width >= 564 && height >= 664) return "03";
  if (width >= 454 && height >= 464) return "02";
  return "05";
}

/** After a details answer the popup stays up only for another 3D Secure step. */
export function staysInThreeDS(result: unknown): boolean {
  return valueAt(valueAt(result, "action"), "type") === "threeDS2";
}

/**
 * One payment at a time. Adyen Web starts a payment on every submit() it is given, and the
 * API-only form stays mounted while 3D Secure runs, so a second tap on Pay made a second order
 * (owner, 2026-12-06). `start` answers false while a payment is under way.
 */
export function singleFlight(): { start(): boolean; end(): void; readonly busy: boolean } {
  let busy = false;
  return {
    start() {
      if (busy) return false;
      busy = true;
      return true;
    },
    end() {
      busy = false;
    },
    get busy() {
      return busy;
    },
  };
}

/**
 * Secured fields render inside Adyen's iframes, out of reach of this page's
 * CSS: in dark mode their text colours have to be passed in as `styles`.
 */
export function securedFieldStyles(theme: Theme): Record<string, unknown> | undefined {
  if (theme !== "dark") return undefined;
  return {
    base: { color: "#eef1f6", caretColor: "#eef1f6" },
    placeholder: { color: "#7b8493" },
    error: { color: "#ff7b88" },
  };
}

// Adyen accepts 5 refused payments in one session; the next payments call
// answers 422 "14_0422" whatever the card (seen on TEST, 2026-10-16).
export const SESSION_REFUSAL_LIMIT = 5;

/** Adyen's answer when a session takes no more payments: closed (0422) or expired (0423). */
export function closesSession(failure: unknown): boolean {
  const errorCode = valueAt(failure, "cause.errorCode");
  return errorCode === "14_0422" || errorCode === "14_0423";
}

/** Expired (0423): its order expired with it, so only a new checkout can pay. */
export function expiredSession(failure: unknown): boolean {
  return valueAt(failure, "cause.errorCode") === "14_0423";
}

export function flagEmoji(countryCode: string): string {
  return String.fromCodePoint(
    ...countryCode
      .toUpperCase()
      .split("")
      .map((letter) => 127397 + letter.charCodeAt(0)),
  );
}

export function minorExponent(currency: string): number {
  return ZERO_DECIMAL_CURRENCIES.has(currency.toUpperCase()) ? 0 : 2;
}

// This is a TEST playground: sdkData, sessionData and other frontend callback
// payloads are shown in full; nothing here is a real credential, and
// truncating them only hides useful debug information.
export function recordSafe(value: unknown, depth = 0): unknown {
  if (depth > 5) return "[depth limited]";
  if (Array.isArray(value)) return value.slice(0, 30).map((entry) => recordSafe(entry, depth + 1));
  if (!value || typeof value !== "object") return value;
  const output: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    output[key] = recordSafe(entry, depth + 1);
  }
  return output;
}
