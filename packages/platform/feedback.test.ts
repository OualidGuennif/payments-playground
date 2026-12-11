// Spec: knowledge/components/platform-package.md
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FEEDBACK_LIMITS, FeedbackRefusal, FeedbackStore } from "./feedback.ts";

const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44,
]);
const HOUR = 3_600_000;

function store(overrides: { database?: Database; dir?: string; key?: number } = {}) {
  const clock = { now: Date.parse("2026-12-11T10:00:00Z") };
  const dir = overrides.dir ?? mkdtempSync(join(tmpdir(), "feedback-"));
  const database = overrides.database ?? new Database(":memory:");
  const feedback = new FeedbackStore({
    database,
    blobDir: join(dir, "feedback-blobs"),
    masterKey: () => new Uint8Array(32).fill(overrides.key ?? 7),
    now: () => clock.now,
  });
  return { feedback, clock, dir: join(dir, "feedback-blobs"), database };
}

const send = (feedback: FeedbackStore, client = "2001:db8:1:2::/64", images = [PNG]) =>
  feedback.submit({
    client,
    topic: "styling",
    text: "The drop-in hides the Pay button.",
    images: images.map((bytes) => ({ kind: "png" as const, bytes })),
  });

const refusal = (run: () => unknown): FeedbackRefusal => {
  try {
    run();
  } catch (error) {
    if (error instanceof FeedbackRefusal) return error;
    throw error;
  }
  throw new Error("expected a refusal");
};

test("a feedback is sealed at rest and read back in the console", () => {
  const { feedback, dir, database } = store();
  const id = send(feedback);
  const stored = database
    .query<{ message: string }, []>("SELECT message FROM feedback_items")
    .get();
  expect(stored?.message.startsWith("aes-256-gcm:feedback-at-rest-v1:")).toBe(true);
  expect(stored?.message).not.toContain("Pay button");
  const files = readdirSync(dir);
  expect(files).toHaveLength(1);
  expect(files[0]).toMatch(/^[0-9a-f-]{36}\.enc$/);
  expect(statSync(join(dir, files[0] ?? "")).mode & 0o777).toBe(0o600);
  expect(Buffer.from(readFileSync(join(dir, files[0] ?? ""))).includes(Buffer.from(PNG))).toBe(
    false,
  );
  const [entry] = feedback.list();
  expect(entry?.message).toBe("The drop-in hides the Pay button.");
  expect(entry?.status).toBe("new");
  expect(entry?.attachments).toEqual([{ id: expect.any(String), kind: "png", bytes: PNG.length }]);
  const attachment = feedback.attachment(id, entry?.attachments[0]?.id ?? "");
  expect(attachment?.bytes).toEqual(PNG);
  expect(feedback.countNew()).toBe(1);
});

test("another key, a swapped file or a foreign id opens nothing", () => {
  const first = store();
  const id = send(first.feedback);
  const attachmentId = first.feedback.list()[0]?.attachments[0]?.id ?? "";
  const other = new FeedbackStore({
    database: first.database,
    blobDir: first.dir,
    masterKey: () => new Uint8Array(32).fill(9),
  });
  expect(other.list()[0]?.message).toBe("(This message could not be read.)");
  expect(other.attachment(id, attachmentId)).toBeUndefined();
  expect(first.feedback.attachment(crypto.randomUUID(), attachmentId)).toBeUndefined();
  expect(first.feedback.attachment(id, "../../etc/passwd")).toBeUndefined();
  writeFileSync(join(first.dir, `${attachmentId}.enc`), new Uint8Array(64));
  expect(first.feedback.attachment(id, attachmentId)).toBeUndefined();
});

test("3 an hour and 6 a day per client, 30 a day in all", () => {
  const { feedback, clock } = store();
  for (let i = 0; i < FEEDBACK_LIMITS.perClientHour; i += 1) send(feedback, "203.0.113.9", []);
  const hourly = refusal(() => send(feedback, "203.0.113.9", []));
  expect(hourly.status).toBe(429);
  expect(hourly.retryAfterSec).toBe(3600);
  expect(feedback.refusalFor("203.0.113.9")?.status).toBe(429);
  clock.now += HOUR;
  for (let i = 0; i < 3; i += 1) send(feedback, "203.0.113.9", []);
  clock.now += HOUR;
  expect(refusal(() => send(feedback, "203.0.113.9", [])).message).toContain("today");
  for (let n = 0; n < 24; n += 1) send(feedback, `198.51.100.${Math.floor(n / 3)}`, []);
  clock.now += 2 * HOUR;
  const closed = refusal(() => send(feedback, "192.0.2.1", []));
  expect(closed.message).toContain("closed for today");
  clock.now += 22 * HOUR;
  expect(feedback.refusalFor("192.0.2.1")).toBeUndefined();
});

test("deleting an entry removes its files and hands no send back", () => {
  const { feedback, dir } = store();
  const id = send(feedback, "203.0.113.9", [PNG, PNG]);
  expect(readdirSync(dir)).toHaveLength(2);
  expect(feedback.setStatus(id, "reviewed")).toBe(true);
  expect(feedback.list({ status: "reviewed" })).toHaveLength(1);
  expect(feedback.list({ status: "new" })).toHaveLength(0);
  expect(feedback.list({ topic: "wiki" })).toHaveLength(0);
  expect(feedback.delete(id)).toBe(true);
  expect(readdirSync(dir)).toHaveLength(0);
  expect(feedback.usage()).toEqual({
    entries: 0,
    maxEntries: 500,
    bytes: 0,
    maxBytes: 150 * 1024 * 1024,
  });
  expect(feedback.delete(id)).toBe(false);
  expect(feedback.setStatus("not-a-uuid", "archived")).toBe(false);
  send(feedback, "203.0.113.9", []);
  send(feedback, "203.0.113.9", []);
  expect(refusal(() => send(feedback, "203.0.113.9", [])).status).toBe(429);
});

test("past 500 entries or 150 MiB of files, a send is refused with 507 and nothing is kept", () => {
  const { feedback, database, dir, clock } = store();
  const insert = database.query(
    "INSERT INTO feedback_items (id, topic, status, message, created_at) VALUES (?, 'general', 'new', 'x', 0)",
  );
  for (let i = 0; i < 499; i += 1) insert.run(crypto.randomUUID());
  send(feedback, "203.0.113.1", []);
  const full = refusal(() => send(feedback, "203.0.113.2", [PNG]));
  expect(full.status).toBe(507);
  expect(feedback.usage().entries).toBe(500);
  database.query("DELETE FROM feedback_items WHERE message = 'x'").run();
  const id = crypto.randomUUID();
  database
    .query(
      "INSERT INTO feedback_items (id, topic, status, message, created_at) VALUES (?, 'general', 'new', 'x', 0)",
    )
    .run(id);
  database
    .query(
      "INSERT INTO feedback_attachments (id, feedback_id, position, kind, stored_bytes) VALUES (?, ?, 0, 'png', ?)",
    )
    .run(crypto.randomUUID(), id, 150 * 1024 * 1024 - 20);
  clock.now += 2 * HOUR;
  expect(refusal(() => send(feedback, "203.0.113.3", [PNG])).status).toBe(507);
  expect(existsSync(dir)).toBe(false);
  expect(feedback.usage().entries).toBe(2);
});

test("a file no row names is swept when the store opens", () => {
  const first = store();
  send(first.feedback);
  writeFileSync(join(first.dir, `${crypto.randomUUID()}.enc`), "orphan");
  new FeedbackStore({
    database: first.database,
    blobDir: first.dir,
    masterKey: () => new Uint8Array(32).fill(7),
  });
  expect(readdirSync(first.dir)).toHaveLength(1);
});
