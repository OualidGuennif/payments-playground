// Spec: knowledge/components/platform-package.md
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { Analytics } from "./analytics.ts";
import { ConsoleSessions, consolePasswordFrom, passwordMatches } from "./console-auth.ts";
import { type ConsoleContext, consoleRoutes } from "./console-api.ts";

const ORIGIN = "http://localhost:8001";
const PASSWORD = "a-long-console-password";

function app(password: string | null = PASSWORD) {
  const db = new Database(":memory:");
  const context: ConsoleContext = {
    config: { consolePassword: consolePasswordFrom(password ?? undefined), publicOrigin: ORIGIN },
    consoleSessions: new ConsoleSessions(db),
    analytics: new Analytics(db),
  };
  return { db, routes: consoleRoutes(context, () => ({ likes: 3 })) };
}

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(`${ORIGIN}/api/console${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: ORIGIN,
      "x-console": "1",
      "x-forwarded-for": "198.51.100.20",
      ...headers,
    },
    body: JSON.stringify(body),
  });

test("a password under 16 characters means no console at all", async () => {
  expect(consolePasswordFrom("short-password")).toBeUndefined();
  for (const password of [null, "fifteen-chars!!"]) {
    const { routes } = app(password);
    expect((await routes.handle(post("/login", { password: "x" }))).status).toBe(404);
    expect((await routes.handle(new Request(`${ORIGIN}/api/console/analytics`))).status).toBe(404);
  }
});

test("the password is compared in constant time, and only an exact match passes", () => {
  expect(passwordMatches(PASSWORD, PASSWORD)).toBe(true);
  expect(passwordMatches(`${PASSWORD} `, PASSWORD)).toBe(false);
  expect(passwordMatches("", "")).toBe(false);
});

test("a change needs X-Console and the app's own Origin", async () => {
  const { routes } = app();
  expect(
    (await routes.handle(post("/login", { password: PASSWORD }, { "x-console": "0" }))).status,
  ).toBe(403);
  expect(
    (await routes.handle(post("/login", { password: PASSWORD }, { origin: "https://evil.test" })))
      .status,
  ).toBe(403);
  // No Origin at all is no proof of the app's own page either.
  const bare = post("/login", { password: PASSWORD });
  bare.headers.delete("origin");
  expect((await routes.handle(bare)).status).toBe(403);
  // localhost and 127.0.0.1 are one local host, as for the CSRF check.
  const local = new Request("http://127.0.0.1:8004/api/console/login", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "http://localhost:8004",
      "x-console": "1",
    },
    body: JSON.stringify({ password: PASSWORD }),
  });
  expect((await routes.handle(local)).status).toBe(200);
});

test("five wrong tries answer 429 with Retry-After, even for the right password", async () => {
  const { routes } = app();
  for (let index = 0; index < 5; index += 1)
    expect((await routes.handle(post("/login", { password: "wrong-password-here" }))).status).toBe(
      401,
    );
  const blocked = await routes.handle(post("/login", { password: PASSWORD }));
  expect(blocked.status).toBe(429);
  expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
  // Another client is not blocked.
  const other = await routes.handle(
    post("/login", { password: PASSWORD }, { "x-forwarded-for": "198.51.100.21" }),
  );
  expect(other.status).toBe(200);
});

test("a sign-in is an 8-hour HttpOnly SameSite=Strict cookie whose token is stored hashed", async () => {
  const { routes, db } = app();
  const signedIn = await routes.handle(post("/login", { password: PASSWORD }));
  expect(signedIn.status).toBe(200);
  const cookie = signedIn.headers.get("set-cookie") ?? "";
  expect(cookie).toContain("HttpOnly");
  expect(cookie).toContain("SameSite=Strict");
  expect(cookie).toContain("Max-Age=28800");
  expect(cookie).not.toContain("Secure");
  const token = cookie.split(";")[0]?.split("=")[1] ?? "";
  const stored = db.query("SELECT token_digest FROM console_sessions").all() as Array<{
    token_digest: string;
  }>;
  expect(stored.length).toBe(1);
  expect(stored[0]?.token_digest).toMatch(/^sha256:[0-9a-f]{64}$/);
  expect(JSON.stringify(stored)).not.toContain(token);

  const unsigned = await routes.handle(new Request(`${ORIGIN}/api/console/analytics`));
  expect(unsigned.status).toBe(403);
  const read = await routes.handle(
    new Request(`${ORIGIN}/api/console/analytics?range=7`, {
      headers: { cookie: `pg_console=${token}` },
    }),
  );
  expect(read.status).toBe(200);
  expect(read.headers.get("x-robots-tag")).toBe("noindex, nofollow");
  expect(read.headers.get("cache-control")).toBe("private, no-store");
  const report = (await read.json()) as { rangeDays: number; figures: { likes: number } };
  expect(report.rangeDays).toBe(7);
  expect(report.figures.likes).toBe(3);

  const out = await routes.handle(post("/logout", {}, { cookie: `pg_console=${token}` }));
  expect(out.status).toBe(200);
  const after = await routes.handle(
    new Request(`${ORIGIN}/api/console/analytics`, { headers: { cookie: `pg_console=${token}` } }),
  );
  expect(after.status).toBe(403);
});

test("over HTTPS the cookie is Secure; a refusal is never indexed nor cached; a sign-in ends after 8 hours", async () => {
  const db = new Database(":memory:");
  const clock = { now: Date.parse("2026-12-11T10:00:00Z") };
  const https = "https://digital.example.test";
  const routes = consoleRoutes({
    config: { consolePassword: consolePasswordFrom(PASSWORD), publicOrigin: https },
    consoleSessions: new ConsoleSessions(db, () => clock.now),
    analytics: new Analytics(db),
  });
  const signedIn = await routes.handle(
    new Request(`${https}/api/console/login`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: https, "x-console": "1" },
      body: JSON.stringify({ password: PASSWORD }),
    }),
  );
  expect(signedIn.status).toBe(200);
  const cookie = signedIn.headers.get("set-cookie") ?? "";
  expect(cookie).toContain("Secure");
  const token = cookie.split(";")[0]?.split("=")[1] ?? "";

  const refusals = [
    await routes.handle(new Request(`${https}/api/console/analytics`)),
    await app(null).routes.handle(new Request(`${ORIGIN}/api/console/analytics`)),
  ];
  expect(refusals.map((answer) => answer.status)).toEqual([403, 404]);
  for (const answer of refusals) {
    expect(answer.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(answer.headers.get("cache-control")).toBe("private, no-store");
  }

  const read = (cookieValue: string) =>
    routes.handle(
      new Request(`${https}/api/console/analytics`, {
        headers: { cookie: `pg_console=${cookieValue}` },
      }),
    );
  clock.now += 8 * 3_600_000 - 1_000;
  expect((await read(token)).status).toBe(200);
  clock.now += 1_000;
  expect((await read(token)).status).toBe(403);
});
