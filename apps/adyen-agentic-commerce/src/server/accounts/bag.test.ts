// The bag an account keeps: only its own session reads or writes it, and a bag is saved whole
// or not at all.
// Spec: knowledge/components/account-bag.md
import { beforeEach, describe, expect, test } from "bun:test";
import { handle } from "../api";
import { PRODUCTS, variantsOf } from "../catalog/catalog";
import { database, put } from "../core/db";
import { freshStore, ORIGIN, randomIp, signUpCustomer } from "../testing/agent";

const PIECES = PRODUCTS.flatMap((p) => variantsOf(p).slice(0, 1)).map((v) => v.id);
const [SOCKS, TRENCH] = [PIECES[0] as string, PIECES[1] as string];
const BAG = "/api/account/bag";

async function call(method: "GET" | "PUT", cookie?: string, body?: unknown) {
  const response = await handle(
    new Request(`${ORIGIN}${BAG}`, {
      method,
      headers: {
        "x-forwarded-for": randomIp(),
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
        ...(cookie ? { cookie } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
  );
  return { status: response.status, headers: response.headers, body: await response.json() };
}

beforeEach(() => freshStore());

describe("the account's bag", () => {
  test("signed out, there is no bag to read and nothing is saved", async () => {
    const ada = await signUpCustomer();
    await call("PUT", ada.cookie, { lines: [{ variantId: SOCKS, quantity: 1 }] });
    const guest = await call("GET");
    expect([guest.status, guest.body]).toEqual([200, { lines: [], owner: null }]);
    expect(guest.headers.get("cache-control")).toBe("no-store");
    const stale = await call("GET", "velune_session=not-a-session");
    expect(stale.body).toEqual({ lines: [], owner: null });
    const saved = await call("PUT", undefined, { lines: [{ variantId: TRENCH, quantity: 1 }] });
    expect([saved.status, saved.body.error]).toEqual([401, "sign_in_required"]);
    expect((await call("GET", ada.cookie)).body.lines).toEqual([{ variantId: SOCKS, quantity: 1 }]);
  });

  test("an account that never kept a bag has none, and its tag names no one", async () => {
    const ada = await signUpCustomer("ada@example.com");
    const { status, body, headers } = await call("GET", ada.cookie);
    expect([status, body.lines]).toEqual([200, []]);
    expect(body.owner).toMatch(/^[A-Za-z0-9_-]{16}$/);
    expect(JSON.stringify(body)).not.toContain("ada");
    expect(headers.get("cache-control")).toBe("no-store");
  });

  test("what is saved is read again, by that account alone", async () => {
    const ada = await signUpCustomer();
    const grace = await signUpCustomer();
    const lines = [
      { variantId: TRENCH, quantity: 2 },
      { variantId: SOCKS, quantity: 10 },
    ];
    const saved = await call("PUT", ada.cookie, { lines });
    expect([saved.status, saved.body.lines]).toEqual([200, lines]);
    const again = await call("GET", ada.cookie);
    expect(again.body).toEqual({ lines, owner: saved.body.owner, settled: [] });
    const other = await call("GET", grace.cookie);
    expect(other.body.lines).toEqual([]);
    expect(other.body.owner).not.toBe(saved.body.owner);
  });

  test("an empty bag is a bag: saving it empties the account's", async () => {
    const ada = await signUpCustomer();
    await call("PUT", ada.cookie, { lines: [{ variantId: SOCKS, quantity: 1 }] });
    expect((await call("PUT", ada.cookie, { lines: [] })).status).toBe(200);
    expect((await call("GET", ada.cookie)).body.lines).toEqual([]);
  });

  test("a bag with anything off is refused whole and the kept one stays", async () => {
    const ada = await signUpCustomer();
    const kept = [{ variantId: SOCKS, quantity: 3 }];
    await call("PUT", ada.cookie, { lines: kept });
    const good = { variantId: TRENCH, quantity: 1 };
    const refused: unknown[] = [
      { lines: [good, { variantId: "velune-no-such-piece", quantity: 1 }] },
      { lines: [good, { variantId: SOCKS, quantity: 0 }] },
      { lines: [good, { variantId: SOCKS, quantity: 11 }] },
      { lines: [good, { variantId: SOCKS, quantity: 1.5 }] },
      { lines: [good, { variantId: SOCKS, quantity: "2" }] },
      { lines: [good, good] },
      { lines: [good, "socks"] },
      { lines: PIECES.slice(0, 21).map((variantId) => ({ variantId, quantity: 1 })) },
      { lines: "socks" },
      {},
      [good],
    ];
    expect(PIECES.length).toBeGreaterThanOrEqual(21);
    for (const body of refused) {
      const answer = await call("PUT", ada.cookie, body);
      expect([answer.status, answer.body.error]).toEqual([400, "invalid_bag"]);
    }
    expect((await call("GET", ada.cookie)).body.lines).toEqual(kept);
  });

  test("twenty lines is the most a bag holds", async () => {
    const ada = await signUpCustomer();
    const lines = PIECES.slice(0, 20).map((variantId) => ({ variantId, quantity: 1 }));
    expect((await call("PUT", ada.cookie, { lines })).status).toBe(200);
  });

  test("a browser saving for another account than the one signed in is refused", async () => {
    const ada = await signUpCustomer();
    const grace = await signUpCustomer();
    const adaTag = (await call("GET", ada.cookie)).body.owner;
    const lines = [{ variantId: SOCKS, quantity: 1 }];
    const crossed = await call("PUT", grace.cookie, { lines, owner: adaTag });
    expect([crossed.status, crossed.body.error]).toEqual([409, "bag_owner_changed"]);
    expect((await call("GET", grace.cookie)).body.lines).toEqual([]);
    expect((await call("PUT", ada.cookie, { lines, owner: adaTag })).status).toBe(200);
  });

  test("a piece that left the catalogue leaves the bag that is read", async () => {
    const ada = await signUpCustomer();
    await call("PUT", ada.cookie, { lines: [{ variantId: SOCKS, quantity: 1 }] });
    const row = database().query("select id from docs where collection = 'bags'").get() as {
      id: string;
    };
    put("bags", row.id, {
      lines: [
        { variantId: "velune-gone", quantity: 1 },
        { variantId: SOCKS, quantity: 1 },
      ],
      updatedAt: new Date().toISOString(),
    });
    expect((await call("GET", ada.cookie)).body.lines).toEqual([{ variantId: SOCKS, quantity: 1 }]);
  });
});
