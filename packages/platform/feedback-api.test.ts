// Spec: knowledge/components/platform-package.md
import { Database } from "bun:sqlite";
import { Elysia } from "elysia";
import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Analytics } from "./analytics.ts";
import { serveSecurely } from "./base-api.ts";
import { ConsoleSessions } from "./console-auth.ts";
import { type ConsoleContext, consoleRoutes } from "./console-api.ts";
import { FeedbackStore } from "./feedback.ts";
import {
  FEEDBACK_PATH,
  FEEDBACK_UPLOAD,
  feedbackConsoleRoutes,
  feedbackRoutes,
} from "./feedback-api.ts";

const ORIGIN = "http://localhost:8001";
const PASSWORD = "a-long-console-password";
const CSRF = "csrf-token-for-the-feedback-tests";

const be32 = (value: number) => [
  value >>> 24,
  (value >>> 16) & 255,
  (value >>> 8) & 255,
  value & 255,
];
const chunk = (type: string, data: number[] = []) => [
  ...be32(data.length),
  ...[...type].map((c) => c.charCodeAt(0)),
  ...data,
  0,
  0,
  0,
  0,
];
const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const IHDR = chunk("IHDR", [...be32(2), ...be32(2), 8, 2, 0, 0, 0]);
const PNG_CLEAN = new Uint8Array([
  ...SIGNATURE,
  ...IHDR,
  ...chunk("IDAT", [1, 2]),
  ...chunk("IEND"),
]);
const PNG_TAGGED = new Uint8Array([
  ...SIGNATURE,
  ...IHDR,
  ...chunk("tEXt", [...new TextEncoder().encode("GPS 48.85 2.35")]),
  ...chunk("IDAT", [1, 2]),
  ...chunk("IEND"),
]);

function server() {
  const db = new Database(":memory:");
  const context: ConsoleContext & {
    config: { signingSecret: string; publicOrigin: string; consolePassword: string };
  } = {
    config: { consolePassword: PASSWORD, publicOrigin: ORIGIN, signingSecret: "s".repeat(32) },
    consoleSessions: new ConsoleSessions(db),
    analytics: new Analytics(db),
  };
  const store = new FeedbackStore({
    database: db,
    blobDir: join(mkdtempSync(join(tmpdir(), "feedback-api-")), "feedback-blobs"),
    masterKey: () => new Uint8Array(32).fill(3),
  });
  const app = new Elysia()
    .use(consoleRoutes(context))
    .use(feedbackRoutes(() => store))
    .use(feedbackConsoleRoutes(context, () => store));
  return serveSecurely(app, context, { [FEEDBACK_PATH]: FEEDBACK_UPLOAD });
}

type Field = [string, string | Blob];

function form(fields: Partial<Record<string, string>> = {}, files: Uint8Array[] = []): Field[] {
  const base: Record<string, string> = {
    topic: "styling",
    message: "The drop-in hides the Pay button on a phone.",
    website: "",
    dwellMs: "5000",
  };
  const merged = { ...base, ...fields };
  const entries: Field[] = Object.entries(merged)
    .filter((entry): entry is [string, string] => entry[1] !== undefined)
    .map(([name, value]) => [name, value]);
  for (const file of files)
    entries.push(["screenshots", new Blob([file.slice()], { type: "image/svg+xml" })]);
  return entries;
}

function send(entries: Field[], client = "198.51.100.7", headers: Record<string, string> = {}) {
  const body = new FormData();
  for (const [name, value] of entries)
    typeof value === "string" ? body.append(name, value) : body.append(name, value, "../../x.svg");
  return new Request(`${ORIGIN}${FEEDBACK_PATH}`, {
    method: "POST",
    headers: {
      origin: ORIGIN,
      cookie: `adyen_csrf=${CSRF}`,
      "x-csrf-token": CSRF,
      "x-forwarded-for": client,
      ...headers,
    },
    body,
  });
}

async function signIn(handle: (request: Request) => Promise<Response>) {
  const response = await handle(
    new Request(`${ORIGIN}/api/console/login`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: ORIGIN,
        "x-console": "1",
        cookie: `adyen_csrf=${CSRF}`,
        "x-csrf-token": CSRF,
      },
      body: JSON.stringify({ password: PASSWORD }),
    }),
  );
  const cookie = response.headers.get("set-cookie")?.split(";")[0] ?? "";
  expect(cookie.startsWith("pg_console=")).toBe(true);
  return `${cookie}; adyen_csrf=${CSRF}`;
}

const consoleRequest = (path: string, cookie: string, init: RequestInit = {}) =>
  new Request(`${ORIGIN}/api/console/feedback${path}`, {
    ...init,
    headers: { cookie, origin: ORIGIN, "x-console": "1", "x-csrf-token": CSRF, ...init.headers },
  });

test("a feedback is sent, then read in the console without its metadata", async () => {
  const handle = server();
  const sent = await handle(send(form({}, [PNG_TAGGED])));
  expect(sent.status).toBe(201);
  const cookie = await signIn(handle);
  const listed = await handle(consoleRequest("", cookie));
  expect(listed.headers.get("cache-control")).toBe("private, no-store");
  const { items, usage } = (await listed.json()) as {
    items: { id: string; message: string; attachments: { id: string }[] }[];
    usage: { entries: number };
  };
  expect(usage.entries).toBe(1);
  expect(items[0]?.message).toBe("The drop-in hides the Pay button on a phone.");
  const image = await handle(
    consoleRequest(`/${items[0]?.id}/attachments/${items[0]?.attachments[0]?.id}`, cookie),
  );
  expect(image.status).toBe(200);
  expect(image.headers.get("content-type")).toBe("image/png");
  expect(image.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
  expect(image.headers.get("x-content-type-options")).toBe("nosniff");
  expect(image.headers.get("cross-origin-resource-policy")).toBe("same-origin");
  expect(image.headers.get("content-disposition")).toBeNull();
  expect(new Uint8Array(await image.arrayBuffer())).toEqual(PNG_CLEAN);
  const download = await handle(
    consoleRequest(
      `/${items[0]?.id}/attachments/${items[0]?.attachments[0]?.id}?download=1`,
      cookie,
    ),
  );
  expect(download.headers.get("content-disposition")).toBe('attachment; filename="screenshot.png"');
});

test("a send without the CSRF pair or from another origin is refused before its body is read", async () => {
  const handle = server();
  const noToken = send(form(), "198.51.100.8", { "x-csrf-token": "other" });
  expect((await handle(noToken)).status).toBe(403);
  const foreign = send(form(), "198.51.100.8", { origin: "https://evil.test" });
  expect((await handle(foreign)).status).toBe(403);
  const huge = new Request(`${ORIGIN}${FEEDBACK_PATH}`, {
    method: "POST",
    headers: {
      origin: ORIGIN,
      cookie: `adyen_csrf=${CSRF}`,
      "x-csrf-token": CSRF,
      "content-type": "multipart/form-data; boundary=x",
      "content-length": String(18 * 1024 * 1024 + 1),
    },
    body: "x",
  });
  expect((await handle(huge)).status).toBe(413);
});

test("the form is refused for a bot's tells, a foreign field or a file that is no screenshot", async () => {
  const handle = server();
  const cases: [Field[], number][] = [
    [form({ website: "https://spam.test" }), 400],
    [form({ dwellMs: "900" }), 400],
    [form({ dwellMs: undefined }), 400],
    [form({ topic: "billing" }), 400],
    [form({ message: "short" }), 400],
    [[...form(), ["extra", "1"]], 400],
    [[...form(), ["topic", "wiki"]], 400],
    [form({}, [PNG_CLEAN, PNG_CLEAN, PNG_CLEAN, PNG_CLEAN, PNG_CLEAN]), 400],
    [form({}, [new TextEncoder().encode("<svg onload=alert(1)>")]), 400],
    [form({}, [new TextEncoder().encode("GIF89a......")]), 400],
  ];
  let client = 10;
  for (const [entries, status] of cases) {
    client += 1;
    const response = await handle(send(entries, `198.51.100.${client}`));
    expect({ case: entries.map(([name]) => name).join(","), status: response.status }).toEqual({
      case: entries.map(([name]) => name).join(","),
      status,
    });
  }
  const json = new Request(`${ORIGIN}${FEEDBACK_PATH}`, {
    method: "POST",
    headers: {
      origin: ORIGIN,
      cookie: `adyen_csrf=${CSRF}`,
      "x-csrf-token": CSRF,
      "content-type": "application/json",
      "x-forwarded-for": "198.51.100.99",
    },
    body: JSON.stringify({ topic: "general", message: "a message long enough" }),
  });
  expect((await handle(json)).status).toBe(415);
});

test("a fourth send in the hour is refused with a wait", async () => {
  const handle = server();
  for (let i = 0; i < 3; i += 1)
    expect((await handle(send(form(), "203.0.113.4"))).status).toBe(201);
  const fourth = await handle(send(form(), "203.0.113.4"));
  expect(fourth.status).toBe(429);
  expect(Number(fourth.headers.get("retry-after"))).toBeGreaterThan(3500);
});

test("the console reader needs its sign-in; a status and a deletion change the entry", async () => {
  const handle = server();
  await handle(send(form({}, [PNG_CLEAN])));
  expect((await handle(consoleRequest("", `adyen_csrf=${CSRF}`))).status).toBe(403);
  const cookie = await signIn(handle);
  const { items } = (await (await handle(consoleRequest("", cookie))).json()) as {
    items: { id: string; attachments: { id: string }[] }[];
  };
  const id = items[0]?.id ?? "";
  const patch = (status: string) =>
    handle(
      consoleRequest(`/${id}`, cookie, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status }),
      }),
    );
  expect((await patch("reviewed")).status).toBe(200);
  expect((await patch("deleted")).status).toBe(400);
  const reviewed = (await (await handle(consoleRequest("?status=reviewed", cookie))).json()) as {
    items: unknown[];
  };
  expect(reviewed.items).toHaveLength(1);
  const noHeader = consoleRequest(`/${id}`, cookie, { method: "DELETE" });
  noHeader.headers.delete("x-console");
  expect((await handle(noHeader)).status).toBe(403);
  const deleted = await handle(consoleRequest(`/${id}`, cookie, { method: "DELETE" }));
  expect(deleted.status).toBe(200);
  expect(((await deleted.json()) as { usage: { bytes: number } }).usage.bytes).toBe(0);
  const gone = await handle(
    consoleRequest(`/${id}/attachments/${items[0]?.attachments[0]?.id}`, cookie),
  );
  expect(gone.status).toBe(404);
});
