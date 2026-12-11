// Spec: knowledge/components/platform-package.md
// The /api/console routes of digital and styling (ADR-036), the agentic store's console-api.ts
// rule for rule. Without a CONSOLE_PASSWORD of 16 characters or more none of them exists (404).
// Every POST, PATCH and DELETE needs X-Console: 1 and the app's own Origin, on top of the CSRF
// check serveSecurely ran; every route but sign-in and status needs the console cookie.
import { Elysia } from "elysia";
import { type Analytics, RANGES } from "./analytics.ts";
import {
  CONSOLE_HEADERS,
  CONSOLE_HOURS,
  type ConsoleSessions,
  consoleCookie,
  passwordMatches,
} from "./console-auth.ts";
import { clientAddress, clientKey, sameOriginHost } from "./security.ts";

export interface ConsoleContext {
  readonly config: { consolePassword?: string; publicOrigin: string };
  readonly consoleSessions: ConsoleSessions;
  readonly analytics: Analytics;
}

export function consoleReply(status: number, body: unknown, headers: Record<string, string> = {}) {
  return Response.json(body, { status, headers: { ...CONSOLE_HEADERS, ...headers } });
}

const notFound = () => new Response("Not found", { status: 404, headers: CONSOLE_HEADERS });

/** Why a console request may not go on, or undefined when it may. */
export function consoleRefusal(
  context: ConsoleContext,
  request: Request,
  opts: { signedIn: boolean },
): Response | undefined {
  if (!context.config.consolePassword) return notFound();
  const changes = !["GET", "HEAD"].includes(request.method);
  // The Origin is required and must be this app's, by the rule the CSRF check uses: the public
  // origin or the host the request came to, localhost and 127.0.0.1 being one.
  const origin = request.headers.get("origin");
  if (
    changes &&
    (request.headers.get("x-console") !== "1" ||
      !origin ||
      !sameOriginHost(request, context.config.publicOrigin, origin))
  )
    return consoleReply(403, { error: "Sign in to the console from its own page." });
  if (opts.signedIn && !context.consoleSessions.signedIn(request.headers.get("cookie")))
    return consoleReply(403, { error: "Sign in to the console from its own page." });
  return undefined;
}

/** Extra figures an app adds to its analytics answer (digital: likes and new feedback). */
export type ConsoleFigures = () => Record<string, number>;

export function consoleRoutes(context: ConsoleContext, figures?: ConsoleFigures) {
  return new Elysia({ prefix: "/api/console" })
    .post("/login", ({ request, body }) => {
      const stop = consoleRefusal(context, request, { signedIn: false });
      if (stop) return stop;
      const client = `console:${clientKey(clientAddress(request) ?? "local")}`;
      const wait = context.consoleSessions.blocked(client);
      if (wait)
        return consoleReply(
          429,
          { error: "Too many tries. Wait and try again." },
          { "retry-after": String(wait) },
        );
      const typed =
        body &&
        typeof body === "object" &&
        typeof (body as { password?: unknown }).password === "string"
          ? (body as { password: string }).password
          : "";
      if (!passwordMatches(typed, context.config.consolePassword ?? "")) {
        context.consoleSessions.failed(client);
        return consoleReply(401, { error: "Wrong password." });
      }
      const secure = new URL(context.config.publicOrigin).protocol === "https:";
      const token = context.consoleSessions.open();
      return consoleReply(
        200,
        { signedIn: true },
        { "set-cookie": consoleCookie(token, CONSOLE_HOURS * 3600, secure) },
      );
    })
    .post("/logout", ({ request }) => {
      const stop = consoleRefusal(context, request, { signedIn: false });
      if (stop) return stop;
      context.consoleSessions.close(request.headers.get("cookie"));
      const secure = new URL(context.config.publicOrigin).protocol === "https:";
      return consoleReply(200, { signedIn: false }, { "set-cookie": consoleCookie("", 0, secure) });
    })
    .get("/status", ({ request }) => {
      const stop = consoleRefusal(context, request, { signedIn: false });
      if (stop) return stop;
      return consoleReply(200, {
        signedIn: context.consoleSessions.signedIn(request.headers.get("cookie")),
      });
    })
    .get("/analytics", ({ request, query }) => {
      const stop = consoleRefusal(context, request, { signedIn: true });
      if (stop) return stop;
      const asked = Number(query.range);
      const range = (RANGES as readonly number[]).includes(asked) ? asked : 30;
      return consoleReply(200, { ...context.analytics.report(range), figures: figures?.() ?? {} });
    });
}
