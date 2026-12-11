// Spec: knowledge/components/adyen-digital.md
// The header's like (ADR-037): one like per browser session, for good. A session is known by
// "sha256:" and the SHA-256 of its id (the signed adyen_session's id, random and server-made), so
// the table never holds the id itself. At most five new likes a day come from one client (an IPv6
// /64 is one), counted under a keyed digest kept a day.
import type { Database } from "bun:sqlite";
import { createHash, createHmac, hkdfSync } from "node:crypto";

export const LIKES_PER_CLIENT_DAY = 5;
const DAY = 86_400_000;
const APP = "digital";

const LIKES_SCHEMA = `
CREATE TABLE IF NOT EXISTS app_likes (
  app_id TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS like_sessions (
  session_hash TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS like_clients (
  client TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS like_clients_at_idx ON like_clients(at);
`;

export type LikeAnswer = { count: number; liked: boolean; newlyLiked?: boolean };

export class LikeRefusal extends Error {
  constructor(readonly retryAfterSec: number) {
    super("You liked from here several times today. Thank you!");
  }
}

export const sessionHash = (sessionId: string) =>
  `sha256:${createHash("sha256").update(sessionId).digest("hex")}`;

export class LikeStore {
  readonly #db: Database;
  readonly #clientKey: Buffer;
  readonly #now: () => number;

  constructor(input: { database: Database; signingSecret: string; now?: () => number }) {
    this.#db = input.database;
    this.#now = input.now ?? Date.now;
    // Its own key for its one purpose, so the tag shares nothing with the session's signature.
    this.#clientKey = Buffer.from(
      hkdfSync("sha256", input.signingSecret, new Uint8Array(0), "like-client-v1", 32),
    );
    this.#db.exec(LIKES_SCHEMA);
    this.#db.query("INSERT OR IGNORE INTO app_likes (app_id, count) VALUES (?, 0)").run(APP);
  }

  #count(): number {
    return (
      this.#db
        .query<{ count: number }, [string]>("SELECT count FROM app_likes WHERE app_id = ?")
        .get(APP)?.count ?? 0
    );
  }

  #liked(hash: string): boolean {
    return (
      this.#db
        .query<{ n: number }, [string]>("SELECT 1 AS n FROM like_sessions WHERE session_hash = ?")
        .get(hash) !== null
    );
  }

  total(): number {
    return this.#count();
  }

  read(sessionId: string): LikeAnswer {
    return { count: this.#count(), liked: this.#liked(sessionHash(sessionId)) };
  }

  /** Likes once for this session; a second like changes nothing, and a sixth new one from the same
   *  client in a day throws a LikeRefusal. */
  like(sessionId: string, client: string): LikeAnswer {
    const hash = sessionHash(sessionId);
    const now = this.#now();
    const tag = `hmac-sha256:like-client-v1:${createHmac("sha256", this.#clientKey).update(client).digest("hex")}`;
    const run = this.#db.transaction((): LikeAnswer => {
      if (this.#liked(hash)) return { count: this.#count(), liked: true, newlyLiked: false };
      this.#db.query("DELETE FROM like_clients WHERE at <= ?").run(now - DAY);
      const recent = this.#db
        .query<{ n: number; first: number | null }, [string]>(
          "SELECT COUNT(*) AS n, MIN(at) AS first FROM like_clients WHERE client = ?",
        )
        .get(tag);
      if ((recent?.n ?? 0) >= LIKES_PER_CLIENT_DAY)
        throw new LikeRefusal(Math.max(1, Math.ceil(((recent?.first ?? now) + DAY - now) / 1000)));
      const added =
        this.#db
          .query("INSERT OR IGNORE INTO like_sessions (session_hash, created_at) VALUES (?, ?)")
          .run(hash, now).changes > 0;
      if (added) {
        this.#db.query("UPDATE app_likes SET count = count + 1 WHERE app_id = ?").run(APP);
        this.#db.query("INSERT INTO like_clients (client, at) VALUES (?, ?)").run(tag, now);
      }
      return { count: this.#count(), liked: true, newlyLiked: added };
    });
    return run.immediate();
  }
}
