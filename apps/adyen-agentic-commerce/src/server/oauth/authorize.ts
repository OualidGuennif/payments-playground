// Spec: knowledge/components/adyen-agentic-commerce.md
// The authorization code flow up to the shopper's consent, which also answers a device request.
import { findBy, get, put } from "../core/db";
import { trace } from "../core/trace";
import { newId, secret, sha256 } from "../core/util";
import {
  ACTIVE_GRANTS_PER_ACCOUNT,
  type AuthRequest,
  type Client,
  type Code,
  type Grant,
  isLoopback,
  issuer,
  limitOf,
  nowSec,
  OAuthError,
  requestedResources,
  requestedScopes,
  storeAuthRequest,
} from "./shared";
import { resolveClient, urlOrUndefined } from "./clients";
import { pendingDevice } from "./device";

// RFC 7636 §4.2: an S256 challenge is the base64url SHA-256 of the verifier, 43 characters. The
// token endpoint compares the two, so no other value could ever be redeemed.
const S256_CHALLENGE = /^[A-Za-z0-9_-]{43}$/;
// RFC 6749 sets no length for state. Each request is stored until answered or expired, so state is
// bounded, far above the random value or signed blob a client sends.
const STATE_MAX = 2048;

export type AuthorizeOutcome =
  | { kind: "consent"; requestId: string }
  | { kind: "redirect"; location: string }
  | { kind: "error"; status: number; error: string; description: string };

function errorRedirect(redirectUri: string, error: string, description: string, state?: string) {
  const url = new URL(redirectUri);
  url.searchParams.set("error", error);
  url.searchParams.set("error_description", description);
  if (state) url.searchParams.set("state", state);
  url.searchParams.set("iss", issuer());
  return url.href;
}

// Exact, except that RFC 8252 §7.3 lets a loopback redirect take any port: a native agent listens
// on whichever port is free when it signs in.
function redirectMatches(registered: string, asked: string): boolean {
  if (registered === asked) return true;
  const r = urlOrUndefined(registered);
  const a = urlOrUndefined(asked);
  if (!r || !a || !isLoopback(r) || !isLoopback(a) || a.hash) return false;
  r.port = "";
  a.port = "";
  return r.href === a.href;
}

// `address` is the caller's client address: its share of the consent requests the store holds.
export async function startAuthorization(
  params: URLSearchParams,
  address: string,
): Promise<AuthorizeOutcome> {
  const clientId = params.get("client_id") ?? "";
  const redirectUri = params.get("redirect_uri") ?? "";
  let client: Client;
  try {
    client = await resolveClient(clientId);
  } catch (error) {
    return {
      kind: "error",
      status: 400,
      error: "invalid_client",
      description: (error as Error).message,
    };
  }
  if (!client.redirectUris.some((registered) => redirectMatches(registered, redirectUri))) {
    return {
      kind: "error",
      status: 400,
      error: "invalid_request",
      description: "redirect_uri is not registered",
    };
  }
  const state = params.get("state") ?? undefined;
  // RFC 9700 §4.11.2: anyone can register a client and its redirect_uri, so an error found before
  // the shopper has signed in and seen the consent page is shown here, never redirected, or this
  // store's address would forward any visitor to the client's page. A loopback callback stays on
  // the shopper's own device (RFC 8252 §7.3), so a native agent still gets its error there.
  const callback = urlOrUndefined(redirectUri);
  const redirectErrors =
    callback !== undefined &&
    (callback.protocol === "http:" || callback.protocol === "https:") &&
    isLoopback(new URL(callback.href.replace(/^https:/, "http:")));
  const fail = (error: string, description: string): AuthorizeOutcome =>
    redirectErrors
      ? { kind: "redirect", location: errorRedirect(redirectUri, error, description, state) }
      : { kind: "error", status: 400, error, description };
  if (params.get("response_type") !== "code") return fail("unsupported_response_type", "Only code");
  const challenge = params.get("code_challenge");
  if (!challenge || params.get("code_challenge_method") !== "S256") {
    return fail("invalid_request", "PKCE with S256 is required");
  }
  if (!S256_CHALLENGE.test(challenge))
    return fail("invalid_request", "code_challenge is not an S256 challenge");
  if (state && state.length > STATE_MAX)
    return fail("invalid_request", `state is over ${STATE_MAX} characters`);
  const scopes = requestedScopes(params.get("scope"), client);
  if (typeof scopes === "string") return fail("invalid_scope", scopes);
  let resources: string[] | undefined;
  try {
    resources = requestedResources(params.getAll("resource"));
  } catch (error) {
    return fail("invalid_target", (error as Error).message);
  }
  const request: AuthRequest = {
    id: newId("ar", 18),
    clientId,
    clientName: client.name,
    redirectUri,
    scopes,
    state,
    codeChallenge: challenge,
    resources,
    expiresAt: nowSec() + 600,
  };
  if (!storeAuthRequest(request, address))
    return fail("temporarily_unavailable", "Too many sign-ins in progress; try again later");
  return { kind: "consent", requestId: request.id };
}

export function pendingRequest(
  id: string,
): (AuthRequest & { client: Client | undefined }) | undefined {
  const request = get<AuthRequest>("auth_requests", id);
  if (!request || request.expiresAt < nowSec()) return undefined;
  return { ...request, client: get<Client>("clients", request.clientId) };
}

export function decide(input: {
  requestId: string;
  customerId: string;
  approve: boolean;
  scopes: string[];
  spendLimit: number;
  // Where the shopper decided, for the trace: the house agent's one-click connect names its route.
  via?: string;
}): string {
  if (!input.customerId) throw new OAuthError("access_denied", "Sign in to approve an agent");
  const request = pendingRequest(input.requestId);
  if (!request)
    throw new OAuthError(
      "invalid_request",
      "This sign-in request expired. Start again from your agent.",
    );
  // Never grant more than asked: the shopper may only narrow the requested scopes.
  const scopes = request.scopes.filter((s) => input.scopes.includes(s));
  const approving = input.approve && scopes.length > 0;
  const active = approving
    ? findBy<Grant>("grants", "customerId", input.customerId).filter((g) => !g.revoked)
    : [];
  const held = active
    .filter((g) => g.clientId === request.clientId)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
  // An active grant keeps its client from being dropped (makeRoomForClient), and registering a new
  // client is open to anyone: one account connects a bounded number of agents at once. Refused
  // before the request is used, so the same consent works once the shopper disconnects one; a
  // consent that widens a grant the client already holds is not a new agent.
  if (approving && !held && active.length >= ACTIVE_GRANTS_PER_ACCOUNT)
    throw new OAuthError(
      "access_denied",
      `This account already connects ${ACTIVE_GRANTS_PER_ACCOUNT} agents. Disconnect one on your account page, then approve again.`,
    );
  put("auth_requests", request.id, { ...request, expiresAt: 0 });
  const device = request.device ? pendingDevice(request.device) : undefined;
  if (request.device && !device)
    throw new OAuthError("invalid_request", "This code expired. Ask your agent for a new one.");
  if (!approving) {
    const why = input.approve ? "No scope approved" : "The shopper declined";
    if (device) {
      put("device_requests", device.id, { ...device, status: "denied" });
      return `${issuer()}/device?done=denied`;
    }
    return errorRedirect(request.redirectUri!, "access_denied", why, request.state);
  }
  const limit = limitOf(input.spendLimit);
  // One client holds one grant per account (ADR-031, decision 5): a later consent adds its scopes
  // to that grant, so the shopper has one agent to find and disconnect, not one per sign-in. The
  // budget approved now is what the agent may spend from now on: the count starts again and a
  // payment started earlier no longer moves it (`budgetSince`), so the limit stays the figure the
  // shopper approved. A consent that does not let it pay leaves the budget alone. The code or
  // device answer below still carries this consent's scopes only, never the earlier ones.
  const grant: Grant = held
    ? {
        ...held,
        clientName: request.clientName,
        scopes: [...new Set([...held.scopes, ...scopes])],
        ...(scopes.includes("ucp:pay")
          ? { spendLimit: limit, spent: 0, budgetSince: new Date().toISOString() }
          : {}),
      }
    : {
        id: newId("gr"),
        clientId: request.clientId,
        clientName: request.clientName,
        customerId: input.customerId,
        scopes,
        spendLimit: limit,
        spent: 0,
        revoked: false,
        createdAt: new Date().toISOString(),
      };
  put("grants", grant.id, grant);
  trace({
    channel: "oauth",
    actor: request.clientName,
    method: "CONSENT",
    path: input.via ?? (device ? "/device" : "/oauth/authorize"),
    status: device ? 303 : 302,
    ref: grant.id,
    detail: { scopes, spendLimit: limit, account: input.customerId, widened: held !== undefined },
  });
  // A device code waits for its agent's next poll; a code goes back on the redirect.
  if (device) {
    put("device_requests", device.id, {
      ...device,
      status: "approved",
      grantId: grant.id,
      grantedScopes: scopes,
    });
    return `${issuer()}/device?done=approved`;
  }
  const code = secret();
  put<Code>("codes", sha256(code), {
    id: sha256(code),
    clientId: request.clientId,
    redirectUri: request.redirectUri!,
    codeChallenge: request.codeChallenge!,
    grantId: grant.id,
    scopes,
    resources: request.resources,
    expiresAt: nowSec() + 120,
    used: false,
  });
  const url = new URL(request.redirectUri!);
  url.searchParams.set("code", code);
  if (request.state) url.searchParams.set("state", request.state);
  url.searchParams.set("iss", issuer());
  return url.href;
}
