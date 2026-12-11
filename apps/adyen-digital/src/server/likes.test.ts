// Spec: knowledge/components/adyen-digital.md
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { LIKES_PER_CLIENT_DAY, LikeRefusal, LikeStore, sessionHash } from "./likes.ts";

const DAY = 86_400_000;

function store() {
  const clock = { now: Date.parse("2026-12-11T10:00:00Z") };
  const database = new Database(":memory:");
  const likes = new LikeStore({ database, signingSecret: "s".repeat(32), now: () => clock.now });
  return { likes, clock, database };
}

test("a session likes once, for good, and the count says so", () => {
  const { likes } = store();
  expect(likes.read("session-a")).toEqual({ count: 0, liked: false });
  expect(likes.like("session-a", "203.0.113.1")).toEqual({
    count: 1,
    liked: true,
    newlyLiked: true,
  });
  expect(likes.like("session-a", "203.0.113.1")).toEqual({
    count: 1,
    liked: true,
    newlyLiked: false,
  });
  expect(likes.read("session-a")).toEqual({ count: 1, liked: true });
  expect(likes.read("session-b")).toEqual({ count: 1, liked: false });
  expect(likes.total()).toBe(1);
});

test("the session id is never stored, only its labelled digest", () => {
  const { likes, database } = store();
  likes.like("2b7c4e1a-6f0d-4a8e-9b3c-5d2e1f0a9c8b", "203.0.113.1");
  const rows = database.query<{ session_hash: string }, []>("SELECT * FROM like_sessions").all();
  expect(rows).toEqual([
    expect.objectContaining({ session_hash: sessionHash("2b7c4e1a-6f0d-4a8e-9b3c-5d2e1f0a9c8b") }),
  ]);
  expect(rows[0]?.session_hash).toMatch(/^sha256:[0-9a-f]{64}$/);
  const clients = database.query<{ client: string }, []>("SELECT client FROM like_clients").all();
  expect(clients[0]?.client).toMatch(/^hmac-sha256:like-client-v1:[0-9a-f]{64}$/);
  expect(clients[0]?.client).not.toContain("203.0.113.1");
});

test("five new likes a day from one client, then a refusal with a wait; a day later, more", () => {
  const { likes, clock } = store();
  for (let i = 0; i < LIKES_PER_CLIENT_DAY; i += 1)
    expect(likes.like(`session-${i}`, "2001:db8:1:2::/64").newlyLiked).toBe(true);
  let refusal: unknown;
  try {
    likes.like("session-x", "2001:db8:1:2::/64");
  } catch (error) {
    refusal = error;
  }
  expect(refusal).toBeInstanceOf(LikeRefusal);
  expect((refusal as LikeRefusal).retryAfterSec).toBe(86_400);
  expect(likes.total()).toBe(5);
  // A session that already liked still reads its like, refused or not.
  expect(likes.like("session-0", "2001:db8:1:2::/64").liked).toBe(true);
  expect(likes.like("session-y", "198.51.100.4").newlyLiked).toBe(true);
  clock.now += DAY;
  expect(likes.like("session-x", "2001:db8:1:2::/64").newlyLiked).toBe(true);
  expect(likes.total()).toBe(7);
});
