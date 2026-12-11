// Spec: knowledge/components/platform-package.md
// The owner's /console sign-in for digital and styling (ADR-036), on the agentic store's model:
// no console without a CONSOLE_PASSWORD of 16 characters or more, a constant-time comparison,
// five wrong tries in 15 minutes per client, and an 8-hour token kept only as its SHA-256.
import type { Database } from "bun:sqlite";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export const CONSOLE_COOKIE = "pg_console";
export const CONSOLE_HOURS = 8;
export const CONSOLE_MIN_PASSWORD = 16;
const FAILURE_LIMIT = 5;
const FAILURE_WINDOW_MS = 15 * 60_000;
const FAILURE_CLIENTS = 10_000;

export const CONSOLE_HEADERS: Readonly<Record<string, string>> = {
  "x-robots-tag": "noindex, nofollow",
  "cache-control": "private, no-store",
};

/** A feedback screenshot the console serves back: nothing in it loads or runs (ADR-037). */
export const ATTACHMENT_POLICY = "default-src 'none'; sandbox";
/** Where the console serves them; each app's next.config.ts gives this path the policy too. */
export const ATTACHMENT_SOURCE = "/api/console/feedback/:id/attachments/:attachmentId";

const CONSOLE_SCHEMA = `
CREATE TABLE IF NOT EXISTS console_sessions (
  token_digest TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);`;

/** The configured password when it is long enough to guard the console, else undefined. */
export function consolePasswordFrom(value: string | undefined): string | undefined {
  return value && value.length >= CONSOLE_MIN_PASSWORD ? value : undefined;
}

const digest = (value: string) => createHash("sha256").update(value, "utf8").digest();

/** Equal-length SHA-256 digests compared in constant time, so the time taken says nothing. */
export function passwordMatches(typed: string, expected: string): boolean {
  if (!expected) return false;
  return timingSafeEqual(digest(typed), digest(expected));
}

const tokenDigest = (token: string) => `sha256:${digest(token).toString("hex")}`;

function tokensOf(cookieHeader: string | null): string[] {
  return (cookieHeader ?? "")
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part.startsWith(`${CONSOLE_COOKIE}=`))
    .map((part) => part.slice(CONSOLE_COOKIE.length + 1))
    .filter((token) => /^[A-Za-z0-9_-]{43}$/.test(token));
}

export function consoleCookie(token: string, maxAge: number, secure: boolean): string {
  const parts = [
    `${CONSOLE_COOKIE}=${token}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
    `Max-Age=${maxAge}`,
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export class ConsoleSessions {
  private readonly failures = new Map<string, { count: number; resetsAt: number }>();

  constructor(
    private readonly db: Database,
    private readonly now: () => number = Date.now,
  ) {
    db.exec(CONSOLE_SCHEMA);
  }

  /** Seconds the client must wait before another try, or 0. */
  blocked(client: string): number {
    const bucket = this.failures.get(client);
    const now = this.now();
    if (!bucket || bucket.resetsAt <= now || bucket.count < FAILURE_LIMIT) return 0;
    return Math.ceil((bucket.resetsAt - now) / 1000);
  }

  failed(client: string): void {
    const now = this.now();
    const bucket = this.failures.get(client);
    if (bucket && bucket.resetsAt > now) {
      bucket.count += 1;
      return;
    }
    if (this.failures.size >= FAILURE_CLIENTS) {
      for (const [key, value] of this.failures)
        if (value.resetsAt <= now) this.failures.delete(key);
      if (this.failures.size >= FAILURE_CLIENTS)
        this.failures.delete(this.failures.keys().next().value!);
    }
    this.failures.set(client, { count: 1, resetsAt: now + FAILURE_WINDOW_MS });
  }

  /** A new sign-in: the token for the cookie; only its digest is stored. */
  open(): string {
    const now = this.now();
    this.db.query("DELETE FROM console_sessions WHERE expires_at <= ?").run(now);
    const token = randomBytes(32).toString("base64url");
    this.db
      .query("INSERT INTO console_sessions (token_digest, created_at, expires_at) VALUES (?, ?, ?)")
      .run(tokenDigest(token), new Date(now).toISOString(), now + CONSOLE_HOURS * 3_600_000);
    return token;
  }

  signedIn(cookieHeader: string | null): boolean {
    const now = this.now();
    return tokensOf(cookieHeader).some((token) => {
      const row = this.db
        .query("SELECT expires_at FROM console_sessions WHERE token_digest = ?")
        .get(tokenDigest(token)) as { expires_at: number } | null;
      return Boolean(row && row.expires_at > now);
    });
  }

  close(cookieHeader: string | null): void {
    for (const token of tokensOf(cookieHeader))
      this.db.query("DELETE FROM console_sessions WHERE token_digest = ?").run(tokenDigest(token));
  }
}
