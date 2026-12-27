// Spec: knowledge/components/platform-package.md
// @req REQ-002
import { afterAll, beforeAll, test } from "bun:test";
import { assert, assertEquals } from "../../tools/testing/assert.ts";
import { createPlatformApi, type PlatformContext } from "./base-api.ts";
import { ProfileStore } from "./profiles.ts";
import { Repository } from "./storage.ts";

// Made-up values, each one easy to find in an answer.
const SECRETS = {
  apiKey: "AQE-made-up-api-key-0123456789",
  merchantAccount: "MadeUpMerchant",
  clientKey: "test_MADEUPCLIENTKEY",
  hmacKey: "0123456789abcdef".repeat(4),
  webhookBasicAuthUser: "made-up-webhook-user",
  webhookBasicAuthPassword: "made-up-webhook-password",
};
const STORED = {
  apiKey: "AQE-made-up-stored-key-9876543210",
  merchantAccount: "StoredMerchant",
  clientKey: "test_STOREDCLIENTKEY",
  hmacKey: "fedcba9876543210".repeat(4),
};
const SIGNING_SECRET = "made-up-signing-secret";
const ENCRYPTION_KEY = "ab".repeat(32);
const NEVER_SENT = [
  SECRETS.apiKey,
  SECRETS.hmacKey,
  SECRETS.webhookBasicAuthUser,
  SECRETS.webhookBasicAuthPassword,
  STORED.apiKey,
  STORED.hmacKey,
  SIGNING_SECRET,
  ENCRYPTION_KEY,
];

let keptKey: string | undefined;
beforeAll(() => {
  keptKey = process.env.PROFILE_ENCRYPTION_KEY;
  process.env.PROFILE_ENCRYPTION_KEY = ENCRYPTION_KEY;
});
afterAll(() => {
  if (keptKey === undefined) delete process.env.PROFILE_ENCRYPTION_KEY;
  else process.env.PROFILE_ENCRYPTION_KEY = keptKey;
});

/** A shop whose secrets are all set, with one more profile that a browser stored. */
async function configuredShop() {
  const repository = new Repository(":memory:");
  const profiles = new ProfileStore({
    database: repository.database,
    databasePath: ":memory:",
    appId: "digital",
    defaultProfile: {
      id: "default",
      label: "Standard",
      appId: "digital",
      isDefault: true,
      isConfigured: true,
      missingFields: [],
      capabilities: ["adyen-test"],
      updatedAt: "2026-12-27T00:00:00.000Z",
    },
    defaultSecrets: SECRETS,
  });
  const { profile, key } = await profiles.save("Stored by a browser", STORED);
  const context = {
    appId: "digital",
    config: { signingSecret: SIGNING_SECRET, publicOrigin: "http://127.0.0.1" },
    repository,
    profiles,
  } as unknown as PlatformContext;
  return {
    api: createPlatformApi(context),
    cookie: `adyen_key_digital_${profile.id}=${key}`,
    close: () => repository.close(),
  };
}

/** Everything the browser receives: the headers, then the body. */
async function received(answer: Response): Promise<{ text: string; body: string }> {
  const headers = [...answer.headers].map(([name, value]) => `${name}: ${value}`).join("\n");
  const body = await answer.text();
  return { text: `${headers}\n${body}`, body };
}

function holdsNoSecret(text: string, where: string) {
  for (const secret of NEVER_SENT) {
    for (const form of [secret, encodeURIComponent(secret), btoa(secret)]) {
      assert(!text.includes(form), `${where} holds a secret starting with ${secret.slice(0, 8)}`);
    }
  }
}

/** The page's own requests, from a browser with a stored profile and from one without. */
async function neverHoldsASecret(path: string) {
  const shop = await configuredShop();
  try {
    for (const cookie of [undefined, shop.cookie]) {
      const answer = await shop.api.handle(
        new Request(`http://127.0.0.1${path}`, { headers: cookie ? { cookie } : {} }),
      );
      assertEquals(answer.status, 200);
      const { text } = await received(answer);
      holdsNoSecret(text, `${path} ${cookie ? "with" : "without"} the browser's key`);
      // The stored profile shows only to the browser that holds its key.
      assertEquals(text.includes("Stored by a browser"), cookie !== undefined);
    }
  } finally {
    shop.close();
  }
}

test("the answer that starts a page holds no secret key of the server", () =>
  neverHoldsASecret("/api/bootstrap"));

test("the list of profiles holds no secret key of the server", () =>
  neverHoldsASecret("/api/profiles"));

test("the first answer gives the public key and says only that a webhook key exists", async () => {
  const shop = await configuredShop();
  try {
    const answer = await shop.api.handle(new Request("http://127.0.0.1/api/bootstrap"));
    const first = JSON.parse((await received(answer)).body);
    assertEquals(first.clientKey, SECRETS.clientKey);
    assertEquals(first.webhookHmacConfigured, true);
    assertEquals(first.environment, "TEST");
  } finally {
    shop.close();
  }
});
