// Spec: knowledge/components/platform-package.md
// Framework-free on purpose: base-api.ts runs these before Elysia sees a request, the Next proxy runs
// the Basic Auth check before a page renders, and the tests call them on plain Requests.
import { isIP } from "node:net";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function fromBase64(value: string): Uint8Array {
  const normalized = value.replaceAll("-", "+").replaceAll("_", "/");
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
}

async function hmac(secret: string, value: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return toBase64Url(new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(value))));
}

export async function signedValue(secret: string, value: string): Promise<string> {
  return `${toBase64Url(encoder.encode(value))}.${await hmac(secret, value)}`;
}

export async function verifySignedValue(
  secret: string,
  signed: string | undefined,
): Promise<string | undefined> {
  if (!signed) return undefined;
  const [encoded, signature] = signed.split(".");
  if (!encoded || !signature) return undefined;
  let value: string;
  try {
    value = decoder.decode(fromBase64(encoded));
  } catch {
    return undefined;
  }
  const expected = await hmac(secret, value);
  const left = encoder.encode(signature);
  const right = encoder.encode(expected);
  if (left.byteLength !== right.byteLength) return undefined;
  let difference = 0;
  for (let index = 0; index < left.length; index++) difference |= left[index] ^ right[index];
  return difference === 0 ? value : undefined;
}

export interface CookieOptions {
  httpOnly: boolean;
  secure: boolean;
  maxAge: number;
}

/** The cookies a request carried, and the Set-Cookie lines issued in answer to it. */
export class CookieJar {
  readonly #values = new Map<string, string>();
  readonly #issued = new Map<string, string>();

  constructor(request: Request) {
    for (const part of (request.headers.get("cookie") ?? "").split(";")) {
      const separator = part.indexOf("=");
      if (separator < 1) continue;
      const name = part.slice(0, separator).trim();
      const raw = part
        .slice(separator + 1)
        .trim()
        .replace(/^"(.*)"$/, "$1");
      try {
        this.#values.set(name, decodeURIComponent(raw));
      } catch {
        this.#values.set(name, raw);
      }
    }
  }

  get(name: string): string | undefined {
    return this.#values.get(name);
  }

  /** Every cookie the request carried (and this jar set since), by name. */
  entries(): Array<[string, string]> {
    return [...this.#values.entries()];
  }

  set(name: string, value: string, options: CookieOptions): void {
    this.#values.set(name, value);
    const attributes = [
      `${name}=${encodeURIComponent(value)}`,
      `Max-Age=${options.maxAge}`,
      "Path=/",
      ...(options.httpOnly ? ["HttpOnly"] : []),
      ...(options.secure ? ["Secure"] : []),
      "SameSite=Strict",
    ];
    this.#issued.set(name, attributes.join("; "));
  }

  get issued(): string[] {
    return [...this.#issued.values()];
  }
}

export interface SessionContext {
  id: string;
  csrfToken: string;
}

function isSecure(request: Request): boolean {
  return new URL(request.url).protocol === "https:";
}

/**
 * How long a visitor session lasts, counted from its minting and never extended: the cookie's
 * Max-Age for the browser, and the age past which the server replaces it (ADR-026).
 */
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

// The signed value is "<id>:<minted, epoch ms>". A value without a minting time, as sessions had
// before ADR-026, has no age to check and is replaced like an expired one.
function liveSessionId(value: string | undefined, now: number): string | undefined {
  const [id, minted, ...rest] = (value ?? "").split(":");
  if (!id || rest.length || !/^\d{1,15}$/.test(minted ?? "")) return undefined;
  return now - Number(minted) < SESSION_MAX_AGE_SECONDS * 1000 ? id : undefined;
}

export async function ensureSession(
  request: Request,
  jar: CookieJar,
  signingSecret: string,
  now = Date.now(),
): Promise<SessionContext> {
  const secure = isSecure(request);
  let sessionId = liveSessionId(
    await verifySignedValue(signingSecret, jar.get("adyen_session")),
    now,
  );
  if (!sessionId) {
    sessionId = crypto.randomUUID();
    jar.set("adyen_session", await signedValue(signingSecret, `${sessionId}:${now}`), {
      httpOnly: true,
      secure,
      maxAge: SESSION_MAX_AGE_SECONDS,
    });
  }
  return { id: sessionId, csrfToken: ensureCsrfToken(request, jar) };
}

/**
 * The double-submit token, issued when the request carried none. It needs no
 * secret, so a page response can carry it before the page's first POST.
 */
export function ensureCsrfToken(request: Request, jar: CookieJar): string {
  let csrfToken = jar.get("adyen_csrf");
  if (!csrfToken) {
    csrfToken = crypto.randomUUID();
    jar.set("adyen_csrf", csrfToken, {
      httpOnly: false,
      secure: isSecure(request),
      maxAge: 60 * 60 * 24,
    });
  }
  return csrfToken;
}

// "localhost" and "127.0.0.1" are the same loopback host for local dev
// purposes, but the browser's Origin header and a hand-set PUBLIC_ORIGIN
// rarely agree on which spelling to use, normalize both to one form so
// switching between them doesn't trip the check below.
function normalizeHost(host: string): string {
  return host.replace(/^localhost(?=:|$)/, "127.0.0.1");
}

// Host-only comparison (scheme ignored: Render terminates TLS and forwards
// over plain http internally). Accepts the host the request actually arrived
// on as well as the configured PUBLIC_ORIGIN, PUBLIC_ORIGIN is a fixed env
// var, so a renamed service, a custom domain or a www/non-www visit would
// otherwise 403 real users even though the request is genuinely same-origin.
export function sameOriginHost(request: Request, publicOrigin: string, origin: string): boolean {
  const requestHosts = [
    request.headers.get("x-forwarded-host"),
    request.headers.get("host"),
    new URL(request.url).host,
  ];
  const allowedHosts = new Set(
    [new URL(publicOrigin).host, ...requestHosts]
      .filter((host): host is string => Boolean(host))
      .map((host) => normalizeHost(host.split(",")[0].trim())),
  );
  try {
    return allowedHosts.has(normalizeHost(new URL(origin).host));
  } catch {
    return false;
  }
}

/**
 * The origin the shopper's browser is actually on, for `returnUrl` and the
 * 3DS `origin` field. PUBLIC_ORIGIN is right in a deployment, but locally the
 * same app is reached on its documented port, on Next's default 3000 or on a
 * tunnel, and a redirect back to the wrong one lands on a dead page. Only a
 * same-origin Origin header is trusted, and in a deployment only PUBLIC_ORIGIN
 * itself: the Host and X-Forwarded-Host a caller sends could name any site, and
 * a payment link's returnUrl would send its payers there (ADR-008).
 */
export function requestOrigin(request: Request, publicOrigin: string): string {
  const origin = request.headers.get("origin");
  if (!origin) return publicOrigin;
  const local = LOOPBACK_HOSTS.has(new URL(publicOrigin).hostname);
  const trusted = local
    ? sameOriginHost(request, publicOrigin, origin)
    : URL.canParse(origin) && new URL(origin).origin === new URL(publicOrigin).origin;
  return trusted ? new URL(origin).origin : publicOrigin;
}

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

/**
 * The caller's address as the platform saw it, for the rate limit and
 * `shopperIP`. Render puts Cloudflare in front of every public web service:
 * Cloudflare writes CF-Connecting-IP over any copy the caller sent, but only
 * appends to X-Forwarded-For, whose first entry is the caller's to write. So
 * CF-Connecting-IP wins; without it (a local run) the last X-Forwarded-For
 * entry, the one the nearest proxy appended (Next.js sets the socket's address
 * when none came); then the connection. Never the first entry of a longer
 * chain, and never a value that is not an address. The agentic store, which
 * does not import this package, applies the same rule in its `clientIp`.
 */
export function clientAddress(request: Request, remoteAddress?: string): string | undefined {
  const nearest = request.headers.get("x-forwarded-for")?.split(",").pop();
  for (const candidate of [request.headers.get("cf-connecting-ip"), nearest, remoteAddress]) {
    // A dual-stack socket reports an IPv4 shopper as ::ffff:a.b.c.d.
    const ip = candidate?.trim().replace(/^::ffff:(?=\d{1,3}(\.\d{1,3}){3}$)/i, "");
    if (ip && isIP(ip)) return ip;
  }
  return undefined;
}

/**
 * The shopper's IP, for Adyen's risk checks (`shopperIP` on /payments): the
 * same client address the rate limit counts.
 */
export const shopperIp = clientAddress;

function json(body: unknown, status: number, headers: Record<string, string> = {}): Response {
  return Response.json(body, { status, headers });
}

/**
 * The 403 for a mutation that fails the CSRF checks, otherwise undefined.
 * Checked before ensureSession, so a rejected request never issues cookies. A
 * first visit's POST can race the page's own GET /api/bootstrap; answering it
 * with a fresh token replaced the one bootstrap had just set, and the next
 * POST failed with a stale header.
 */
export function csrfRejection(
  request: Request,
  jar: CookieJar,
  publicOrigin: string,
): Response | undefined {
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(request.method)) return undefined;
  // The real protection: a double-submit token the browser only ever
  // exposes to same-origin script, backed by SameSite=Strict on the
  // session cookie. A genuine cross-site attacker can't read either.
  const cookieToken = jar.get("adyen_csrf");
  const headerToken = request.headers.get("x-csrf-token");
  if (!cookieToken || !headerToken || cookieToken !== headerToken) {
    return json({ error: "CSRF validation failed." }, 403);
  }
  const origin = request.headers.get("origin");
  if (origin && !sameOriginHost(request, publicOrigin, origin)) {
    return json({ error: "Cross-origin request rejected." }, 403);
  }
  return undefined;
}

export function preferredProfileCookieName(appId: string): string {
  return `adyen_profile_${appId}`;
}

export async function readPreferredProfile(
  jar: CookieJar,
  appId: string,
  signingSecret: string,
): Promise<string | undefined> {
  return await verifySignedValue(signingSecret, jar.get(preferredProfileCookieName(appId)));
}

export async function writePreferredProfile(
  request: Request,
  jar: CookieJar,
  appId: string,
  profileId: string,
  signingSecret: string,
): Promise<void> {
  jar.set(preferredProfileCookieName(appId), await signedValue(signingSecret, profileId), {
    httpOnly: true,
    secure: isSecure(request),
    maxAge: 60 * 60 * 24 * 365,
  });
}

// ADR-024: one HttpOnly cookie per stored profile holds the browser key that opens it. Script on
// the page never reads it, and the server never keeps it.
const PROFILE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** At most this many stored profiles per browser: each costs a cookie and a decryption. */
export const MAX_PROFILES_PER_BROWSER = 10;

function profileKeyCookieName(appId: string, profileId: string): string {
  return `adyen_key_${appId}_${profileId}`;
}

/** The browser keys a request carried, by profile id; anything malformed is ignored. */
export function readProfileKeys(jar: CookieJar, appId: string): Map<string, string> {
  const prefix = profileKeyCookieName(appId, "");
  const keys = new Map<string, string>();
  for (const [name, value] of jar.entries()) {
    const profileId = name.startsWith(prefix) ? name.slice(prefix.length) : "";
    if (!PROFILE_ID.test(profileId) || !value) continue;
    keys.set(profileId, value);
    if (keys.size === MAX_PROFILES_PER_BROWSER) break;
  }
  return keys;
}

export function writeProfileKey(
  request: Request,
  jar: CookieJar,
  appId: string,
  profileId: string,
  key: string,
  maxAge: number,
): void {
  jar.set(profileKeyCookieName(appId, profileId), key, {
    httpOnly: true,
    secure: isSecure(request),
    maxAge,
  });
}

export function forgetProfileKey(
  request: Request,
  jar: CookieJar,
  appId: string,
  profileId: string,
): void {
  jar.set(profileKeyCookieName(appId, profileId), "", {
    httpOnly: true,
    secure: isSecure(request),
    maxAge: 0,
  });
}

interface RateBucket {
  count: number;
  resetsAt: number;
}

// A bucket's key holds the path, which the caller writes: a segment longer than any id this
// suite issues (a UUID is 36 characters) counts as one, so long made-up paths do not grow the map
// by their size (F21). Ids keep their own buckets, since visitors behind one address poll
// different orders' timelines; the client's own bucket over all its paths is what stops a flood
// of fresh ids from skipping the limit or growing the map without end (F16). It is fifty times
// the per-path limit because one office or carrier address can hold a whole workshop: an open
// inspector polls its timeline about 24 times a minute, so 6,000 leaves room for some 250 of them.
function routeOf(pathname: string): string {
  return pathname
    .split("/")
    .map((segment) => (segment.length > 64 ? ":long" : segment))
    .join("/");
}

/**
 * Per client and path, and per client over all its paths (fifty times the per-path limit); answers
 * the 429 once a client is over either, otherwise undefined.
 */
export function rateLimiter(
  maxRequests = 120,
  windowMs = 60_000,
): (request: Request) => Response | undefined {
  const buckets = new Map<string, RateBucket>();
  let sweptAt = 0;
  const over = (key: string, limit: number, now: number): Response | undefined => {
    const bucket = buckets.get(key);
    if (!bucket || bucket.resetsAt <= now) {
      // At 50,000 buckets the oldest goes before a new one is made, so the map never holds more;
      // dropping one can only hand back allowance.
      if (!bucket && buckets.size >= 50_000) buckets.delete(buckets.keys().next().value!);
      buckets.set(key, { count: 1, resetsAt: now + windowMs });
      return undefined;
    }
    bucket.count += 1;
    if (bucket.count <= limit) return undefined;
    const retryAfter = String(Math.ceil((bucket.resetsAt - now) / 1000));
    return json({ error: "Rate limit exceeded." }, 429, { "Retry-After": retryAfter });
  };
  return (request) => {
    // An IPv6 /64 is one client, as for Basic Auth: one host draws its addresses from a whole /64.
    const client = clientKey(clientAddress(request) ?? "local");
    const now = Date.now();
    // The client's bucket first: a refused request makes no bucket for its path.
    const refused =
      over(client, maxRequests * 50, now) ??
      over(`${client}:${routeOf(new URL(request.url).pathname)}`, maxRequests, now);
    // Expired buckets go at most once a second, so a map full of live ones is not rescanned on
    // every request.
    if (buckets.size > 5_000 && now - sweptAt >= 1_000) {
      sweptAt = now;
      for (const [bucketKey, value] of buckets) {
        if (value.resetsAt <= now) buckets.delete(bucketKey);
      }
    }
    return refused;
  };
}

/**
 * The Content-Security-Policy of every page and API answer (ADR-035). Adyen's recommended
 * configuration for Adyen Web names the script, style and font hosts and leaves frames, images,
 * connections and form posts open: the issuer's 3D Secure page, the wallets' sheets and the
 * redirects come from hosts nobody can list, which is what broke the first policy one host at a
 * time (ADR-005). Added to Adyen's list (ADR-035 says why for each): the app's own origin;
 * inline scripts and styles, since the pages are prerendered and carry no nonce; Apple's SDK and
 * its button's font, which Adyen Web loads for Apple Pay; the two sandbox Click to Pay SDKs the
 * card form loads; data: and blob: images; and three directives default-src does not cover.
 * `next dev` also evaluates code, which production never may.
 * The agentic app builds without this package and keeps the same text in its own
 * `src/lib/csp.ts`; security.test.ts holds the two equal.
 */
export function contentSecurityPolicy(dev = process.env.NODE_ENV !== "production"): string {
  const scripts = [
    "'self'",
    "'unsafe-inline'",
    ...(dev ? ["'unsafe-eval'"] : []),
    "*.adyen.com",
    "pay.google.com",
    "*.payments-amazon.com",
    "*.paypal.com",
    "*.ratepay.com",
    "*.cash.app",
    "applepay.cdn-apple.com",
    "sandbox.src.mastercard.com",
    "sandbox-assets.secure.checkout.visa.com",
  ];
  return [
    "default-src 'self'",
    `script-src ${scripts.join(" ")}`,
    "style-src 'self' 'unsafe-inline' *.cash.app",
    "font-src 'self' cash-f.squarecdn.com applepay.cdn-apple.com",
    "frame-src *",
    "img-src * data: blob:",
    "connect-src *",
    "form-action *",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/** Also listed in each app's next.config.ts headers(), which covers the pages. */
export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "X-Frame-Options": "DENY",
  "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
  "Content-Security-Policy": contentSecurityPolicy(),
  // One year, without includeSubDomains or preload (owner's decision, AEI-18). Browsers ignore it
  // on a plain-HTTP answer, so local dev on 127.0.0.1 is unaffected.
  "Strict-Transport-Security": "max-age=31536000",
};

// A route may answer with a stricter policy than the pages' (a feedback screenshot's
// "default-src 'none'; sandbox"); only one that starts by denying everything is kept.
const STRICTER_POLICY = /^default-src 'none'(;|$)/;

export function applySecurityHeaders(headers: Headers): void {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    if (name === "Content-Security-Policy" && STRICTER_POLICY.test(headers.get(name) ?? ""))
      continue;
    headers.set(name, value);
  }
}

const BASIC_AUTH_REALM = 'Basic realm="Adyen TEST Playground"';
const BASIC_AUTH_TRIES = 10;
const BASIC_AUTH_WINDOW_MS = 15 * 60_000;
const BASIC_AUTH_CLIENTS = 10_000;
// Wrong passwords per client, in each runtime that checks one (an app's Next proxy, its API): the
// limiter alone never saw them, so the shared password could be guessed at full speed (F47).
const basicAuthFailures = new Map<string, RateBucket>();
let basicAuthSweptAt = 0;

/**
 * The key a client's tries count under: its address, or the /64 of an IPv6 one, since a single
 * host is routinely given a whole /64 to draw addresses from.
 */
export function clientKey(address: string): string {
  if (isIP(address) !== 6) return address;
  const [head = "", tail] = address.toLowerCase().split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups =
    tail === undefined
      ? left
      : [...left, ...Array(8 - left.length - right.length).fill("0"), ...right];
  return `${groups
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/, ""))
    .join(":")}::/64`;
}

function countBasicAuthFailure(client: string, now: number): void {
  const bucket = basicAuthFailures.get(client);
  if (bucket && bucket.resetsAt > now) {
    bucket.count += 1;
    return;
  }
  // Re-inserted, so the map's order stays oldest window first.
  basicAuthFailures.delete(client);
  basicAuthFailures.set(client, { count: 1, resetsAt: now + BASIC_AUTH_WINDOW_MS });
  if (basicAuthFailures.size <= BASIC_AUTH_CLIENTS) return;
  if (now - basicAuthSweptAt >= 1_000) {
    basicAuthSweptAt = now;
    for (const [key, value] of basicAuthFailures)
      if (value.resetsAt <= now) basicAuthFailures.delete(key);
  }
  for (const key of basicAuthFailures.keys()) {
    if (basicAuthFailures.size <= BASIC_AUTH_CLIENTS) break;
    basicAuthFailures.delete(key);
  }
}

/**
 * The 401 to answer with when PLAYGROUND_BASIC_AUTH_* is set and the request
 * does not carry those credentials, otherwise undefined; the 429 once a
 * client sent ten wrong ones in fifteen minutes. Each app's Next proxy runs it
 * before a page renders and base-api.ts before the API, so no page or route is
 * public by omission.
 */
export function basicAuthChallenge(request: Request, now = Date.now()): Response | undefined {
  const username = process.env.PLAYGROUND_BASIC_AUTH_USER;
  const password = process.env.PLAYGROUND_BASIC_AUTH_PASSWORD;
  if (!username || !password) return undefined;
  const path = new URL(request.url).pathname;
  if (path === "/healthz" || path === "/api/health") return undefined;
  const client = clientKey(clientAddress(request) ?? "local");
  const failures = basicAuthFailures.get(client);
  if (failures && failures.resetsAt > now && failures.count >= BASIC_AUTH_TRIES) {
    // Refused unread, the right password included: an answer that told them apart would let the
    // guessing go on at full speed.
    const retryAfter = String(Math.ceil((failures.resetsAt - now) / 1000));
    return new Response("Too many tries", { status: 429, headers: { "Retry-After": retryAfter } });
  }
  const header = request.headers.get("authorization");
  let decoded = "";
  try {
    decoded = header?.startsWith("Basic ") ? atob(header.slice(6)) : "";
  } catch {
    decoded = "";
  }
  if (decoded === `${username}:${password}`) return undefined;
  // A first visit sends no header: only a wrong password counts as a try.
  if (header) countBasicAuthFailure(client, now);
  // Sent on every 401, so a browser asks again after a wrong password.
  return new Response(header ? "Invalid authentication" : "Authentication required", {
    status: 401,
    headers: { "WWW-Authenticate": BASIC_AUTH_REALM },
  });
}
