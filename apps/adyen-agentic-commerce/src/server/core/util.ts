// Spec: knowledge/components/adyen-agentic-commerce.md
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { isIPv6 } from "node:net";

export function newId(prefix: string, bytes = 9): string {
  return `${prefix}_${randomBytes(bytes).toString("base64url")}`;
}

export function secret(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function sha256b64url(value: string): string {
  return createHash("sha256").update(value).digest("base64url");
}

export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

// Key order must not change a request's fingerprint, or a retried body would look different.
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

export function json(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...headers },
  });
}

// UCP's published artifacts (profile, schemas, transport descriptions): shared caching for at
// least 60 s and never no-store, with an ETag so a cached copy revalidates cheaply.
export function published(request: Request, body: unknown): Response {
  const text = JSON.stringify(body);
  const etag = `"${sha256(text).slice(0, 32)}"`;
  const headers = {
    "content-type": "application/json",
    "cache-control": "public, max-age=300",
    etag,
  };
  // RFC 9110 §13.1.2: If-None-Match compares weakly, so W/"x" matches "x". A compressing edge
  // weakens the ETag on the way out, and clients send it back in that form.
  const asked =
    request.headers
      .get("if-none-match")
      ?.split(",")
      .map((t) => t.trim().replace(/^W\//, "")) ?? [];
  if (asked.includes(etag) || asked.includes("*"))
    return new Response(null, { status: 304, headers });
  return new Response(text, { status: 200, headers });
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Agents, OAuth clients, Adyen and the store's pages post bodies before any sign-in, so an unbounded
// one would be held whole as bytes, text and parsed tree. The largest real body, a 20,000-character
// Code Mode run with every character escaped as \uXXXX, stays well under this.
export const JSON_BODY_MAX_BYTES = 256 * 1024;

// A body's text, or undefined past `max` bytes. A declared Content-Length is checked before
// reading; the bytes are also counted as they arrive, so a chunked body or one longer than it
// declared is cut off at the cap.
export async function boundedText(
  request: Request,
  max: number = JSON_BODY_MAX_BYTES,
): Promise<string | undefined> {
  const declared = request.headers.get("content-length");
  if (declared !== null && !(Number(declared) <= max)) return undefined;
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => undefined);
      return undefined;
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

// A body over the cap answers as malformed JSON does: undefined, which every caller refuses.
export async function readJson(request: Request): Promise<unknown> {
  const text = await boundedText(request);
  if (text === undefined) return undefined;
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export function formatMoney(minor: number, currency = "EUR"): string {
  return new Intl.NumberFormat("en-IE", { style: "currency", currency }).format(minor / 100);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: string | null | undefined): value is string =>
  Boolean(value && UUID.test(value));

// The key a limit counts a caller by: its address, or for IPv6 the /64 it belongs to, since one
// host holds a whole prefix (the Ask limits, the console and the passkey challenges).
export function clientKey(address: string): string {
  if (!isIPv6(address)) return address;
  const [head = "", tail] = address.toLowerCase().split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups =
    tail === undefined
      ? left
      : [...left, ...Array(8 - left.length - right.length).fill("0"), ...right];
  return `${groups
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ""))
    .join(":")}::/64`;
}
