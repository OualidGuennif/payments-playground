import { afterAll, beforeAll, test } from "bun:test";
import { Database } from "bun:sqlite";
import { assert, assertEquals, assertRejects } from "../../tools/testing/assert.ts";
import { SCHEMA_SQL } from "./migrations.ts";
import { ProfileStore } from "./profiles.ts";
import { Repository } from "./storage.ts";
import type { PublicProfile } from "./types.ts";

const SERVER_KEY = "aa".repeat(32);
const OTHER_SERVER_KEY = "bb".repeat(32);
let savedServerKey: string | undefined;
beforeAll(() => {
  savedServerKey = process.env.PROFILE_ENCRYPTION_KEY;
  process.env.PROFILE_ENCRYPTION_KEY = SERVER_KEY;
});
afterAll(() => {
  if (savedServerKey === undefined) delete process.env.PROFILE_ENCRYPTION_KEY;
  else process.env.PROFILE_ENCRYPTION_KEY = savedServerKey;
});

const DEFAULT_PROFILE: PublicProfile = {
  id: "default",
  label: "Standard",
  appId: "digital",
  isDefault: true,
  isConfigured: true,
  missingFields: [],
  capabilities: ["adyen-test"],
  updatedAt: "2026-11-28T00:00:00.000Z",
};

const SECRETS = {
  apiKey: "fake-test-api-key",
  merchantAccount: "CrumblesTestAccount",
  clientKey: "test_FAKECLIENTKEY",
  hmacKey: "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff",
};

function storeOn(repository: Repository): ProfileStore {
  return new ProfileStore({
    database: repository.database,
    databasePath: ":memory:",
    appId: "digital",
    defaultProfile: DEFAULT_PROFILE,
    defaultSecrets: { merchantAccount: "PlaygroundAccount" },
  });
}

/** A key of the right shape that is not the one the profile was sealed with. */
function anotherBrowserKey(): string {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

test("a stored profile opens only with the key of the browser that saved it", async () => {
  const repository = new Repository(":memory:");
  try {
    const store = storeOn(repository);
    const { profile, key } = await store.save("  i-love-crumbles  ", SECRETS);
    const mine = new Map([[profile.id, key]]);
    const theirs = new Map([[profile.id, anotherBrowserKey()]]);

    assertEquals(profile.label, "i-love-crumbles");
    assertEquals(await store.getSecrets(profile.id, mine), SECRETS);
    assertEquals(await store.getSecrets(profile.id, new Map()), undefined);
    assertEquals(await store.getSecrets(profile.id, theirs), undefined);
    assertEquals(await store.getPublic(profile.id, theirs), undefined);
    assertEquals(
      (await store.listFor(new Map())).map((entry) => entry.id),
      ["default"],
    );
    assertEquals(
      (await store.listFor(theirs)).map((entry) => entry.id),
      ["default"],
    );
    assertEquals(
      (await store.listFor(mine)).map((entry) => entry.label),
      ["Standard", "i-love-crumbles"],
    );
    assertEquals(store.exists(profile.id), true);
  } finally {
    repository.close();
  }
});

test("the database and the server key, without the browser key, cannot open a profile", async () => {
  const repository = new Repository(":memory:");
  try {
    const store = storeOn(repository);
    const { profile, key } = await store.save("i-love-crumbles", SECRETS);
    const row = repository.database
      .prepare<{ ciphertext: string; nonce: string }, [string]>(
        "SELECT ciphertext, nonce FROM sealed_profiles WHERE id = ?",
      )
      .get(profile.id);
    assert(row, "the sealed row exists");
    const stored = JSON.stringify(row);
    for (const value of Object.values(SECRETS)) assertEquals(stored.includes(value), false);

    // The server key alone, used as the AES key, does not open the row.
    const serverKey = await crypto.subtle.importKey(
      "raw",
      Uint8Array.from(SERVER_KEY.match(/.{2}/g) ?? [], (pair) => Number.parseInt(pair, 16)),
      "AES-GCM",
      false,
      ["decrypt"],
    );
    await assertRejects(() =>
      crypto.subtle.decrypt(
        { name: "AES-GCM", iv: Uint8Array.from(atob(row.nonce), (char) => char.charCodeAt(0)) },
        serverKey,
        Uint8Array.from(atob(row.ciphertext), (char) => char.charCodeAt(0)),
      ),
    );

    // The browser key with another server key does not open it either: both halves are needed.
    process.env.PROFILE_ENCRYPTION_KEY = OTHER_SERVER_KEY;
    try {
      assertEquals(await store.getSecrets(profile.id, new Map([[profile.id, key]])), undefined);
    } finally {
      process.env.PROFILE_ENCRYPTION_KEY = SERVER_KEY;
    }
  } finally {
    repository.close();
  }
});

test("a profile needs an alias, all four values, a TEST client key and a hex HMAC key", async () => {
  const repository = new Repository(":memory:");
  try {
    const store = storeOn(repository);
    const { hmacKey: _hmac, ...withoutHmac } = SECRETS;
    await assertRejects(() => store.save("i-love-crumbles", withoutHmac), Error, "HMAC key");
    await assertRejects(() => store.save("x", SECRETS), Error, "at least 2 characters");
    await assertRejects(
      () => store.save("i-love-crumbles", { ...SECRETS, clientKey: "live_FAKE" }),
      Error,
      "LIVE client key",
    );
    await assertRejects(
      () => store.save("i-love-crumbles", { ...SECRETS, hmacKey: "not-hex" }),
      Error,
      "hexadecimal",
    );
    const { profile, key } = await store.save("i-love-crumbles", {
      ...SECRETS,
      webhookBasicAuthPassword: "dropped",
    });
    // Only the four values a profile needs are sealed.
    assertEquals(await store.getSecrets(profile.id, new Map([[profile.id, key]])), SECRETS);
  } finally {
    repository.close();
  }
});

test("only the browser holding its key deletes a profile", async () => {
  const repository = new Repository(":memory:");
  try {
    const store = storeOn(repository);
    const { profile, key } = await store.save("i-love-crumbles", SECRETS);
    assertEquals(await store.delete(profile.id, new Map()), false);
    assertEquals(
      await store.delete(profile.id, new Map([[profile.id, anotherBrowserKey()]])),
      false,
    );
    assertEquals(await store.delete(profile.id, new Map([[profile.id, key]])), true);
    assertEquals(store.exists(profile.id), false);
    await assertRejects(() => store.delete("default", new Map()), Error, "cannot be deleted");
  } finally {
    repository.close();
  }
});

test("profiles sealed under the server key alone are dropped at start", () => {
  const database = new Database(":memory:");
  try {
    database.exec(
      `CREATE TABLE profiles (id TEXT PRIMARY KEY, app_id TEXT, label TEXT,
       encrypted_secrets TEXT, nonce TEXT, created_at TEXT, updated_at TEXT);
       INSERT INTO profiles VALUES ('old', 'digital', 'old', 'x', 'y', 'z', 'z');`,
    );
    database.exec(SCHEMA_SQL);
    const tables = database
      .prepare<{ name: string }, []>("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all()
      .map((row) => row.name);
    assertEquals(tables.includes("profiles"), false);
    assertEquals(tables.includes("sealed_profiles"), true);
  } finally {
    database.close();
  }
});
