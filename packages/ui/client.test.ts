import { expect, test } from "bun:test";
import { firstCallAlone } from "./client.ts";

/** A sender whose answers the test releases by hand, and the order the calls left in. */
function manualSender() {
  const sent: string[] = [];
  const pending = new Map<string, { resolve(status?: number): void; reject(): void }>();
  const send = (input: RequestInfo | URL) => {
    const path = String(input);
    sent.push(path);
    return new Promise<Response>((resolve, reject) => {
      pending.set(path, {
        resolve: (status = 200) => resolve(new Response(path, { status })),
        reject: () => reject(new TypeError("Failed to fetch")),
      });
    });
  };
  return { send, sent, pending };
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

test("a page's first API call goes alone, and the calls made meanwhile follow its answer", async () => {
  const { send, sent, pending } = manualSender();
  const gated = firstCallAlone(send);
  const first = gated("/api/bootstrap");
  const second = gated("/api/digital/sessions");
  const third = gated("/api/callbacks");
  await settled();
  // Sent together, the second and third would each be given a session cookie of their own.
  expect(sent).toEqual(["/api/bootstrap"]);

  pending.get("/api/bootstrap")?.resolve();
  expect(await (await first).text()).toBe("/api/bootstrap");
  await settled();
  expect(sent).toEqual(["/api/bootstrap", "/api/digital/sessions", "/api/callbacks"]);
  pending.get("/api/digital/sessions")?.resolve();
  pending.get("/api/callbacks")?.resolve();
  expect(await (await second).text()).toBe("/api/digital/sessions");
  expect(await (await third).text()).toBe("/api/callbacks");

  // Once the cookie is there, a call leaves at once.
  const later = gated("/api/timeline/1");
  await settled();
  expect(sent.at(-1)).toBe("/api/timeline/1");
  pending.get("/api/timeline/1")?.resolve();
  await later;
});

test("a first call that failed lets the next one lead", async () => {
  const { send, sent, pending } = manualSender();
  const gated = firstCallAlone(send);
  const first = gated("/api/bootstrap");
  const waiting = gated("/api/digital/shopper");
  pending.get("/api/bootstrap")?.reject();
  await expect(first).rejects.toThrow("Failed to fetch");
  await settled();
  // The waiting call went out after the failure, and it now leads: the next one waits for it.
  expect(sent).toEqual(["/api/bootstrap", "/api/digital/shopper"]);
  const next = gated("/api/digital/sessions");
  await settled();
  expect(sent).toEqual(["/api/bootstrap", "/api/digital/shopper"]);
  pending.get("/api/digital/shopper")?.resolve();
  await waiting;
  await settled();
  expect(sent).toEqual(["/api/bootstrap", "/api/digital/shopper", "/api/digital/sessions"]);
  pending.get("/api/digital/sessions")?.resolve();
  await next;
});

test("a first call refused before a session exists lets the next one lead", async () => {
  const { send, sent, pending } = manualSender();
  const gated = firstCallAlone(send);
  const first = gated("/api/bootstrap");
  const waiting = gated("/api/digital/shopper");
  const other = gated("/api/digital/sessions");
  // The rate limit, Basic Auth and the CSRF check answer before the server makes a session.
  pending.get("/api/bootstrap")?.resolve(429);
  expect((await first).status).toBe(429);
  await settled();
  // One waiting call left, not both: sent together they would each be given a session.
  expect(sent).toEqual(["/api/bootstrap", "/api/digital/shopper"]);
  pending.get("/api/digital/shopper")?.resolve();
  await waiting;
  await settled();
  expect(sent).toEqual(["/api/bootstrap", "/api/digital/shopper", "/api/digital/sessions"]);
  pending.get("/api/digital/sessions")?.resolve();
  await other;
});
