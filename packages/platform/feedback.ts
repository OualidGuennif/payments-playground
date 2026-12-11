// Spec: knowledge/components/platform-package.md
// Feedback kept on digital (ADR-037): each message sealed in SQLite and each screenshot sealed in
// its own file, with AES-256-GCM under a key HKDF-SHA-256 derives from PROFILE_ENCRYPTION_KEY.
// Every limit is checked before a byte is kept: the sends per client and in all, the number of
// entries and the bytes on disk, so the Render disk the database lives on never fills.
import type { Database } from "bun:sqlite";
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type ImageKind, sniffImage } from "./feedback-media.ts";
import type { FeedbackTopic } from "./feedback-text.ts";

export const FEEDBACK_STATUSES = ["new", "reviewed", "archived"] as const;
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number];

export const FEEDBACK_LIMITS = {
  bodyBytes: 18 * 1024 * 1024,
  files: 4,
  fileBytes: 4 * 1024 * 1024,
  mediaBytes: 150 * 1024 * 1024,
  entries: 500,
  perClientHour: 3,
  perClientDay: 6,
  perDay: 30,
  dwellMs: 2000,
} as const;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const CIPHER = "aes-256-gcm:feedback-at-rest-v1";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const isUuid = (value: string) => UUID.test(value);

const FEEDBACK_SCHEMA = `
CREATE TABLE IF NOT EXISTS feedback_items (
  id TEXT PRIMARY KEY,
  topic TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  message TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS feedback_items_created_idx ON feedback_items(created_at DESC);
CREATE TABLE IF NOT EXISTS feedback_attachments (
  id TEXT PRIMARY KEY,
  feedback_id TEXT NOT NULL REFERENCES feedback_items(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  kind TEXT NOT NULL,
  stored_bytes INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS feedback_attachments_item_idx ON feedback_attachments(feedback_id);
-- One row per accepted send, kept a day: the limits count these, not the entries, so deleting an
-- entry in the console hands no allowance back.
CREATE TABLE IF NOT EXISTS feedback_sends (
  client TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS feedback_sends_at_idx ON feedback_sends(at);
`;

export class FeedbackRefusal extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly retryAfterSec?: number,
  ) {
    super(message);
  }
}

export interface FeedbackImage {
  kind: ImageKind;
  bytes: Uint8Array;
}

export interface FeedbackInput {
  client: string;
  topic: FeedbackTopic;
  text: string;
  images: FeedbackImage[];
}

export interface FeedbackEntry {
  id: string;
  topic: string;
  status: FeedbackStatus;
  message: string;
  createdAt: string;
  attachments: { id: string; kind: ImageKind; bytes: number }[];
}

export interface FeedbackUsage {
  entries: number;
  maxEntries: number;
  bytes: number;
  maxBytes: number;
}

interface ItemRow {
  id: string;
  topic: string;
  status: FeedbackStatus;
  message: string;
  created_at: number;
}

interface AttachmentRow {
  id: string;
  feedback_id: string;
  kind: ImageKind;
  stored_bytes: number;
}

const IV_BYTES = 12;
const TAG_BYTES = 16;

export class FeedbackStore {
  readonly #db: Database;
  readonly #dir: string;
  readonly #masterKey: () => Uint8Array;
  readonly #now: () => number;
  #keys?: { seal: Buffer; client: Buffer };

  constructor(input: {
    database: Database;
    blobDir: string;
    masterKey: () => Uint8Array;
    now?: () => number;
  }) {
    this.#db = input.database;
    this.#dir = input.blobDir;
    this.#masterKey = input.masterKey;
    this.#now = input.now ?? Date.now;
    this.#db.exec("PRAGMA foreign_keys = ON;");
    this.#db.exec(FEEDBACK_SCHEMA);
    this.#sweep();
  }

  // Two keys from one: a purpose each, so the client tag never shares a key with the sealing.
  #derived() {
    if (!this.#keys) {
      const master = this.#masterKey();
      const derive = (info: string) =>
        Buffer.from(hkdfSync("sha256", master, new Uint8Array(0), info, 32));
      this.#keys = { seal: derive("feedback-at-rest-v1"), client: derive("feedback-client-v1") };
    }
    return this.#keys;
  }

  /** The client's tag in the send log: a keyed digest of its /64, never the address. */
  #clientTag(client: string): string {
    const digest = createHmac("sha256", this.#derived().client).update(client).digest("hex");
    return `hmac-sha256:feedback-client-v1:${digest}`;
  }

  // The associated data binds a ciphertext to its row, so one cannot be swapped for another.
  #seal(plain: Uint8Array, bound: string): Buffer {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv("aes-256-gcm", this.#derived().seal, iv, {
      authTagLength: TAG_BYTES,
    });
    cipher.setAAD(Buffer.from(bound));
    const body = Buffer.concat([cipher.update(plain), cipher.final()]);
    return Buffer.concat([iv, body, cipher.getAuthTag()]);
  }

  #open(sealed: Uint8Array, bound: string): Buffer {
    if (sealed.length < IV_BYTES + TAG_BYTES) throw new Error("A sealed feedback is too short.");
    // Defence in depth: Bun and Node already default to a 16-byte tag; the pin keeps it if a default moves.
    const decipher = createDecipheriv(
      "aes-256-gcm",
      this.#derived().seal,
      sealed.subarray(0, IV_BYTES),
      { authTagLength: TAG_BYTES },
    );
    decipher.setAAD(Buffer.from(bound));
    decipher.setAuthTag(sealed.subarray(sealed.length - TAG_BYTES));
    return Buffer.concat([
      decipher.update(sealed.subarray(IV_BYTES, sealed.length - TAG_BYTES)),
      decipher.final(),
    ]);
  }

  #blobPath(id: string): string {
    if (!isUuid(id)) throw new Error("A feedback file is named by a UUID.");
    return join(this.#dir, `${id}.enc`);
  }

  // A file no row names (a write the process did not live to record) is removed, so the quota
  // counts every byte on disk.
  #sweep(): void {
    let names: string[];
    try {
      names = readdirSync(this.#dir);
    } catch {
      return;
    }
    const known = new Set(
      this.#db
        .query<{ id: string }, []>("SELECT id FROM feedback_attachments")
        .all()
        .map((row) => `${row.id}.enc`),
    );
    for (const name of names) {
      if (name.endsWith(".enc") && !known.has(name)) unlinkQuietly(join(this.#dir, name));
    }
  }

  usage(): FeedbackUsage {
    const entries =
      this.#db.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM feedback_items").get()?.n ?? 0;
    const bytes =
      this.#db
        .query<{ n: number | null }, []>("SELECT SUM(stored_bytes) AS n FROM feedback_attachments")
        .get()?.n ?? 0;
    return {
      entries,
      maxEntries: FEEDBACK_LIMITS.entries,
      bytes,
      maxBytes: FEEDBACK_LIMITS.mediaBytes,
    };
  }

  #count(from: number, client?: string): { n: number; first: number | null } {
    const row = client
      ? this.#db
          .query<{ n: number; first: number | null }, [number, string]>(
            "SELECT COUNT(*) AS n, MIN(at) AS first FROM feedback_sends WHERE at > ? AND client = ?",
          )
          .get(from, client)
      : this.#db
          .query<{ n: number; first: number | null }, [number]>(
            "SELECT COUNT(*) AS n, MIN(at) AS first FROM feedback_sends WHERE at > ?",
          )
          .get(from);
    return row ?? { n: 0, first: null };
  }

  #limitRefusal(tag: string, now: number): FeedbackRefusal | undefined {
    const wait = (first: number | null, window: number) =>
      Math.max(1, Math.ceil(((first ?? now) + window - now) / 1000));
    const hour = this.#count(now - HOUR, tag);
    if (hour.n >= FEEDBACK_LIMITS.perClientHour)
      return new FeedbackRefusal(
        429,
        "You sent a lot of feedback. Try again in an hour.",
        wait(hour.first, HOUR),
      );
    const day = this.#count(now - DAY, tag);
    if (day.n >= FEEDBACK_LIMITS.perClientDay)
      return new FeedbackRefusal(
        429,
        "You sent a lot of feedback today. Try again tomorrow.",
        wait(day.first, DAY),
      );
    const all = this.#count(now - DAY);
    if (all.n >= FEEDBACK_LIMITS.perDay)
      return new FeedbackRefusal(
        429,
        "Feedback is closed for today. Try again tomorrow.",
        wait(all.first, DAY),
      );
    return undefined;
  }

  /** Why this client may not send now, checked before its body is read; undefined when it may. */
  refusalFor(client: string): FeedbackRefusal | undefined {
    const now = this.#now();
    this.#db.query("DELETE FROM feedback_sends WHERE at <= ?").run(now - DAY);
    return this.#limitRefusal(this.#clientTag(client), now) ?? this.#fullRefusal(0);
  }

  #fullRefusal(adding: number): FeedbackRefusal | undefined {
    const usage = this.usage();
    if (usage.entries >= usage.maxEntries || usage.bytes + adding > usage.maxBytes)
      return new FeedbackRefusal(507, "Feedback is full for now. Thank you for trying.");
    return undefined;
  }

  /** Seals and keeps a checked feedback; throws a FeedbackRefusal when a limit says no. */
  submit(input: FeedbackInput): string {
    const before = this.refusalFor(input.client);
    if (before) throw before;
    const id = crypto.randomUUID();
    const now = this.#now();
    const message = `${CIPHER}:${this.#seal(Buffer.from(input.text, "utf8"), `feedback:${id}`).toString("base64")}`;
    const files = input.images.map((image) => {
      const attachmentId = crypto.randomUUID();
      return {
        id: attachmentId,
        kind: image.kind,
        sealed: this.#seal(image.bytes, `feedback-file:${id}:${attachmentId}`),
      };
    });
    const adding = files.reduce((total, file) => total + file.sealed.length, 0);
    // Everything from here is synchronous, so no other send is checked between the quota and the
    // writes; the transaction is IMMEDIATE for any other process on the same file.
    const tag = this.#clientTag(input.client);
    const keep = this.#db.transaction(() => {
      const refused = this.#limitRefusal(tag, now) ?? this.#fullRefusal(adding);
      if (refused) throw refused;
      this.#db
        .query(
          "INSERT INTO feedback_items (id, topic, status, message, created_at) VALUES (?, ?, 'new', ?, ?)",
        )
        .run(id, input.topic, message, now);
      files.forEach((file, position) => {
        this.#db
          .query(
            "INSERT INTO feedback_attachments (id, feedback_id, position, kind, stored_bytes) VALUES (?, ?, ?, ?, ?)",
          )
          .run(file.id, id, position, file.kind, file.sealed.length);
      });
      this.#db.query("INSERT INTO feedback_sends (client, at) VALUES (?, ?)").run(tag, now);
      if (files.length > 0) mkdirSync(this.#dir, { recursive: true, mode: 0o700 });
      const written: string[] = [];
      try {
        for (const file of files) {
          const path = this.#blobPath(file.id);
          writeFileSync(path, file.sealed, { mode: 0o600, flag: "wx" });
          written.push(path);
        }
      } catch (error) {
        for (const path of written) unlinkQuietly(path);
        throw error;
      }
    });
    keep.immediate();
    return id;
  }

  list(filter: { topic?: string; status?: string } = {}): FeedbackEntry[] {
    const rows = this.#db
      .query<ItemRow, []>("SELECT * FROM feedback_items ORDER BY created_at DESC")
      .all()
      .filter((row) => !filter.topic || row.topic === filter.topic)
      .filter((row) => !filter.status || row.status === filter.status);
    const attachments = this.#db
      .query<AttachmentRow, []>("SELECT * FROM feedback_attachments ORDER BY position")
      .all();
    return rows.map((row) => ({
      id: row.id,
      topic: row.topic,
      status: row.status,
      message: this.#message(row),
      createdAt: new Date(row.created_at).toISOString(),
      attachments: attachments
        .filter((attachment) => attachment.feedback_id === row.id)
        .map((attachment) => ({
          id: attachment.id,
          kind: attachment.kind,
          bytes: attachment.stored_bytes - IV_BYTES - TAG_BYTES,
        })),
    }));
  }

  #message(row: ItemRow): string {
    const prefix = `${CIPHER}:`;
    if (!row.message.startsWith(prefix)) return "(This message could not be read.)";
    try {
      return this.#open(
        Buffer.from(row.message.slice(prefix.length), "base64"),
        `feedback:${row.id}`,
      ).toString("utf8");
    } catch {
      return "(This message could not be read.)";
    }
  }

  countNew(): number {
    return (
      this.#db
        .query<{ n: number }, []>("SELECT COUNT(*) AS n FROM feedback_items WHERE status = 'new'")
        .get()?.n ?? 0
    );
  }

  setStatus(id: string, status: FeedbackStatus): boolean {
    if (!isUuid(id)) return false;
    return (
      this.#db.query("UPDATE feedback_items SET status = ? WHERE id = ?").run(status, id).changes >
      0
    );
  }

  delete(id: string): boolean {
    if (!isUuid(id)) return false;
    const files = this.#db
      .query<{ id: string }, [string]>("SELECT id FROM feedback_attachments WHERE feedback_id = ?")
      .all(id);
    const gone = this.#db.query("DELETE FROM feedback_items WHERE id = ?").run(id).changes > 0;
    this.#db.query("DELETE FROM feedback_attachments WHERE feedback_id = ?").run(id);
    for (const file of files) unlinkQuietly(this.#blobPath(file.id));
    return gone;
  }

  /** A screenshot's bytes and the type its bytes prove, or undefined. */
  attachment(id: string, attachmentId: string): FeedbackImage | undefined {
    if (!isUuid(id) || !isUuid(attachmentId)) return undefined;
    const row = this.#db
      .query<AttachmentRow, [string, string]>(
        "SELECT * FROM feedback_attachments WHERE id = ? AND feedback_id = ?",
      )
      .get(attachmentId, id);
    if (!row) return undefined;
    try {
      const bytes = this.#open(
        readFileSync(this.#blobPath(row.id)),
        `feedback-file:${id}:${row.id}`,
      );
      const kind = sniffImage(bytes);
      return kind === row.kind ? { kind, bytes: new Uint8Array(bytes) } : undefined;
    } catch {
      return undefined;
    }
  }
}

function unlinkQuietly(path: string): void {
  try {
    unlinkSync(path);
  } catch {
    // Already gone: the quota no longer counts it either way.
  }
}
