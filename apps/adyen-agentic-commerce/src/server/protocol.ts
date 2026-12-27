// Spec: knowledge/components/adyen-agentic-commerce.md
// The HTTP edge for agents: rate limit, bearer token, Poppy-Session, UCP headers, idempotency and
// the trace, in front of the UCP operation table (REST under /ucp/v1, JSON-RPC at /mcp).
import { isIP } from "node:net";
import { type AgreedTotal, type ChatPayment, CommerceError } from "./commerce/commerce";
import { config, UCP_VERSION } from "./core/config";
import { database } from "./core/db";
import { credentialFingerprint } from "./core/fingerprint";
import { type Auth, authenticate, issuer, type ResourcePath } from "./oauth/oauth";
import { PapError, type PapSession, verifyPoppy } from "./pap/pap";
import { negotiate, ProfileError, profileFromHeader } from "./ucp/profile";
import { trace } from "./core/trace";
import {
  capabilitiesIncompatible,
  continueUrl,
  IdentityRequired,
  InvalidParams,
  MUTATIONS,
  negotiationRefusal,
  OP_CAPABILITY,
  OPERATIONS,
  type OpResult,
  REQUIRED_SCOPE,
  routeRest,
  ScopeError,
  STORE_CAPABILITIES,
} from "./ucp/ucp";
import { canonicalJson, isRecord, isUuid, json, readJson, sha256 } from "./core/util";
import { readProfile } from "./mcp/account-profile";
import {
  CHECKOUT_MUTATIONS,
  CHECKOUT_TOOLS,
  isCheckoutTool,
  PERSONAL_TOOLS,
  runCheckoutTool,
} from "./mcp/checkout-tools";
import { HOST_TOOLS, PROFILE_TOOL } from "./mcp/mcp-tools";
import { type CallTool, codeTools, runCode, toolAnswerOf, toolResultOf } from "./mcp/codemode";
import {
  handoffHint,
  listResources,
  readResource,
  stylistPromptText,
  WEBMCP_PREFERENCE,
} from "./mcp/widgets";

const WINDOW_MS = 60_000;
const LIMIT = 240;
// A caller can still hold many addresses (an IPv6 prefix, or any header on a run without
// Cloudflare); the map must not grow with them.
const BUCKETS_MAX = 10_000;
const buckets = new Map<string, { start: number; count: number; window: number }>();

// One map for every per-address limit; a caller prefixes its key so each limit counts apart. A
// limit may count over a longer window (the email check's 15 minutes); a minute is the default.
export function rateLimited(key: string, limit = LIMIT, windowMs = WINDOW_MS): number | undefined {
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || now - bucket.start > bucket.window) {
    if (!bucket && buckets.size >= BUCKETS_MAX) {
      for (const [k, b] of buckets) if (now - b.start > b.window) buckets.delete(k);
      // Still full: every address is inside its window, so the oldest one is dropped.
      if (buckets.size >= BUCKETS_MAX) buckets.delete(buckets.keys().next().value!);
    }
    buckets.set(key, { start: now, count: 1, window: windowMs });
    return undefined;
  }
  bucket.count += 1;
  return bucket.count > limit ? Math.ceil((bucket.start + bucket.window - now) / 1000) : undefined;
}

export const trackedRateAddresses = () => buckets.size;

export function publicUrl(request: Request): string {
  const url = new URL(request.url);
  return `${config().publicOrigin}${url.pathname}${url.search}`;
}

// The one client address every per-address limit counts. Render puts Cloudflare in front of every
// public web service: it writes CF-Connecting-IP over any copy the caller sent, but only appends
// to X-Forwarded-For, whose first entry is the caller's to write. So CF-Connecting-IP; without it
// (a local run) the last X-Forwarded-For entry, the one the nearest proxy appended (Next.js sets
// the socket's address when none came); with neither a valid address, one shared "local" client.
// packages/platform's clientAddress applies the same rule; this app does not import it (ADR-012).
export function clientIp(request: Request): string {
  const nearest = request.headers.get("x-forwarded-for")?.split(",").pop();
  for (const candidate of [request.headers.get("cf-connecting-ip"), nearest]) {
    // A dual-stack socket reports an IPv4 client as ::ffff:a.b.c.d.
    const ip = candidate?.trim().replace(/^::ffff:(?=\d{1,3}(\.\d{1,3}){3}$)/i, "");
    if (ip && isIP(ip)) return ip;
  }
  return "local";
}

// RFC 6750 §3 with UCP's realm (the issuer) and RFC 9728's resource_metadata; error only when a
// token was sent, and on 403 the operation's full scope set.
function wwwAuthenticate(resourcePath: string, error?: string, scope?: string) {
  const parts = [
    `realm="${issuer()}"`,
    `resource_metadata="${config().publicOrigin}/.well-known/oauth-protected-resource${resourcePath}"`,
  ];
  if (error) parts.push(`error="${error}"`);
  if (scope) parts.push(`scope="${scope}"`);
  return `Bearer ${parts.join(", ")}`;
}

// UCP's error_response: `ucp` and `messages` only.
function ucpError(code: string, content: string, severity = "requires_buyer_review") {
  return {
    ucp: { version: UCP_VERSION, status: "error" },
    messages: [{ type: "error", code, content, severity }],
  };
}

// UCP over MCP: the HTTP status is the signal, and a JSON-RPC error -32000 says which, never a
// successful result. Refused before the message is read, the request's id is not known: null.
const mcpError = (id: unknown, code: string, content: string, extra: object = {}) =>
  rpcError(id, -32000, content, { code, content, ...extra });

// `site`: the site account of the shopper the store's own agent serves, set in-process only.
// `chat`: that agent's payment, with the total on its shopper's screen, set in-process only too.
type Edge = {
  auth?: Auth;
  session?: PapSession;
  site?: string;
  chat?: ChatPayment;
  actor: string;
  response?: Response;
};

async function edge(request: Request, resourcePath: ResourcePath): Promise<Edge> {
  const mcp = resourcePath !== "";
  const refuse = (response: Response): Edge => ({ actor: "?", response });
  const retry = rateLimited(clientIp(request));
  if (retry) {
    const headers = { "retry-after": String(retry) };
    return refuse(
      mcp
        ? json(
            429,
            mcpError(null, "rate_limited", "Too many requests", { retry_after: retry }),
            headers,
          )
        : json(429, { error: "rate_limited" }, headers),
    );
  }
  const auth = authenticate(request.headers.get("authorization"), resourcePath);
  if (auth === "invalid") {
    const content = "The access token is invalid or expired; sign in again.";
    return refuse(
      json(
        401,
        mcp ? mcpError(null, "identity_required", content) : ucpError("identity_required", content),
        { "www-authenticate": wwwAuthenticate(resourcePath, "invalid_token") },
      ),
    );
  }
  let session: PapSession | undefined;
  try {
    const bearer = auth && { accessToken: auth.accessToken, clientId: auth.token.clientId };
    session = await verifyPoppy(request, publicUrl(request), bearer);
  } catch (error) {
    if (!(error instanceof PapError)) throw error;
    // PAP 1.0 §3.4 keeps version_unsupported one JSON body everywhere; PAP's UCP extension §9
    // gives invalid_session each binding's own error shape.
    if (error.code === "version_unsupported")
      return refuse(json(400, { error: error.code, error_description: error.message }));
    return refuse(
      json(
        error.status,
        mcp
          ? mcpError(null, error.code, error.message)
          : ucpError(error.code, error.message, "unrecoverable"),
      ),
    );
  }
  return {
    auth,
    session,
    actor: auth?.grant.clientName ?? session?.clientName ?? "anonymous agent",
  };
}

// --- idempotency -------------------------------------------------------------------------------

// A body may carry what must not be searchable offline from a stored hash: a credential an old
// client still sends, a contact, an address. Each value under a `credential` key enters the
// stored hash only through a keyed HMAC (core/fingerprint.ts): a different one under the same
// Idempotency-Key is still another body (409).

function withFingerprints(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withFingerprints);
  if (!isRecord(value)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [
      k,
      k === "credential" ? credentialFingerprint(v) : withFingerprints(v),
    ]),
  );
}

// One agent client acts for many accounts (a PAP client_id is the agent product's URL), and MCP
// keys are free-form: a stored answer belongs to the client and the account it was made for.
const actorScope = (auth: Auth) => `${auth.token.clientId}:${auth.grant.customerId ?? "-"}`;

// A stored answer replays for a day; the scope and the key are the caller's to choose, so only
// their digests are kept (F10). Each actor (a client and account, or an unsigned caller) holds a
// share and makes room only among its own answers: no one evicts another's live answer, which a
// retry within the day relies on. Past the table's ceiling a new keyed call is refused, never run
// unrecorded.
export const IDEMPOTENCY_TTL_MS = 24 * 60 * 60_000;
export const IDEMPOTENCY_ROWS_PER_ACTOR = 1000;
export const IDEMPOTENCY_ROWS_MAX = 50_000;

const refusal = (status: number, code: string, content: string): OpResult => ({
  status,
  body: ucpError(code, content, "unrecoverable"),
});

function idempotent(
  actor: string,
  rawScope: string,
  rawKey: string,
  payload: unknown,
  run: () => Promise<OpResult>,
): Promise<OpResult> {
  // The actor's digest leads the stored scope, so its rows are one range of the primary key.
  const owner = sha256(`idempotency-actor:${actor}`).slice(0, 16);
  const scope = `${owner}:${sha256(rawScope)}`;
  const key = sha256(rawKey);
  const hash = sha256(canonicalJson(withFingerprints(payload)));
  const db = database();
  db.query("delete from idempotency where created_at < $before").run({
    before: new Date(Date.now() - IDEMPOTENCY_TTL_MS).toISOString(),
  });
  const row = db
    .query<{ request_hash: string; status: number; response: string }, { s: string; k: string }>(
      "select request_hash, status, response from idempotency where scope = $s and key = $k",
    )
    .get({ s: scope, k: key });
  if (row) {
    if (row.request_hash !== hash)
      return Promise.resolve(
        refusal(
          409,
          "idempotency_key_reused",
          "This Idempotency-Key was used with another request body",
        ),
      );
    return Promise.resolve({ status: row.status, body: JSON.parse(row.response) });
  }
  const held = db.query<{ n: number }, []>("select count(*) as n from idempotency").get()?.n ?? 0;
  if (held >= IDEMPOTENCY_ROWS_MAX)
    return Promise.resolve(
      refusal(503, "temporarily_unavailable", "Too many requests in progress; try again later"),
    );
  return run().then((result) => {
    // A refused token never ran the operation: a retry with a better token must run it.
    if (result.status < 500 && result.status !== 401 && result.status !== 403) {
      db.query(
        "insert or ignore into idempotency (scope, key, request_hash, status, response, created_at) values ($s, $k, $h, $st, $r, $at)",
      ).run({
        s: scope,
        k: key,
        h: hash,
        st: result.status,
        r: JSON.stringify(result.body),
        at: new Date().toISOString(),
      });
      db.query(
        `delete from idempotency where scope > $lo and scope < $hi and rowid not in
           (select rowid from idempotency where scope > $lo and scope < $hi
            order by rowid desc limit $keep)`,
      ).run({ lo: `${owner}:`, hi: `${owner};`, keep: IDEMPOTENCY_ROWS_PER_ACTOR });
    }
    return result;
  });
}

// A conversational checkout call carries a contact or an address and may answer a payment page's
// link: its trace keeps the names of the fields sent and the outcome, never a value.
function quietTrace(params: Record<string, unknown>, body: unknown) {
  const args = isRecord(params.arguments) ? params.arguments : {};
  const result = isRecord(body) && isRecord(body.result) ? body.result : undefined;
  const content = result && isRecord(result.structuredContent) ? result.structuredContent : {};
  const view = isRecord(content.checkout) ? content.checkout : undefined;
  const refusal = isRecord(content.error) ? content.error : undefined;
  return {
    params: { name: params.name, fields: Object.keys(args).filter((k) => k !== "meta") },
    response: {
      step: view?.step,
      status: view?.status,
      refused: refusal?.code ?? (result ? undefined : "not_answered"),
    },
  };
}

const runOp = (
  op: string,
  args: Record<string, unknown>,
  auth: Auth | undefined,
  house: Pick<Edge, "site" | "chat"> = {},
): Promise<OpResult> =>
  guarded(() => OPERATIONS[op]!(args, { auth, site: house.site, chat: house.chat }));

// An operation's refusals as UCP answers; anything else is a fault and goes up.
async function guarded(run: () => Promise<OpResult> | OpResult): Promise<OpResult> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof InvalidParams) {
      return {
        status: error.status,
        body: { ucp: { version: UCP_VERSION, status: "error" }, messages: [error.msg] },
        rpcCode: -32602,
      };
    }
    if (error instanceof CommerceError) {
      return {
        status: error.status,
        body: { ucp: { version: UCP_VERSION, status: "error" }, messages: [error.msg] },
      };
    }
    if (error instanceof ScopeError)
      return {
        status: 403,
        body: ucpError("insufficient_scope", error.message),
        scope: error.scope,
      };
    if (error instanceof IdentityRequired)
      return {
        status: 401,
        body: ucpError("identity_required", error.message),
        scope: error.scope,
      };
    throw error;
  }
}

// --- UCP negotiation ---------------------------------------------------------------------------

// A failed discovery is a transport error (REST status, MCP -32001 with `failure` as its data);
// a capability the profile does not share is a 200 UCP answer (an MCP tool result).
type Refusal = OpResult & { failure?: { code: string; content: string; continue_url: string } };

async function negotiation(profileUrl: string, op: string): Promise<Refusal | undefined> {
  try {
    const shared = await negotiate(profileUrl, STORE_CAPABILITIES);
    if (shared.has(OP_CAPABILITY[op]!)) return undefined;
    return { status: 200, body: capabilitiesIncompatible(op) };
  } catch (error) {
    if (!(error instanceof ProfileError)) throw error;
    return refusalOf(error, op);
  }
}

const refusalOf = (error: ProfileError, op: string): Refusal => ({
  status: error.status,
  body: negotiationRefusal(op, error.code, error.message),
  failure: { code: error.code, content: error.message, continue_url: continueUrl(op) },
});

// --- REST --------------------------------------------------------------------------------------

export async function handleRest(request: Request, path: string): Promise<Response> {
  const e = await edge(request, "");
  const url = new URL(request.url);
  const finish = (
    status: number,
    body: unknown,
    headers: Record<string, string> = {},
    op = "?",
  ) => {
    trace({
      channel: "ucp-rest",
      actor: e.actor,
      method: request.method,
      path: url.pathname,
      status,
      ref: refOf(body),
      detail: { op, response: body },
    });
    return json(status, body, headers);
  };
  if (e.response) {
    trace({
      channel: "ucp-rest",
      actor: e.actor,
      method: request.method,
      path: url.pathname,
      status: e.response.status,
      ref: null,
      detail: { refused: true },
    });
    return e.response;
  }
  const route = routeRest(request.method, path);
  if (!route)
    return finish(404, {
      ucp: { version: UCP_VERSION, status: "error" },
      messages: [
        {
          type: "error",
          code: "not_found",
          content: "Unknown UCP route",
          severity: "unrecoverable",
        },
      ],
    });
  let agent: string | undefined;
  try {
    agent = profileFromHeader(request.headers.get("ucp-agent"));
    if (agent === undefined)
      throw new ProfileError("invalid_profile_url", 'UCP-Agent: profile="<url>" is required');
  } catch (error) {
    if (!(error instanceof ProfileError)) throw error;
    return finish(
      error.status,
      negotiationRefusal(route.op, error.code, error.message),
      {},
      route.op,
    );
  }
  const requestId = request.headers.get("request-id");
  if (!requestId) {
    return finish(
      400,
      {
        ucp: { version: UCP_VERSION, status: "error" },
        messages: [
          {
            type: "error",
            code: "missing_header",
            content: "Request-Id is required",
            severity: "unrecoverable",
          },
        ],
      },
      {},
      route.op,
    );
  }
  const body = request.method === "GET" ? {} : await readJson(request);
  if (body === undefined || !isRecord(body))
    return finish(
      400,
      {
        ucp: { version: UCP_VERSION, status: "error" },
        messages: [
          {
            type: "error",
            code: "invalid_json",
            content: "Body must be a JSON object",
            severity: "unrecoverable",
          },
        ],
      },
      {},
      route.op,
    );
  const args = route.bodyKey ? { ...route.args, [route.bodyKey]: body } : route.args;
  const headers: Record<string, string> = { "request-id": requestId };
  const key = request.headers.get("idempotency-key");
  if (MUTATIONS.has(route.op) && !isUuid(key)) {
    return finish(
      400,
      {
        ucp: { version: UCP_VERSION, status: "error" },
        messages: [
          {
            type: "error",
            code: "missing_idempotency_key",
            content: "Idempotency-Key (UUID) is required on this request",
            severity: "unrecoverable",
          },
        ],
      },
      headers,
      route.op,
    );
  }
  // After the cheap checks, before the operation and its idempotency record: a refused
  // negotiation never ran, so it is never replayed for the key.
  const refusal = await negotiation(agent, route.op);
  if (refusal) return finish(refusal.status, refusal.body, headers, route.op);
  let result: OpResult;
  if (MUTATIONS.has(route.op) && isUuid(key)) {
    const actor = `rest:${e.auth ? actorScope(e.auth) : agent}`;
    result = await idempotent(
      actor,
      `${actor}:${route.op}:${String(args.id ?? "")}`,
      key,
      body,
      () => runOp(route.op, args, e.auth),
    );
  } else {
    result = await runOp(route.op, args, e.auth);
  }
  if (result.status === 403)
    headers["www-authenticate"] = wwwAuthenticate(
      "",
      "insufficient_scope",
      result.scope ?? REQUIRED_SCOPE[route.op],
    );
  if (result.status === 401) headers["www-authenticate"] = wwwAuthenticate("");
  return finish(result.status, result.body, headers, route.op);
}

function refOf(body: unknown): string | null {
  return isRecord(body) && typeof body.id === "string" ? body.id : null;
}

// --- MCP (streamable HTTP, JSON responses) -----------------------------------------------------

const PROTOCOLS = ["2025-11-25", "2025-06-18", "2025-03-26"];

const rpc = (id: unknown, result: unknown) => ({ jsonrpc: "2.0", id, result });
const rpcError = (id: unknown, code: number, message: string, data?: unknown) => ({
  jsonrpc: "2.0",
  id: id ?? null,
  error: data === undefined ? { code, message } : { code, message, data },
});

export async function handleMcp(request: Request): Promise<Response> {
  if (request.method !== "POST")
    return json(405, rpcError(null, -32000, "Use POST"), { allow: "POST" });
  return serveMcp(request, await edge(request, "/mcp"));
}

// The store's own Ask agent (knowledge/components/ask-agent.md) reaches the same handler
// in-process, never through a route. Without a token it is a guest exactly as a signed-out PAP
// agent is; with its shopper's grant token, that token is checked like any other, so the house
// agent holds no privilege of its own. Its per-address limits are the Ask agent's. `site` is the
// account its shopper is signed in to on the site, if any: what a guest call brings here
// and a request from outside cannot, so the shopper's chat still changes a checkout their
// account took (ADR-031, decision 6). `agreed` is the total on the shopper's screen for the checkout
// it pays: every call from here carries `chat`, so one that names no total pays nothing.
export async function handleHouseMcp(
  request: Request,
  guest: PapSession,
  site?: string,
  agreed?: AgreedTotal,
): Promise<Response> {
  if (request.method !== "POST")
    return json(405, rpcError(null, -32000, "Use POST"), { allow: "POST" });
  const auth = authenticate(request.headers.get("authorization"), "/mcp");
  if (auth === "invalid")
    return serveMcp(request, {
      actor: guest.clientName,
      response: json(
        401,
        mcpError(null, "identity_required", "The access token is invalid or expired."),
      ),
    });
  const chat = { agreed };
  return auth
    ? serveMcp(request, { auth, chat, actor: auth.grant.clientName })
    : serveMcp(request, { session: guest, site, chat, actor: guest.clientName });
}

// Code Mode (knowledge/components/code-mode.md): the same identity as /mcp, a second resource.
// The agent's code runs in a sandbox; each store call it makes is a tools/call on serveMcp with
// this request's identity and headers, counted against the same per-address limit, so the code
// can do nothing its caller could not do one call at a time.
const CODE_RUNS_PER_MINUTE = 10;

export async function handleCodeMcp(request: Request): Promise<Response> {
  if (request.method !== "POST")
    return json(405, rpcError(null, -32000, "Use POST"), { allow: "POST" });
  const e = await edge(request, "/mcp/code");
  const refused = (response: Response) => {
    trace({
      channel: "mcp",
      actor: e.actor,
      method: "POST",
      path: "/mcp/code",
      status: response.status,
      ref: null,
      detail: { refused: true },
    });
    return response;
  };
  if (e.response) return refused(e.response);
  if (!e.auth && !e.session)
    return refused(
      json(401, mcpError(null, "identity_required", "Sign in to use the store's tools"), {
        "www-authenticate": wwwAuthenticate("/mcp/code"),
      }),
    );
  const message = await readJson(request);
  if (!isRecord(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string")
    return json(400, rpcError(null, -32600, "Invalid JSON-RPC request"));
  const { id, method } = message;
  const params = isRecord(message.params) ? message.params : {};
  if (id === undefined) return new Response(null, { status: 202 });
  switch (method) {
    case "initialize": {
      const asked =
        typeof params.protocolVersion === "string" ? params.protocolVersion : PROTOCOLS[0]!;
      return json(
        200,
        rpc(id, {
          protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: {
            name: "atelier-velune-code-mode",
            title: "Atelier Velune, Code Mode",
            version: "1.0.0",
          },
          instructions: `Atelier Velune demo store on Adyen TEST, as code. Write one async arrow function per task: call search to read the tool list, then execute to call the store's tools through codemode.<tool>(args) and return only what you need. Paying is not available here: use complete_checkout on the store's /mcp endpoint. ${WEBMCP_PREFERENCE}`,
        }),
      );
    }
    case "ping":
      return json(200, rpc(id, {}));
    case "tools/list":
      return json(200, rpc(id, { tools: codeTools() }));
    case "tools/call": {
      const name = String(params.name ?? "");
      if (name !== "search" && name !== "execute")
        return json(200, rpcError(id, -32602, `Unknown tool ${name}`));
      const args = isRecord(params.arguments) ? params.arguments : {};
      // Each run holds the main thread for up to half a second: fewer runs than requests.
      const wait = rateLimited(`code:${clientIp(request)}`, CODE_RUNS_PER_MINUTE);
      if (wait)
        return json(
          429,
          mcpError(id, "rate_limited", "Too many Code Mode runs", { retry_after: wait }),
          { "retry-after": String(wait) },
        );
      const callTool: CallTool = async (tool, toolArgs) => {
        const retry = rateLimited(clientIp(request));
        if (retry)
          return {
            ok: false,
            code: "rate_limited",
            message: `Too many requests; retry in ${retry} s.`,
          };
        const headers = new Headers(request.headers);
        headers.delete("content-length");
        headers.set("content-type", "application/json");
        const inner = new Request(`${config().publicOrigin}/mcp`, {
          method: "POST",
          headers,
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "tools/call",
            params: { name: tool, arguments: toolArgs },
          }),
        });
        const response = await serveMcp(inner, e);
        return toolAnswerOf(await response.json().catch(() => undefined));
      };
      const run = await runCode(name, args.code, callTool);
      trace({
        channel: "mcp",
        actor: e.actor,
        method: "tools/call",
        path: "/mcp/code",
        status: 200,
        ref: null,
        detail: {
          tool: name,
          ok: run.ok,
          error: run.ok ? undefined : run.code,
          calls: run.calls,
          chars: typeof args.code === "string" ? args.code.length : 0,
        },
      });
      return json(200, rpc(id, toolResultOf(run)));
    }
    default:
      return json(200, rpcError(id, -32601, `Method ${method} not found`));
  }
}

// Whose stored answers a key reaches: a token's client and account, a Session's client and user,
// or no one in particular.
const actorOf = (e: Edge): string =>
  e.auth ? actorScope(e.auth) : e.session ? `pap:${e.session.clientId}:${e.session.sub}` : "guest";

async function serveMcp(request: Request, e: Edge): Promise<Response> {
  const refused = (response: Response) => {
    trace({
      channel: "mcp",
      actor: e.actor,
      method: "POST",
      path: "/mcp",
      status: response.status,
      ref: null,
      detail: { refused: true },
    });
    return response;
  };
  if (e.response) return refused(e.response);
  // A caller with no token is a guest, whatever the client (ADR-031): it shops as a guest does on
  // REST, and the operation that needs an account says so itself. A 401 here would make an MCP
  // host start OAuth before its shopper has seen a single piece.
  const message = await readJson(request);
  if (!isRecord(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
    return json(400, rpcError(null, -32600, "Invalid JSON-RPC request"));
  }
  const { id, method } = message;
  const params = isRecord(message.params) ? message.params : {};
  if (id === undefined) return new Response(null, { status: 202 });
  const reply = (body: unknown, status = 200, headers: Record<string, string> = {}) => {
    trace({
      channel: "mcp",
      actor: e.actor,
      method,
      path:
        method === "tools/call"
          ? String(params.name)
          : method === "resources/read"
            ? String(params.uri)
            : "/mcp",
      status,
      ref:
        isRecord(body) && isRecord(body.result) && isRecord(body.result.structuredContent)
          ? refOf(body.result.structuredContent)
          : null,
      // A widget document is the same for everyone and about 20 KB: the log keeps its size only.
      detail:
        method === "tools/call" && isCheckoutTool(String(params.name))
          ? quietTrace(params, body)
          : {
              params,
              response:
                method === "resources/read" && isRecord(body) && isRecord(body.result)
                  ? { contents: "widget document", bytes: JSON.stringify(body.result).length }
                  : body,
            },
    });
    return json(status, body, headers);
  };
  switch (method) {
    case "initialize": {
      const asked =
        typeof params.protocolVersion === "string" ? params.protocolVersion : PROTOCOLS[0]!;
      return reply(
        rpc(id, {
          protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
          capabilities: {
            tools: { listChanged: false },
            resources: { listChanged: false },
            prompts: { listChanged: false },
          },
          serverInfo: {
            name: "atelier-velune-ucp",
            title: "Atelier Velune (UCP demo store)",
            version: "1.0.0",
          },
          instructions: `Boutique demo fashion store Atelier Velune on Adyen TEST (fictional products, no real money moves, prices in EUR minor units). If a shopper asks vaguely for styling advice without a category, item or budget, ask at most two short questions (occasion and preferred colours). As soon as they name an item, category or budget, or ask to browse, call search_catalog right away so the interactive product carousel renders. When a tool returns a carousel or bag widget, keep chat text brief and do not repeat raw JSON or every option shown in the widget. Browsing, the bag and a checkout need no sign-in: never ask the shopper to sign in first, and when a tool answers that sign-in is needed (an order, a saved card), say why in a few words and let the sign-in step run. Add only items the shopper chose using real variant ids from the catalogue, and keep reusing their active cart or checkout id (including changes made by hand in the widget). To check out in the conversation use the checkout steps: begin_checkout (the first time, ask the shopper once whether to sign in, create an account or continue as a guest, and pass mode), set_checkout_contact, list_delivery_options and select_delivery_option, set_checkout_destination when the option ships (an account may pick a saved place: list_saved_addresses, then address_id), apply_welcome_offer only when the checkout's welcome_offer.status is available and the shopper wants it, then say the total and call prepare_payment with it: the answer holds a payment page link the shopper opens to pay by any method. An opened page is not a payment: get_checkout_status says when Adyen confirmed it; the paid lines then leave the cart by themselves, never remove them yourself. Keep the checkout_id and the latest revision. A shopper may instead pay on Atelier Velune at continue_url, or with a card saved on their account through complete_checkout (sign-in with ucp:pay), naming the total and the card brand and last digits first. If requires_escalation, share continue_url, and over budget also share agent_budget.manage_url (or /account#cards when no card is saved yet). Never ask for card numbers, CVC or passwords, and never pay twice for one checkout. ${WEBMCP_PREFERENCE}`,
        }),
      );
    }
    case "ping":
      return reply(rpc(id, {}));
    case "tools/list":
      return reply(rpc(id, { tools: [...HOST_TOOLS, ...CHECKOUT_TOOLS] }));
    // MCP Apps: the UI resources the carousel and bag tools name (ADR-017).
    case "resources/list":
      return reply(rpc(id, { resources: listResources() }));
    case "resources/templates/list":
      return reply(rpc(id, { resourceTemplates: [] }));
    case "resources/read": {
      const found = readResource(params.uri);
      return reply(
        found ? rpc(id, found) : rpcError(id, -32002, "Resource not found", { uri: params.uri }),
      );
    }
    case "prompts/list":
      return reply(
        rpc(id, {
          prompts: [
            {
              name: "personal-stylist",
              title: "Atelier Velune personal stylist",
              description:
                "Shop Atelier Velune like a boutique adviser using the UCP tools and interactive carousel and bag widgets.",
            },
          ],
        }),
      );
    case "prompts/get": {
      if (params.name !== "personal-stylist")
        return reply(rpcError(id, -32602, "Prompt not found", { name: params.name }));
      return reply(
        rpc(id, {
          description: "Boutique personal stylist instructions for Atelier Velune.",
          messages: [{ role: "user", content: { type: "text", text: stylistPromptText() } }],
        }),
      );
    }
    case "tools/call": {
      const name = String(params.name ?? "");
      const answer = (result: OpResult) => {
        if (result.rpcCode !== undefined)
          return reply(rpcError(id, result.rpcCode, "Invalid params", result.body));
        if (result.status === 401 || result.status === 403) {
          const [msg] = (result.body as { messages: { code: string; content: string }[] }).messages;
          const scope = result.scope ?? REQUIRED_SCOPE[name];
          // A host that speaks ChatGPT's contract turns a tool error carrying the challenge into
          // its sign-in step; an HTTP 401 would make it drop the whole connection's guest access
          // (ADR-031, decision 4). Its keys choose this shape and nothing else.
          const hosted =
            isRecord(params._meta) &&
            Object.keys(params._meta).some((k) => k.startsWith("openai/"));
          if (hosted) {
            const challenge = wwwAuthenticate("/mcp", "insufficient_scope", scope);
            const sentence = msg!.content.replaceAll('"', "'");
            return reply(
              rpc(id, {
                content: [{ type: "text", text: msg!.content }],
                isError: true,
                _meta: {
                  "mcp/www_authenticate": [`${challenge}, error_description="${sentence}"`],
                },
              }),
            );
          }
          // UCP identity linking over MCP: the same status and challenge as REST.
          const challenge =
            result.status === 403
              ? wwwAuthenticate("/mcp", "insufficient_scope", scope)
              : wwwAuthenticate("/mcp");
          return reply(mcpError(id, msg!.code, msg!.content), result.status, {
            "www-authenticate": challenge,
          });
        }
        // A hand-over to the site carries the WebMCP hint beside the body, never inside it.
        const hint = handoffHint(result.body);
        return reply(
          rpc(id, {
            content: [
              { type: "text", text: JSON.stringify(result.body) },
              ...(hint ? [{ type: "text", text: hint }] : []),
            ],
            structuredContent: result.body,
            isError: result.status >= 400,
          }),
        );
      };
      if (name === PROFILE_TOOL.name) return answer(await guarded(() => readProfile(e.auth)));
      // The conversational checkout's tools are no UCP operation: no negotiation, their own
      // answers. A step that changes something is answered once per idempotency-key; a contact
      // or an address enters the stored hash only through the keyed fingerprint.
      if (isCheckoutTool(name)) {
        const sent = isRecord(params.arguments) ? params.arguments : {};
        const sentMeta = isRecord(sent.meta) ? sent.meta : {};
        const sentKey = sentMeta["idempotency-key"];
        const { meta: _sentMeta, ...sentPayload } = sent;
        const who = actorOf(e);
        const run = () => guarded(() => runCheckoutTool(name, sent, e.auth));
        return answer(
          CHECKOUT_MUTATIONS.has(name) &&
            typeof sentKey === "string" &&
            (who !== "guest" || isUuid(sentKey))
            ? await idempotent(
                `mcp:${who}`,
                `mcp:${who}:${name}:${String(sent.checkout_id ?? "")}`,
                sentKey,
                PERSONAL_TOOLS.has(name) ? { credential: sentPayload } : sentPayload,
                run,
              )
            : await run(),
        );
      }
      if (!OPERATIONS[name]) return reply(rpcError(id, -32602, `Unknown tool ${name}`));
      const args = isRecord(params.arguments) ? params.arguments : {};
      const meta = isRecord(args.meta) ? args.meta : {};
      // meta["ucp-agent"] is optional here (deviation: generic MCP clients send none); when the
      // HTTP header names a profile too, both must be the same URL (PAP's UCP extension).
      let refusal: Refusal | undefined;
      try {
        const fromHeader = profileFromHeader(request.headers.get("ucp-agent"));
        const declared = meta["ucp-agent"];
        const fromMeta = isRecord(declared) ? declared.profile : undefined;
        if (declared !== undefined && typeof fromMeta !== "string")
          throw new ProfileError("invalid_profile_url", 'meta["ucp-agent"].profile must be a URL');
        if (fromHeader !== undefined && fromMeta !== undefined && fromHeader !== fromMeta)
          throw new ProfileError(
            "invalid_profile_url",
            "UCP-Agent and meta name different profiles",
          );
        const profileUrl = (fromMeta as string | undefined) ?? fromHeader;
        if (profileUrl !== undefined) refusal = await negotiation(profileUrl, name);
      } catch (error) {
        if (!(error instanceof ProfileError)) throw error;
        refusal = refusalOf(error, name);
      }
      if (refusal?.failure)
        return reply(rpcError(id, -32001, "UCP negotiation failed", refusal.failure));
      if (refusal)
        return reply(
          rpc(id, {
            content: [{ type: "text", text: JSON.stringify(refusal.body) }],
            structuredContent: refusal.body,
          }),
        );
      const key = typeof meta["idempotency-key"] === "string" ? meta["idempotency-key"] : undefined;
      // A signed-out call belongs to its Session's client and User ID. A guest with neither is
      // no one in particular: its key is honoured only as a UUID, which no other caller sends by
      // chance, so one guest never gets the cart another guest's key made.
      const actor = actorOf(e);
      const scope = `mcp:${actor}:${name}:${String(args.id ?? "")}`;
      const { meta: _meta, ...payload } = args;
      const result =
        MUTATIONS.has(name) && key !== undefined && (actor !== "guest" || isUuid(key))
          ? await idempotent(`mcp:${actor}`, scope, key, payload, () =>
              runOp(name, args, e.auth, e),
            )
          : await runOp(name, args, e.auth, e);
      return answer(result);
    }
    default:
      return reply(rpcError(id, -32601, `Method ${method} not found`));
  }
}
