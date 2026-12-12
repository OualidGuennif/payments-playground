// Spec: knowledge/components/adyen-agentic-commerce.md
// What every part of the authorization server shares: its records and error, lifetimes, the issuer
// and the resources it serves, the scopes a request asks for, the spending limit.
import type { JSONWebKeySet } from "jose";
import { config } from "../core/config";
import { count, database, put, removeExpired } from "../core/db";
import { sha256b64url } from "../core/util";
import { DEFAULT_SCOPES, isScope, type Scope } from "./scopes";

export type Client = {
  clientId: string;
  kind: "metadata-document" | "registered";
  name: string;
  redirectUris: string[];
  authMethod: "private_key_jwt" | "none";
  // Absent on clients stored before the device grant: they keep the authorization code only.
  grantTypes?: string[];
  jwksUri?: string;
  jwks?: JSONWebKeySet;
  clientUri?: string;
  fetchedAt: string;
};

export type Grant = {
  id: string;
  clientId: string;
  clientName: string;
  // The account that approved it; grants made before accounts have none and authenticate nothing.
  customerId?: string;
  scopes: Scope[];
  spendLimit: number;
  spent: number;
  // When the shopper last approved this budget in a consent that widened the grant: `spent`
  // counts the payments started since, and an older one no longer moves it (ADR-031, decision 5).
  budgetSince?: string;
  revoked: boolean;
  // Consent, token and first request are three facts; the account shows which ones happened.
  createdAt: string;
  tokenIssuedAt?: string;
  firstUsedAt?: string;
  lastUsedAt?: string;
};

// A consent request: from /oauth/authorize (redirectUri, PKCE) or from a device code (device).
export type AuthRequest = {
  id: string;
  clientId: string;
  clientName: string;
  redirectUri?: string;
  device?: string;
  scopes: Scope[];
  state?: string;
  codeChallenge?: string;
  resources?: string[];
  expiresAt: number;
  // A hash of the address or session that started it, never the address itself.
  from?: string;
};

export const DEVICE_GRANT = "urn:ietf:params:oauth:grant-type:device_code";
export const DEFAULT_GRANT_TYPES = ["authorization_code", "refresh_token"];
export const DEVICE_TTL = 600;
export const DEVICE_INTERVAL = 5;
// Device requests kept at once, expired ones included until they are pruned.
export const DEVICE_REQUESTS_MAX = 1000;
// Live device requests one address, or one client, may hold: a TV or a CLI starts one at a time,
// so neither can take the whole store (F4). The store's own agent starts its requests in-process
// for many shoppers under one client: it has a reserve above the cap instead.
export const DEVICE_REQUESTS_PER_ADDRESS = 10;
export const DEVICE_REQUESTS_PER_CLIENT = 20;
export const DEVICE_REQUESTS_RESERVE = 200;
// Consent requests kept at once; expired and answered ones are pruned before each new one.
export const AUTH_REQUESTS_MAX = 1000;
// Open consent requests one address or session may hold. Under the agents' limit one address could
// start 2,400 in a request's 600 s and hold the whole store; a shopper signs in with one or two.
export const AUTH_REQUESTS_PER_ADDRESS = 20;
// Agents one account connects at once (grants not revoked); a shopper connects a handful.
export const ACTIVE_GRANTS_PER_ACCOUNT = 100;

export type DeviceRequest = {
  id: string;
  clientId: string;
  clientName: string;
  userCode: string;
  scopes: Scope[];
  resources?: string[];
  expiresAt: number;
  interval: number;
  lastPollMs?: number;
  status: "pending" | "approved" | "denied" | "used";
  grantId?: string;
  grantedScopes?: Scope[];
  // A hash of the address that started it, never the address itself; none for the store's agent.
  from?: string;
};

export type Code = {
  id: string;
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  grantId: string;
  scopes: Scope[];
  resources?: string[];
  expiresAt: number;
  used: boolean;
  // Set once tokens were issued for the code: only then is its reuse a theft (RFC 6749 §4.1.2).
  redeemed?: boolean;
};

export type Token = {
  id: string;
  kind: "access" | "refresh";
  clientId: string;
  grantId: string;
  scopes: Scope[];
  // RFC 8707: where the token may be used; absent means every resource the store serves.
  resources?: string[];
  expiresAt: number;
  revoked: boolean;
  // Set when a refresh replaced this refresh token: only then is its return a theft (RFC 9700
  // §4.14.2). One revoked at /oauth/revoke is not.
  rotated?: boolean;
};

export type Auth = { token: Token; grant: Grant; accessToken: string };

export class OAuthError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

// PAP 1.0 §4.1: a Company may refuse an assertion living over 5 minutes, never one within them.
export const MAX_ASSERTION_LIFETIME = 300;
export const ASSERTION_SKEW = 60;
export const ACCESS_TTL = 3600;
export const REFRESH_TTL = 30 * 24 * 3600;
// EUR 1000: the most an agent may spend, whether set at consent or on the account page.
export const SPEND_LIMIT_MAX = 100_000;
export const nowSec = () => Math.floor(Date.now() / 1000);
export const issuer = () => config().publicOrigin;
// Loopback client documents are accepted only while the store itself runs on a loopback origin.
export const devOrigin = () => isLoopback(new URL(issuer()));

// RFC 8707: the store serves two protected resources, its UCP REST API at the origin and its MCP
// endpoint. A value names one when it is the same URI after RFC 3986 normalisation, so the
// origin's trailing slash is the origin, while a query, a fragment or another path is not.
const servedResources = () => [issuer(), `${issuer()}/mcp`, `${issuer()}/mcp/code`];

function servedResource(value: string): string | undefined {
  let href: string;
  try {
    href = new URL(value).href;
  } catch {
    return undefined;
  }
  return servedResources().find((r) => new URL(r).href === href);
}

// The resource parameters of a request, as served resources without repeats; none leaves the
// token good at both. Anything else is invalid_target, so no code or token is ever issued for it.
export function requestedResources(values: string[]): string[] | undefined {
  if (!values.length) return undefined;
  const resources = new Set<string>();
  for (const value of values) {
    const resource = servedResource(value);
    if (!resource)
      throw new OAuthError("invalid_target", `${value} is not a resource this store serves`);
    resources.add(resource);
  }
  return [...resources];
}

// At the token endpoint a client may narrow to resources it was granted, never reach another one.
export function grantedResources(
  granted: string[] | undefined,
  values: string[],
): string[] | undefined {
  const asked = requestedResources(values);
  if (!asked) return granted;
  if (granted && asked.some((r) => !granted.includes(r)))
    throw new OAuthError("invalid_target", "The grant was not issued for that resource");
  return asked;
}

export function isLoopback(url: URL) {
  return url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
}

// The scope parameter as known scopes without repeats, or the refusal's description. PAP 1.0
// §4.7 binds a PAP agent (a URL client that signs) to send scope. Any other MCP client that sends
// none, registered or a public URL client, gets the default set, as RFC 6749 §3.3 allows, since
// generic hosts often leave it out.
export function requestedScopes(param: string | null, client: Client): Scope[] | string {
  const requested = (param ?? "").split(" ").filter(Boolean);
  if (!requested.length && client.authMethod === "private_key_jwt")
    return "A sign-in request must carry scope (PAP 1.0 §4.7)";
  const unknown = requested.filter((s) => !isScope(s));
  if (unknown.length) return `Unknown scope: ${unknown.join(" ")}`;
  return [...new Set(requested.length ? (requested as Scope[]) : DEFAULT_SCOPES)];
}

// A limit that is not a number reads as no budget: NaN would compare false and never cap.
export const limitOf = (amount: number) =>
  Number.isFinite(amount) ? Math.max(0, Math.min(Math.round(amount), SPEND_LIMIT_MAX)) : 0;

// Every consent request, from /oauth/authorize or a user code, is kept through here. Anyone can
// start one, so the expired and answered ones (expiresAt 0) go first. Each address or session
// holds a small share, so one alone cannot fill the store; a caller with many addresses can, and
// the cap still bounds the store, at the cost of new sign-ins during that flood. False when the
// store or the caller's share is full and nothing was kept.
export function storeAuthRequest(request: AuthRequest, address: string): boolean {
  removeExpired("auth_requests", nowSec());
  if (count("auth_requests") >= AUTH_REQUESTS_MAX) return false;
  const from = sha256b64url(`auth-request:${address}`).slice(0, 22);
  const held =
    database()
      .query<{ n: number }, { from: string }>(
        "select count(*) as n from docs where collection = 'auth_requests' and json_extract(data, '$.from') = $from",
      )
      .get({ from })?.n ?? 0;
  if (held >= AUTH_REQUESTS_PER_ADDRESS) return false;
  put("auth_requests", request.id, { ...request, from });
  return true;
}
