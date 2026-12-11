// Spec: knowledge/components/platform-package.md
import { Elysia, status } from "elysia";
import type { AppId, ProfileSecrets, TimelineEntry } from "./types.ts";
import { loadServerConfig, type ServerConfig } from "./config.ts";
import { Repository } from "./storage.ts";
import { PROFILE_KEY_MAX_AGE_SECONDS, ProfileStore } from "./profiles.ts";
import { Analytics, countryFrom, parseActivity, type Visit } from "./analytics.ts";
import { ConsoleSessions } from "./console-auth.ts";
import { type ConsoleFigures, consoleRoutes } from "./console-api.ts";
import {
  applySecurityHeaders,
  basicAuthChallenge,
  clientAddress,
  clientKey,
  CookieJar,
  csrfRejection,
  ensureSession,
  forgetProfileKey,
  MAX_PROFILES_PER_BROWSER,
  rateLimiter,
  readPreferredProfile,
  readProfileKeys,
  writePreferredProfile,
  writeProfileKey,
} from "./security.ts";
import { sanitize, withoutVisitorData } from "./sanitize.ts";
import { shopperReferenceFor } from "./shopper.ts";

export interface PlatformContext {
  appId: AppId;
  config: ServerConfig;
  repository: Repository;
  profiles: ProfileStore;
  /** Cookieless visitor counts in the app's database (ADR-036). */
  analytics: Analytics;
  /** The owner's /console sign-ins (ADR-036). */
  consoleSessions: ConsoleSessions;
}

/** The analytics' view of a request: its client key, browser and Cloudflare country. The address
 *  itself goes no further than the HMAC. */
export function visitOf(request: Request): Visit {
  return {
    client: clientKey(clientAddress(request) ?? "local"),
    userAgent: request.headers.get("user-agent") ?? "",
    country: countryFrom(request.headers.get("cf-ipcountry")),
  };
}

/** Counts one test (a session, a payment, a link) for the visitor; never fails the payment. */
export function countTest(context: Pick<PlatformContext, "analytics">, request: Request): void {
  try {
    context.analytics.transaction(visitOf(request));
  } catch {
    // A count that cannot be written is lost; the test itself goes on.
  }
}

// One jar per request, shared by the security pass in serveSecurely and the route handlers, so a
// cookie a handler sets reaches the response the same way the session cookies do.
const jars = new WeakMap<Request, CookieJar>();
// `crypto.randomUUID()` in profiles.ts.
const PROFILE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function cookiesOf(request: Request): CookieJar {
  let jar = jars.get(request);
  if (!jar) {
    jar = new CookieJar(request);
    jars.set(request, jar);
  }
  return jar;
}

type RequestBody = Record<string, unknown> | undefined;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error ?? "");
}

/** The shared routes; each app chains its own onto the returned instance. `consoleFigures` adds an
 *  app's own numbers to the console's analytics answer. */
export function createPlatformApi(context: PlatformContext, consoleFigures?: ConsoleFigures) {
  const { appId } = context;
  // The context is read inside each handler: it opens its database on first use, not when an
  // app's API module loads, so `next build` workers never open the file at the same time.
  return (
    new Elysia()
      .onError(({ code, error, request }) => {
        if (code === "NOT_FOUND") return Response.json({ error: "Not found." }, { status: 404 });
        if (code === "PARSE")
          return Response.json({ error: "Invalid JSON body." }, { status: 400 });
        const correlationId = request.headers.get("x-correlation-id") ?? crypto.randomUUID();
        const message = errorMessage(error);
        context.repository.audit({
          appId,
          correlationId,
          action: `${request.method} ${new URL(request.url).pathname}`,
          outcome: "error",
          payload: { message },
        });
        return Response.json(
          { error: message || "Unexpected server error.", correlationId },
          { status: 500 },
        );
      })
      .get("/api/health", () => ({
        status: "ok",
        app: appId,
        environment: "TEST",
        versions: {
          next: "16.5.0",
          elysia: "1.4.32",
          adyenWeb: "6.48.1",
          checkoutApi: "v72",
          adyenNode: "32.3.0",
        },
        now: new Date().toISOString(),
      }))
      .get("/healthz", () => ({ status: "ok", app: appId }))
      .get("/api/bootstrap", async ({ request }) => {
        const jar = cookiesOf(request);
        await ensureSession(request, jar, context.config.signingSecret);
        const keys = readProfileKeys(jar, appId);
        const available = await context.profiles.listFor(keys);
        const preferred = await readPreferredProfile(jar, appId, context.config.signingSecret);
        const selected = available.find((profile) => profile.id === preferred) ?? available[0];
        const secrets = await context.profiles.getSecrets(selected.id, keys);
        return {
          appId,
          environment: "TEST" as const,
          warning:
            "TEST ENVIRONMENT ONLY, Do not enter or upload production credentials. All variables, endpoints and payment flows are exclusively for Adyen TEST.",
          profile: selected,
          profiles: available,
          // Adyen client keys are publishable by design and are required by Web
          // Components. API/HMAC/basic-auth secrets never leave the server.
          clientKey: secrets?.clientKey?.startsWith("test_") ? secrets.clientKey : null,
          publicOrigin: context.config.publicOrigin,
          webhookUrl: `${context.config.publicOrigin}/webhook`,
          // Only whether a key exists, so settings can say if webhooks will verify.
          webhookHmacConfigured: Boolean(secrets?.hmacKey),
        };
      })
      // A stored profile is listed, chosen, used and deleted only by the browser holding its key
      // (ADR-024); for any other browser it does not exist, and the default profile answers.
      .get("/api/profiles", async ({ request }) => ({
        profiles: await context.profiles.listFor(readProfileKeys(cookiesOf(request), appId)),
      }))
      .post("/api/profiles", async ({ body, request }) => {
        const jar = cookiesOf(request);
        if (readProfileKeys(jar, appId).size >= MAX_PROFILES_PER_BROWSER) {
          return status(409, {
            error: `This browser already holds ${MAX_PROFILES_PER_BROWSER} profiles; delete one first.`,
          });
        }
        const input = body as RequestBody;
        const label = typeof input?.label === "string" ? input.label : "";
        const secrets = (input?.secrets ?? {}) as ProfileSecrets;
        const { profile, key } = await context.profiles.save(label, secrets);
        writeProfileKey(request, jar, appId, profile.id, key, PROFILE_KEY_MAX_AGE_SECONDS);
        // The new profile is the one in use, as after choosing it.
        await writePreferredProfile(request, jar, appId, profile.id, context.config.signingSecret);
        context.repository.audit({
          appId,
          correlationId: profile.id,
          action: "profile.create",
          outcome: "success",
          payload: { profileId: profile.id, label: profile.label },
        });
        return status(201, { profile });
      })
      .post("/api/profiles/preferred", async ({ body, request }) => {
        const input = body as RequestBody;
        const profileId = typeof input?.profileId === "string" ? input.profileId : undefined;
        const keys = readProfileKeys(cookiesOf(request), appId);
        const profile = profileId ? await context.profiles.getPublic(profileId, keys) : undefined;
        if (!profile) return status(404, { error: "Unknown profile." });
        await writePreferredProfile(
          request,
          cookiesOf(request),
          appId,
          profile.id,
          context.config.signingSecret,
        );
        context.repository.audit({
          appId,
          correlationId: profile.id,
          action: "profile.preferred",
          outcome: "success",
          payload: { profileId: profile.id },
        });
        return { profile };
      })
      .delete("/api/profiles/:id", async ({ params, request }) => {
        const id = params.id;
        // A saved profile's id is a random UUID (profiles.ts): anything else names none, and is
        // answered before any work. The path is any caller's to choose, so only a delete that
        // removed a profile is audited; a miss writes nothing (F21).
        if (!PROFILE_ID.test(id)) return status(404, { error: "Profile not found." });
        const jar = cookiesOf(request);
        const deleted = await context.profiles.delete(id, readProfileKeys(jar, appId));
        if (deleted) {
          forgetProfileKey(request, jar, appId, id);
          context.repository.forgetAwaitingWebhooks(id);
        }
        if (!deleted) return status(404, { error: "Profile not found." });
        context.repository.audit({
          appId,
          correlationId: id,
          action: "profile.delete",
          outcome: "success",
          payload: { profileId: id },
        });
        return { deleted: true };
      })
      .post("/api/callbacks", async ({ body, request }) => {
        const input = body as RequestBody;
        const correlationId = typeof input?.correlationId === "string" ? input.correlationId : "";
        const name = typeof input?.name === "string" ? input.name : "";
        if (!CORRELATION_ID.test(correlationId) || !CALLBACK_NAME.test(name)) {
          return status(400, { error: "correlationId and name are required." });
        }
        const payload = sanitize(input?.payload);
        // Counted in bytes as stored: a string's length counts UTF-16 units, a third of some.
        if (new TextEncoder().encode(JSON.stringify(payload)).byteLength > CALLBACK_PAYLOAD_MAX) {
          return status(413, { error: "The callback payload is too large." });
        }
        // Adyen Web's events are the visitor's own: only the session that made a correlation id
        // adds to its timeline, which every visitor's Back Office draws (F11, F15).
        if (!(await visitorMade(context, request, correlationId))) {
          return status(404, { error: "Unknown correlationId." });
        }
        const at = typeof input?.occurredAt === "string" ? Date.parse(input.occurredAt) : NaN;
        const id = context.repository.recordCallback({
          appId,
          correlationId,
          name,
          payload,
          occurredAt: Number.isFinite(at) ? new Date(at).toISOString() : undefined,
        });
        return status(201, { id });
      })
      .get("/api/timeline/:correlationId", async ({ params, request }) => ({
        entries: await visitorTimeline(context, request, params.correlationId),
      }))
      // The browser's views and visible time (ADR-036): CSRF and the rate limit already ran.
      .post("/api/activity", ({ body, request }) => {
        const activity = parseActivity(body);
        if (!activity) return status(400, { error: "Send kind, path and activeSec only." });
        context.analytics.record(visitOf(request), activity);
        return new Response(null, { status: 204 });
      })
      .use(consoleRoutes(context, consoleFigures))
  );
}

export function createPlatformContext(appId: AppId): PlatformContext {
  let config: ServerConfig | undefined;
  let repository: Repository | undefined;
  let profiles: ProfileStore | undefined;
  let analytics: Analytics | undefined;
  let consoleSessions: ConsoleSessions | undefined;
  const context: PlatformContext = {
    appId,
    get config() {
      config ??= loadServerConfig(appId);
      return config;
    },
    get repository() {
      repository ??= new Repository(context.config.databasePath);
      return repository;
    },
    get analytics() {
      analytics ??= new Analytics(context.repository.database);
      return analytics;
    },
    get consoleSessions() {
      consoleSessions ??= new ConsoleSessions(context.repository.database);
      return consoleSessions;
    },
    get profiles() {
      profiles ??= new ProfileStore({
        database: context.repository.database,
        databasePath: context.config.databasePath,
        appId,
        defaultProfile: context.config.defaultProfile,
        defaultSecrets: context.config.defaultSecrets,
      });
      return profiles;
    },
  };
  return context;
}

// A correlation id is a UUID this server minted, or an order reference; a callback is one of Adyen
// Web's event names. Both are bounded so a row stays small.
const CORRELATION_ID = /^[A-Za-z0-9_.:-]{1,100}$/;
const CALLBACK_NAME = /^[A-Za-z][A-Za-z0-9_.:-]{0,63}$/;
// An Adyen Web event is a few KiB; with 50 rows an order and 5,000 others the table stays small.
const CALLBACK_PAYLOAD_MAX = 16 * 1024;

// The largest real body, a payment's state.data with a wallet token, stays well under this; anyone
// may post to /webhook and /api/*, and an unbounded body is held whole before any check (F15).
export const REQUEST_BODY_MAX_BYTES = 256 * 1024;

// A body's bytes, or undefined past `max`: a declared length is checked first, and the bytes are
// counted as they arrive, so a chunked body is cut off at the cap.
async function boundedBody(request: Request, max: number): Promise<ArrayBuffer | undefined> {
  const declared = request.headers.get("content-length");
  if (declared !== null && !(Number(declared) <= max)) return undefined;
  const reader = request.body?.getReader();
  if (!reader) return new ArrayBuffer(0);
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
  const whole = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    whole.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return whole.buffer;
}

interface Handles {
  handle(request: Request): Promise<Response> | Response;
}

/** An upload route's larger body cap, and how many tries an hour one client may make at it. */
export interface UploadRoute {
  readonly maxBytes: number;
  readonly perHour: number;
}

/**
 * The fetch handler every Next route file exports: the rate limit, Basic Auth
 * and, on /api/*, CSRF and the session run before Elysia routes the request;
 * the cookies issued and the security headers are added to whatever it answers.
 * A POST to one of `uploads` (an exact path) takes that route's cap instead of
 * REQUEST_BODY_MAX_BYTES, after its own hourly limit and the CSRF check, so no
 * large body is read for a request that would be refused anyway.
 */
export function serveSecurely(
  app: Handles,
  context: { readonly config: { signingSecret: string; publicOrigin: string } },
  uploads: Readonly<Record<string, UploadRoute>> = {},
): (request: Request) => Promise<Response> {
  const limit = rateLimiter();
  const uploadLimits = new Map(
    Object.entries(uploads).map(([path, route]) => [path, rateLimiter(route.perHour, 3_600_000)]),
  );
  return async (incoming) => {
    // The limit first, so a request without the password counts too.
    const early = limit(incoming) ?? basicAuthChallenge(incoming);
    if (early) return finish(early, []);
    let request = incoming;
    const path = new URL(incoming.url).pathname;
    const upload = incoming.method === "POST" ? uploads[path] : undefined;
    if (upload) {
      const refused =
        uploadLimits.get(path)?.(incoming) ??
        csrfRejection(incoming, cookiesOf(incoming), context.config.publicOrigin);
      if (refused) return finish(refused, []);
    }
    // A GET or HEAD body is never read by a route; any other is bounded before one is.
    if (incoming.body !== null && incoming.method !== "GET" && incoming.method !== "HEAD") {
      // The cap counts the bytes as sent: a compressed body would grow past it once inflated.
      const encoding = incoming.headers.get("content-encoding")?.trim().toLowerCase();
      if (encoding && encoding !== "identity")
        return finish(Response.json({ error: "Send the body uncompressed." }, { status: 415 }), []);
      const bytes = await boundedBody(incoming, upload?.maxBytes ?? REQUEST_BODY_MAX_BYTES).catch(
        () => undefined,
      );
      if (!bytes)
        return finish(
          Response.json({ error: "The request body is too large." }, { status: 413 }),
          [],
        );
      // The length is the one just counted; the client's headers no longer describe the body.
      const headers = new Headers(incoming.headers);
      headers.delete("content-length");
      headers.delete("transfer-encoding");
      request = new Request(incoming.url, {
        method: incoming.method,
        headers,
        body: bytes,
        signal: incoming.signal,
      });
    }
    const jar = cookiesOf(request);
    if (path.startsWith("/api/")) {
      const rejected = csrfRejection(request, jar, context.config.publicOrigin);
      if (rejected) return finish(rejected, []);
      await ensureSession(request, jar, context.config.signingSecret);
    }
    return finish(await app.handle(request), jar.issued);
  };
}

function finish(response: Response, cookies: string[]): Response {
  // A copy, because a Response another layer built may carry immutable headers.
  const answer = new Response(response.body, response);
  for (const cookie of cookies) answer.headers.append("Set-Cookie", cookie);
  applySecurityHeaders(answer.headers);
  return answer;
}

/**
 * The shopperReference of the visitor a request comes from (ADR-026): its session's, never a value
 * the request names. serveSecurely has made the session by then; a request that reaches a route
 * without it (a test calling the app directly) is given a session here.
 */
export async function visitorShopperReference(
  context: { readonly config: { signingSecret: string } },
  request: Request,
): Promise<string> {
  const { signingSecret } = context.config;
  const session = await ensureSession(request, cookiesOf(request), signingSecret);
  return shopperReferenceFor(signingSecret, session.id);
}

type TimelineContext = Pick<PlatformContext, "config" | "repository">;

/** Files a correlation id this server has just minted under the visitor the request comes from. */
export async function claimTimeline(
  context: TimelineContext,
  request: Request,
  correlationId: string,
): Promise<void> {
  context.repository.claimTimeline(correlationId, await visitorShopperReference(context, request));
}

/**
 * The correlation id a request body names, else a new one claimed for the requesting visitor. A
 * named id is never claimed: who may read an id comes from the session that minted it.
 */
export async function correlationIdFor(
  context: TimelineContext,
  request: Request,
  named: unknown,
): Promise<string> {
  if (named !== undefined && named !== null) return String(named);
  const correlationId = crypto.randomUUID();
  await claimTimeline(context, request, correlationId);
  return correlationId;
}

/**
 * A correlation id's recorded calls as the requesting visitor may read them: in full for the
 * visitor session that made the id, without personal values for anyone else, and for everyone
 * when no maker was recorded.
 */
export async function visitorTimeline(
  context: TimelineContext,
  request: Request,
  correlationId: string,
): Promise<TimelineEntry[]> {
  const entries = context.repository.timeline(correlationId);
  if (await visitorMade(context, request, correlationId)) return entries;
  return entries.map((entry) => ({ ...entry, payload: withoutVisitorData(entry.payload) }));
}

/** Whether the requesting visitor session is the recorded maker of a correlation id. */
export async function visitorMade(
  context: TimelineContext,
  request: Request,
  correlationId: string,
): Promise<boolean> {
  const maker = context.repository.timelineOwner(correlationId);
  return maker !== undefined && maker === (await visitorShopperReference(context, request));
}

export async function selectedSecrets(
  context: PlatformContext,
  request: Request,
): Promise<{ id: string; secrets: ProfileSecrets }> {
  // The bootstrap response resolves the signed HttpOnly preference cookie.
  // Subsequent same-origin calls repeat that non-secret profile id explicitly; a stored
  // profile opens only with this browser's key, else the default profile answers.
  const keys = readProfileKeys(cookiesOf(request), context.appId);
  const requested = request.headers.get("x-profile-id");
  const stored = requested ? await context.profiles.getSecrets(requested, keys) : undefined;
  if (requested && stored) return { id: requested, secrets: stored };
  const secrets = await context.profiles.getSecrets("default", keys);
  if (!secrets) throw new Error("Selected profile is unavailable.");
  return { id: "default", secrets };
}
