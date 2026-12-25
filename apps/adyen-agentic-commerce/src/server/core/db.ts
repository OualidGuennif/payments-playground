// Spec: knowledge/components/adyen-agentic-commerce.md
import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { config } from "./config";

// A small document store: the demo has one shopper and a handful of rows, so JSON documents keyed
// by collection keep the schema in the TypeScript types instead of in migrations.
export type Collection =
  | "carts"
  | "bags"
  | "checkouts"
  | "orders"
  | "payments"
  | "webhooks"
  | "clients"
  | "grants"
  | "auth_requests"
  | "device_requests"
  | "codes"
  | "tokens"
  | "cards"
  | "customers"
  | "customer_sessions"
  | "guests"
  | "passkeys"
  | "webauthn_challenges"
  | "ask_settings"
  | "ask_audit"
  | "ask_sessions"
  | "ask_messages"
  | "console_sessions"
  | "signin_failures"
  | "known_devices";

const SCHEMA = `
create table if not exists docs (
  collection text not null,
  id text not null,
  data text not null,
  created_at text not null,
  updated_at text not null,
  primary key (collection, id)
);
create index if not exists docs_created on docs (collection, created_at);
create table if not exists idempotency (
  scope text not null,
  key text not null,
  request_hash text not null,
  status integer not null,
  response text not null,
  created_at text not null,
  primary key (scope, key)
);
create table if not exists trace (
  id integer primary key autoincrement,
  at text not null,
  channel text not null,
  actor text not null,
  method text not null,
  path text not null,
  status integer not null,
  ref text,
  detail text not null
);
create index if not exists trace_actor on trace (actor);
create index if not exists trace_channel on trace (channel);
create table if not exists seen_jti (
  jti text primary key,
  expires_at integer not null
);
create table if not exists counters (
  name text primary key,
  value integer not null
);
`;

let db: Database | undefined;

export function openDatabase(path: string): Database {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const database = new Database(path, { create: true, strict: true });
  database.exec("pragma journal_mode = wal; pragma busy_timeout = 5000;");
  database.exec(SCHEMA);
  return database;
}

export function database(): Database {
  db ??= openDatabase(config().databasePath);
  return db;
}

// Tests swap in an in-memory database.
export function useDatabase(next: Database): void {
  db = next;
}

const now = () => new Date().toISOString();

export function put<T extends object>(collection: Collection, id: string, data: T): T {
  const at = now();
  database()
    .query(
      `insert into docs (collection, id, data, created_at, updated_at) values ($c, $id, $d, $at, $at)
       on conflict (collection, id) do update set data = excluded.data, updated_at = excluded.updated_at`,
    )
    .run({ c: collection, id, d: JSON.stringify(data), at });
  return data;
}

export function get<T>(collection: Collection, id: string): T | undefined {
  const row = database()
    .query<{ data: string }, { c: string; id: string }>(
      "select data from docs where collection = $c and id = $id",
    )
    .get({ c: collection, id });
  return row ? (JSON.parse(row.data) as T) : undefined;
}

export function remove(collection: Collection, id: string): void {
  database()
    .query("delete from docs where collection = $c and id = $id")
    .run({ c: collection, id });
}

// Drops a collection's documents whose expiresAt (Unix seconds) is before `before`: requests
// anyone can create would otherwise pile up in a collection findBy scans.
export function removeExpired(collection: Collection, before: number): void {
  database()
    .query("delete from docs where collection = $c and json_extract(data, $path) < $t")
    .run({ c: collection, path: "$.expiresAt", t: before });
}

// Drops a collection's documents no client holds (no clientId) whose updatedAt, an ISO date, is
// before `before`: what a caller with no token made and left.
export function removeIdle(collection: Collection, before: string): void {
  database()
    .query(
      "delete from docs where collection = $c and json_extract(data, '$.clientId') is null and json_extract(data, '$.updatedAt') < $t",
    )
    .run({ c: collection, t: before });
}

// Drops checkouts that expired before `before` (an ISO date) and never reached a payment attempt or
// an order: any caller, with a token or not, may make one, and findBy scans the collection on hot
// paths (F12). One with an attempt stays, and so does one a payment names (an unanswered payment
// gives its attempt's number back): a late webhook for it still needs its checkout.
export function removeAbandonedCheckouts(before: string): void {
  database()
    .query(
      `delete from docs where collection = 'checkouts'
         and json_extract(data, '$.expiresAt') < $t
         and json_extract(data, '$.orderId') is null
         and coalesce(json_extract(data, '$.attempts'), 0) = 0
         and id not in (
           select json_extract(p.data, '$.checkoutId') from docs p
             where p.collection = 'payments' and json_extract(p.data, '$.checkoutId') is not null)`,
    )
    .run({ t: before });
}

export function count(collection: Collection): number {
  return (
    database()
      .query<{ n: number }, { c: string }>("select count(*) as n from docs where collection = $c")
      .get({ c: collection })?.n ?? 0
  );
}

// The next value of a named count, 1 first. One statement reads and moves it, so two orders
// placed at once never share a number, and a deleted document never frees its number again.
export function nextCount(name: string): number {
  const row = database()
    .query<{ value: number }, { n: string }>(
      `insert into counters (name, value) values ($n, 1)
       on conflict (name) do update set value = value + 1 returning value`,
    )
    .get({ n: name });
  if (!row) throw new Error(`Count ${name} did not move`);
  return row.value;
}

// Every document whose top-level field equals the value, newest first. A lookup by reference or
// session id must not depend on list()'s window: a webhook for an old payment still finds it.
export function findBy<T>(collection: Collection, field: string, value: string): T[] {
  if (!/^[A-Za-z]\w*$/.test(field)) throw new Error(`Not a field name: ${field}`);
  return database()
    .query<{ data: string }, { c: string; path: string; v: string }>(
      "select data from docs where collection = $c and json_extract(data, $path) = $v order by created_at desc",
    )
    .all({ c: collection, path: `$.${field}`, v: value })
    .map((row) => JSON.parse(row.data) as T);
}

export function list<T>(collection: Collection, limit = 200): T[] {
  return database()
    .query<{ data: string }, { c: string; n: number }>(
      "select data from docs where collection = $c order by created_at desc limit $n",
    )
    .all({ c: collection, n: limit })
    .map((row) => JSON.parse(row.data) as T);
}

// Replay protection for JWT ids: true when the jti was not seen before and is now recorded.
export function claimJti(jti: string, expiresAt: number): boolean {
  const d = database();
  d.query("delete from seen_jti where expires_at < $t").run({ t: Math.floor(Date.now() / 1000) });
  const result = d
    .query("insert or ignore into seen_jti (jti, expires_at) values ($j, $e)")
    .run({ j: jti, e: expiresAt });
  return result.changes === 1;
}
