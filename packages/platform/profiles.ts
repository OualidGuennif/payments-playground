// Spec: knowledge/components/platform-package.md
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Database, SQLQueryBindings } from "bun:sqlite";
import type { AppId, ProfileSecrets, PublicProfile } from "./types.ts";
import { isTestClientKey, profileIsTestOnly } from "./test-only.ts";

// ADR-024: a stored profile opens only with two keys together, PROFILE_ENCRYPTION_KEY and a
// random key that only the browser that saved it holds. The database and the server's
// environment, even taken together, cannot open it; the browser's key reaches the server only
// inside that browser's own requests.

const encoder = new TextEncoder();
const decoder = new TextDecoder();

interface ProfileRow {
  id: string;
  app_id: AppId;
  label: string;
  ciphertext: string;
  nonce: string;
  created_at: string;
}

/** The browser keys a request carried, by profile id. */
export type ProfileKeys = ReadonlyMap<string, string>;

/** How long a browser key lives (Chrome's cap for a cookie); a row is unreachable after that. */
export const PROFILE_KEY_MAX_AGE_SECONDS = 60 * 60 * 24 * 400;

const BROWSER_KEY = /^[A-Za-z0-9_-]{43}$/;
const HMAC_KEY = /^(?:[0-9a-f]{2}){16,}$/i;

function encodeBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function decodeBase64(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}

function encodeBase64Url(bytes: Uint8Array): string {
  return encodeBase64(bytes).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function decodeBase64Url(value: string): Uint8Array {
  return decodeBase64(value.replaceAll("-", "+").replaceAll("_", "/") + "=");
}

function arrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function parseKey(value: string): Uint8Array {
  if (/^[a-f0-9]{64}$/i.test(value)) {
    return Uint8Array.from(value.match(/.{2}/g) ?? [], (pair) => Number.parseInt(pair, 16));
  }
  const decoded = decodeBase64(value);
  if (decoded.byteLength !== 32) {
    throw new Error("PROFILE_ENCRYPTION_KEY must be 32-byte Base64 or 64-character hex.");
  }
  return decoded;
}

function localKeyPath(databasePath: string): string {
  return `${databasePath}.profile-key`;
}

/** PROFILE_ENCRYPTION_KEY, or locally the key file beside the database; the feedback store
 *  derives its own key from it (ADR-037). */
export function resolveEncryptionKey(databasePath: string): Uint8Array {
  const configured = process.env.PROFILE_ENCRYPTION_KEY;
  if (configured) return parseKey(configured);

  if (process.env.RENDER) {
    throw new Error(
      "PROFILE_ENCRYPTION_KEY is required before saving custom profiles in a hosted environment.",
    );
  }

  const keyPath = localKeyPath(databasePath);
  try {
    return decodeBase64(readFileSync(keyPath, "utf8").trim());
  } catch {
    const key = crypto.getRandomValues(new Uint8Array(32));
    mkdirSync(dirname(keyPath), { recursive: true });
    writeFileSync(keyPath, encodeBase64(key), { mode: 0o600 });
    try {
      chmodSync(keyPath, 0o600);
    } catch {
      // chmod is not available on every host; file remains inside ignored data/.
    }
    return key;
  }
}

/** The four values a stored profile needs, and nothing else from the request body. */
function storedSecrets(input: ProfileSecrets): ProfileSecrets {
  const value = (field: keyof ProfileSecrets) =>
    typeof input[field] === "string" ? input[field].trim() : "";
  const secrets = {
    apiKey: value("apiKey"),
    merchantAccount: value("merchantAccount"),
    clientKey: value("clientKey"),
    hmacKey: value("hmacKey"),
  };
  if (!secrets.apiKey || !secrets.merchantAccount || !secrets.clientKey || !secrets.hmacKey) {
    throw new Error(
      "A profile needs a merchant account, an API key, a client key and a webhook HMAC key.",
    );
  }
  if (!isTestClientKey(secrets.clientKey)) {
    throw new Error("The client key must be a TEST client key (test_…).");
  }
  if (!HMAC_KEY.test(secrets.hmacKey)) {
    throw new Error("The webhook HMAC key must be the hexadecimal key Adyen generated.");
  }
  return secrets;
}

function publicFrom(row: ProfileRow, secrets: ProfileSecrets): PublicProfile {
  return {
    id: row.id,
    label: row.label,
    appId: row.app_id,
    isDefault: false,
    isConfigured: true,
    missingFields: [],
    merchantAccount: secrets.merchantAccount,
    capabilities: ["adyen-test"],
    updatedAt: row.created_at,
  };
}

export class ProfileStore {
  readonly #database: Database;
  readonly #databasePath: string;
  readonly #appId: AppId;
  readonly #defaultProfile: PublicProfile;
  readonly #defaultSecrets: ProfileSecrets;

  constructor(input: {
    database: Database;
    databasePath: string;
    appId: AppId;
    defaultProfile: PublicProfile;
    defaultSecrets: ProfileSecrets;
  }) {
    this.#database = input.database;
    this.#databasePath = input.databasePath;
    this.#appId = input.appId;
    this.#defaultProfile = input.defaultProfile;
    this.#defaultSecrets = input.defaultSecrets;
  }

  // HKDF's extract step is HMAC keyed by the server key over the browser key, so the result
  // stays unknown while either of the two is; the profile id binds a ciphertext to its row.
  async #sealingKey(id: string, browserKey: string): Promise<CryptoKey> {
    const material = await crypto.subtle.importKey(
      "raw",
      arrayBuffer(decodeBase64Url(browserKey)),
      "HKDF",
      false,
      ["deriveKey"],
    );
    return await crypto.subtle.deriveKey(
      {
        name: "HKDF",
        hash: "SHA-256",
        salt: arrayBuffer(resolveEncryptionKey(this.#databasePath)),
        info: encoder.encode(`profile:${this.#appId}:${id}`),
      },
      material,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
  }

  #row(id: string): ProfileRow | undefined {
    return (
      this.#database
        .prepare<ProfileRow, SQLQueryBindings[]>(
          "SELECT * FROM sealed_profiles WHERE app_id = ? AND id = ?",
        )
        .get(this.#appId, id) ?? undefined
    );
  }

  /** The row's secrets, or undefined when the browser key is missing or does not open it. */
  async #open(row: ProfileRow, keys: ProfileKeys): Promise<ProfileSecrets | undefined> {
    const browserKey = keys.get(row.id);
    if (!browserKey || !BROWSER_KEY.test(browserKey)) return undefined;
    try {
      const plaintext = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: arrayBuffer(decodeBase64(row.nonce)) },
        await this.#sealingKey(row.id, browserKey),
        arrayBuffer(decodeBase64(row.ciphertext)),
      );
      return JSON.parse(decoder.decode(plaintext)) as ProfileSecrets;
    } catch {
      return undefined;
    }
  }

  /** The default profile, then every stored profile these browser keys open, newest first. */
  async listFor(keys: ProfileKeys): Promise<PublicProfile[]> {
    const profiles: PublicProfile[] = [this.#defaultProfile];
    const rows = [...keys.keys()]
      .map((id) => this.#row(id))
      .filter((row): row is ProfileRow => row !== undefined)
      .sort((left, right) => right.created_at.localeCompare(left.created_at));
    for (const row of rows) {
      const secrets = await this.#open(row, keys);
      if (secrets) profiles.push(publicFrom(row, secrets));
    }
    return profiles;
  }

  async getPublic(id: string, keys: ProfileKeys): Promise<PublicProfile | undefined> {
    if (id === "default") return this.#defaultProfile;
    const row = this.#row(id);
    const secrets = row ? await this.#open(row, keys) : undefined;
    return row && secrets ? publicFrom(row, secrets) : undefined;
  }

  async getSecrets(id: string, keys: ProfileKeys): Promise<ProfileSecrets | undefined> {
    if (id === "default") return { ...this.#defaultSecrets };
    const row = this.#row(id);
    return row ? await this.#open(row, keys) : undefined;
  }

  /** Whether a stored profile exists, without opening it: a webhook for it may wait. */
  exists(id: string): boolean {
    return id !== "default" && this.#row(id) !== undefined;
  }

  /**
   * Seals a new profile and returns the browser key that opens it, which this store never
   * keeps: the caller hands it to the browser and forgets it.
   */
  async save(
    label: string,
    input: ProfileSecrets,
  ): Promise<{ profile: PublicProfile; key: string }> {
    const normalizedLabel = label.trim().slice(0, 80);
    if (normalizedLabel.length < 2) {
      throw new Error("Profile label must contain at least 2 characters.");
    }
    profileIsTestOnly(input);
    const secrets = storedSecrets(input);
    const id = crypto.randomUUID();
    const key = encodeBase64Url(crypto.getRandomValues(new Uint8Array(32)));
    const nonce = crypto.getRandomValues(new Uint8Array(12));
    const ciphertext = new Uint8Array(
      await crypto.subtle.encrypt(
        { name: "AES-GCM", iv: arrayBuffer(nonce) },
        await this.#sealingKey(id, key),
        encoder.encode(JSON.stringify(secrets)),
      ),
    );
    const now = new Date();
    const expired = new Date(now.getTime() - PROFILE_KEY_MAX_AGE_SECONDS * 1000).toISOString();
    // No browser holds a key this old any more, so nobody can open these rows.
    this.#database
      .prepare("DELETE FROM sealed_profiles WHERE app_id = ? AND created_at < ?")
      .run(this.#appId, expired);
    this.#database
      .prepare(
        `INSERT INTO sealed_profiles (id, app_id, label, ciphertext, nonce, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        this.#appId,
        normalizedLabel,
        encodeBase64(ciphertext),
        encodeBase64(nonce),
        now.toISOString(),
      );
    const row = this.#row(id) as ProfileRow;
    return { profile: publicFrom(row, secrets), key };
  }

  /** Deletes a stored profile, only for a request whose browser key opens it. */
  async delete(id: string, keys: ProfileKeys): Promise<boolean> {
    if (id === "default") {
      throw new Error("The environment-backed default profile cannot be deleted.");
    }
    const row = this.#row(id);
    if (!row || !(await this.#open(row, keys))) return false;
    return (
      this.#database
        .prepare("DELETE FROM sealed_profiles WHERE app_id = ? AND id = ?")
        .run(this.#appId, id).changes > 0
    );
  }
}
