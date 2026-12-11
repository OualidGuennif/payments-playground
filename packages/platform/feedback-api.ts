// Spec: knowledge/components/platform-package.md
// Digital's feedback routes (ADR-037): the dialog's send, and the console's reader. serveSecurely
// has run the CSRF check, the upload's own hourly limit and its 18 MiB cap before either is
// reached; the send then checks its limits before it parses a byte of the form.
import { Elysia } from "elysia";
import { ATTACHMENT_POLICY, CONSOLE_HEADERS } from "./console-auth.ts";
import { type ConsoleContext, consoleRefusal, consoleReply } from "./console-api.ts";
import {
  FEEDBACK_LIMITS,
  FEEDBACK_STATUSES,
  type FeedbackImage,
  FeedbackRefusal,
  type FeedbackStatus,
  type FeedbackStore,
} from "./feedback.ts";
import { IMAGE_TYPES, MediaError, sanitizeImage } from "./feedback-media.ts";
import { checkMessage, FEEDBACK_TOPICS, isFeedbackTopic } from "./feedback-text.ts";
import { clientAddress, clientKey } from "./security.ts";

export const FEEDBACK_PATH = "/api/digital/feedback";
/** The upload serveSecurely lets through: the form's 18 MiB, ten tries an hour per client. */
export const FEEDBACK_UPLOAD = { maxBytes: FEEDBACK_LIMITS.bodyBytes, perHour: 10 } as const;

const FIELDS = new Set(["topic", "message", "website", "dwellMs", "screenshots"]);
const NO_STORE = { "cache-control": "no-store" };

const refuse = (status: number, error: string, headers: Record<string, string> = {}) =>
  Response.json({ error }, { status, headers: { ...NO_STORE, ...headers } });

const fromRefusal = (refusal: FeedbackRefusal) =>
  refuse(
    refusal.status,
    refusal.message,
    refusal.retryAfterSec ? { "retry-after": String(refusal.retryAfterSec) } : {},
  );

type Parsed =
  | { ok: true; topic: keyof typeof FEEDBACK_TOPICS; text: string; images: FeedbackImage[] }
  | { ok: false; response: Response };

/** The form, checked field by field; a field it does not know, or a text field sent twice, is
 *  refused rather than ignored. */
export async function parseFeedbackForm(request: Request): Promise<Parsed> {
  const fail = (status: number, error: string): Parsed => ({
    ok: false,
    response: refuse(status, error),
  });
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("multipart/form-data"))
    return fail(415, "Send the form as multipart/form-data.");
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return fail(400, "The form could not be read.");
  }
  const counts = new Map<string, number>();
  for (const [name] of form) {
    if (!FIELDS.has(name)) return fail(400, "The form has a field it should not.");
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  for (const name of ["topic", "message", "website", "dwellMs"])
    if ((counts.get(name) ?? 0) > 1) return fail(400, "The form has a field twice.");
  // The honeypot is a field people never see; a script that fills every field fills it too.
  const trap = form.get("website");
  if (trap !== null && trap !== "") return fail(400, "The form could not be sent.");
  const dwell = Number(form.get("dwellMs"));
  if (!Number.isInteger(dwell) || dwell < FEEDBACK_LIMITS.dwellMs || dwell > 86_400_000)
    return fail(400, "Take a moment before sending.");
  const topic = form.get("topic");
  if (!isFeedbackTopic(topic)) return fail(400, "Choose a topic from the list.");
  const message = checkMessage(form.get("message"));
  if ("error" in message) return fail(400, message.error);
  const files = form.getAll("screenshots");
  if (files.length > FEEDBACK_LIMITS.files) return fail(400, "Add four screenshots at most.");
  const images: FeedbackImage[] = [];
  for (const file of files) {
    if (typeof file === "string") return fail(400, "A screenshot must be a file.");
    if (file.size > FEEDBACK_LIMITS.fileBytes)
      return fail(413, "A screenshot may be 4 MB at most.");
    try {
      // The name and type the browser sent are never read: the bytes say what the file is.
      images.push(sanitizeImage(new Uint8Array(await file.arrayBuffer())));
    } catch (error) {
      if (error instanceof MediaError) return fail(400, error.message);
      throw error;
    }
  }
  return { ok: true, topic, text: message.text, images };
}

export function feedbackRoutes(store: () => FeedbackStore) {
  return new Elysia().post(
    FEEDBACK_PATH,
    async ({ request }) => {
      const client = clientKey(clientAddress(request) ?? "local");
      try {
        const early = store().refusalFor(client);
        if (early) return fromRefusal(early);
        const parsed = await parseFeedbackForm(request);
        if (!parsed.ok) return parsed.response;
        store().submit({ client, topic: parsed.topic, text: parsed.text, images: parsed.images });
        return Response.json({ received: true }, { status: 201, headers: NO_STORE });
      } catch (error) {
        if (error instanceof FeedbackRefusal) return fromRefusal(error);
        // Without its key the store keeps nothing: refused, never stored in the clear.
        console.error("[feedback] not kept", error instanceof Error ? error.name : "unknown");
        return refuse(503, "Feedback cannot be kept right now. Try again later.");
      }
    },
    { parse: "none" },
  );
}

const ATTACHMENT_HEADERS = {
  ...CONSOLE_HEADERS,
  "x-content-type-options": "nosniff",
  "content-security-policy": ATTACHMENT_POLICY,
  "cross-origin-resource-policy": "same-origin",
};

export function feedbackConsoleRoutes(context: ConsoleContext, store: () => FeedbackStore) {
  return new Elysia({ prefix: "/api/console/feedback" })
    .get("/", ({ request, query }) => {
      const stop = consoleRefusal(context, request, { signedIn: true });
      if (stop) return stop;
      const topic = isFeedbackTopic(query.topic) ? query.topic : undefined;
      const status = (FEEDBACK_STATUSES as readonly string[]).includes(String(query.status))
        ? String(query.status)
        : undefined;
      return consoleReply(200, {
        items: store().list({ topic, status }),
        usage: store().usage(),
        topics: FEEDBACK_TOPICS,
      });
    })
    .patch("/:id", ({ request, params, body }) => {
      const stop = consoleRefusal(context, request, { signedIn: true });
      if (stop) return stop;
      const status = (body as { status?: unknown } | undefined)?.status;
      if (!(FEEDBACK_STATUSES as readonly unknown[]).includes(status))
        return consoleReply(400, { error: "The status is new, reviewed or archived." });
      return store().setStatus(params.id, status as FeedbackStatus)
        ? consoleReply(200, { status })
        : consoleReply(404, { error: "No such feedback." });
    })
    .delete("/:id", ({ request, params }) => {
      const stop = consoleRefusal(context, request, { signedIn: true });
      if (stop) return stop;
      return store().delete(params.id)
        ? consoleReply(200, { deleted: true, usage: store().usage() })
        : consoleReply(404, { error: "No such feedback." });
    })
    .get("/:id/attachments/:attachmentId", ({ request, params, query }) => {
      const stop = consoleRefusal(context, request, { signedIn: true });
      if (stop) return stop;
      const image = store().attachment(params.id, params.attachmentId);
      if (!image) return new Response("Not found", { status: 404, headers: CONSOLE_HEADERS });
      const extension = image.kind === "jpeg" ? "jpg" : image.kind;
      const headers: Record<string, string> = {
        ...ATTACHMENT_HEADERS,
        "content-type": IMAGE_TYPES[image.kind],
      };
      if (query.download === "1")
        headers["content-disposition"] = `attachment; filename="screenshot.${extension}"`;
      return new Response(image.bytes.slice(), { status: 200, headers });
    });
}
