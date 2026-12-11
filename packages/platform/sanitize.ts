import type { JsonValue } from "./types.ts";

// This is a TEST-only playground: sessionData, sdkData, encrypted card blobs
// and similar fields are opaque ciphertext or fixture data, not real secrets,
// and hiding them defeats the whole point of the debug inspector. Only true
// infrastructure credentials, which would let someone call Adyen as this
// merchant, stay redacted, regardless of environment.
const DROP_KEYS = ["apikey", "authorization", "basicauth", "password", "rawbody"];

function normalizedKey(key: string): string {
  return key.toLowerCase().replaceAll(/[^a-z0-9]/g, "");
}

export function mask(value: unknown): string {
  const text = String(value ?? "");
  if (!text) return "[empty]";
  if (text.length <= 8) return "••••••••";
  return `${text.slice(0, 4)}…${text.slice(-4)}`;
}

// A recorded payload is often a visitor's own text: a string past this is cut, and nesting past
// this depth is not followed (F15). Adyen's own longest values (a wallet token, sessionData) fit.
export const SANITIZED_STRING_MAX = 32 * 1024;
export const SANITIZED_DEPTH_MAX = 16;

function sanitizeInternal(value: unknown, seen: WeakSet<object>, depth = 0): JsonValue {
  if (value === null || value === undefined) return null;
  if (typeof value === "string")
    return value.length > SANITIZED_STRING_MAX ? `${value.slice(0, SANITIZED_STRING_MAX)}…` : value;
  if (depth >= SANITIZED_DEPTH_MAX && typeof value === "object") return "[depth]";
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Uint8Array) return `[binary ${value.byteLength} bytes]`;

  if (Array.isArray(value)) {
    return value.slice(0, 100).map((entry) => sanitizeInternal(entry, seen, depth + 1));
  }

  if (typeof value === "object") {
    if (seen.has(value)) return "[circular]";
    seen.add(value);
    const output: Record<string, JsonValue> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>).slice(0, 150)) {
      const normalized = normalizedKey(key);
      output[key] = DROP_KEYS.some((sensitive) => normalized.includes(sensitive))
        ? "[redacted]"
        : sanitizeInternal(entry, seen, depth + 1);
    }
    return output;
  }

  return String(value);
}

export function sanitize(value: unknown): JsonValue {
  return sanitizeInternal(value, new WeakSet());
}

// What a recorded call shows to a visitor who did not make it: the fields that tell how a payment
// went, none that tell who paid or let anyone resume the checkout. An allowlist, because the
// payloads carry fields no list of personal ones would name (SEPA and ACH owners and IBANs,
// webhook additionalData).
const SHARED_KEYS = new Set([
  "value",
  "currency",
  "resultcode",
  "refusalreason",
  "refusalreasoncode",
  "pspreference",
  "originalreference",
  "merchantreference",
  "reference",
  "eventcode",
  "success",
  "live",
  "type",
  "brand",
  "paymentmethod",
  "channel",
  "countrycode",
  "shopperlocale",
  "shopperinteraction",
  "recurringprocessingmodel",
  "status",
  "expiresat",
  "errorcode",
  "errortype",
  "isvalid",
]);

/**
 * A recorded payload as another visitor reads it: every key stays, so the flow still reads, and a
 * value stays only under a shared key. The whole key is matched, so a dotted one such as
 * `sepa.ownerName` is hidden.
 */
export function withoutVisitorData(value: JsonValue, key?: string): JsonValue {
  if (value === null) return null;
  if (Array.isArray(value)) return value.map((entry) => withoutVisitorData(entry, key));
  if (typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([name, entry]) => [name, withoutVisitorData(entry, name)]),
    );
  }
  return key !== undefined && SHARED_KEYS.has(normalizedKey(key)) ? value : "[redacted]";
}

export function rejectRawCardData(value: unknown): void {
  if (!value || typeof value !== "object") return;
  const queue: unknown[] = [value];

  while (queue.length) {
    const current = queue.shift();
    if (!current || typeof current !== "object") continue;
    for (const [key, entry] of Object.entries(current as Record<string, unknown>)) {
      const normalized = normalizedKey(key);
      if (
        ["cardnumber", "pan", "cvv", "cvc", "securitycode"].includes(normalized) &&
        typeof entry === "string" &&
        !entry.startsWith("adyenjs_")
      ) {
        throw new Error(
          "Raw card data is forbidden. Use Adyen encrypted fields or a storedPaymentMethodId.",
        );
      }
      if (entry && typeof entry === "object") queue.push(entry);
    }
  }
}
