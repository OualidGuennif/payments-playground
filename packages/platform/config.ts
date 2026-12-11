// Spec: knowledge/components/platform-package.md
import { readFileSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { parseDotenv } from "./dotenv.ts";
import type { AppId, ProfileSecrets, PublicProfile } from "./types.ts";
import { isTestClientKey, profileIsTestOnly } from "./test-only.ts";
import { consolePasswordFrom } from "./console-auth.ts";

export interface ServerConfig {
  appId: AppId;
  port: number;
  publicOrigin: string;
  databasePath: string;
  signingSecret: string;
  /** CONSOLE_PASSWORD when it has 16 characters or more; otherwise there is no console (ADR-036). */
  consolePassword?: string;
  defaultProfile: PublicProfile;
  defaultSecrets: ProfileSecrets;
}

function readEnvFile(path: string): Record<string, string> {
  try {
    return parseDotenv(readFileSync(path, "utf8"));
  } catch {
    return {};
  }
}

/**
 * `docker run --env-file` passes `KEY="value"` through with its quotes, unlike
 * every dotenv parser, so a .env written for local dev handed Adyen an API key
 * wrapped in quotes and got 401s. No credential here is quoted.
 */
export function unquoteEnvValue(value: string): string {
  const quoted =
    value.length >= 2 && (value[0] === '"' || value[0] === "'") && value.at(-1) === value[0];
  return quoted ? value.slice(1, -1) : value;
}

function environmentWithLocalFallback(): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined) continue;
    const unquoted = unquoteEnvValue(value);
    values[key] = unquoted;
    // Written back too: profiles.ts and the Basic Auth check read process.env
    // directly, and both are set up after this on every startup.
    if (unquoted !== value) process.env[key] = unquoted;
  }
  // turbopackIgnore: Next's dev server would otherwise trace these paths, watch them, and refresh
  // every open page each time a request writes the database.
  const cwd = /* turbopackIgnore: true */ process.cwd();
  const candidates = [
    values.LEGACY_ENV_PATH,
    join(cwd, ".env"),
    join(cwd, "..", ".env"),
    join(cwd, "..", "checkoutPlayground copie", ".env"),
    join(cwd, "..", "..", "..", "checkoutPlayground copie", ".env"),
    join(cwd, "checkoutPlayground copie", ".env"),
  ].filter((candidate): candidate is string => Boolean(candidate));

  restoreDevEnvFile(values);
  for (const candidate of candidates) {
    const absolute = isAbsolute(candidate) ? candidate : resolve(candidate);
    for (const [key, value] of Object.entries(readEnvFile(absolute))) {
      if (!values[key]) values[key] = value;
    }
  }
  return values;
}

/**
 * Under `bun run dev:*`, Next re-reads a .env it sees change with its own loader, which ignores
 * __NEXT_PROCESSED_ENV and expands `$name`: adding a line to the file cut an Adyen key holding `$`
 * and every session got 401 (2026-12-11). tools/dev/bun-app.ts names the file and the keys the
 * shell set; every other value of the file that holds a `$` is taken again as written, here and
 * in process.env. Only those: Next sets PORT itself to the port it listens on. Only in dev: the
 * file named alone must never outrank a host's variables.
 */
export function restoreDevEnvFile(
  values: Record<string, string>,
  env: Record<string, string | undefined> = process.env,
): void {
  const file = env.AEION_DEV_ENV_FILE;
  const shellKeys = env.AEION_DEV_ENV_SHELL_KEYS;
  if (!file || shellKeys === undefined || env.NODE_ENV !== "development") return;
  const fromShell = new Set(shellKeys.split(","));
  for (const [key, value] of Object.entries(readEnvFile(file))) {
    if (!value.includes("$") || fromShell.has(key) || values[key] === value) continue;
    values[key] = value;
    env[key] = value;
  }
}

function secretsFrom(values: Record<string, string>): ProfileSecrets {
  return {
    apiKey: values.ADYEN_API_KEY,
    merchantAccount: values.ADYEN_MERCHANT_ACCOUNT,
    clientKey: values.ADYEN_CLIENT_KEY,
    hmacKey: values.ADYEN_HMAC_KEY ?? values.HMAC_KEY,
    webhookBasicAuthUser: values.WEBHOOK_BASIC_AUTH_USER,
    webhookBasicAuthPassword: values.WEBHOOK_BASIC_AUTH_PASSWORD,
  };
}

/** Both apps render Adyen Web, so both need the publishable client key. */
export const REQUIRED_SECRETS: Array<keyof ProfileSecrets> = [
  "apiKey",
  "merchantAccount",
  "clientKey",
];

// Next bundles the proxy, the pages and the route handlers separately, so each loads this module
// on its own; one value per process keeps a cookie one of them signed valid for the others.
const EPHEMERAL = Symbol.for("suite.platform.ephemeralSigningSecrets");

function ephemeralSecret(appId: AppId): string {
  const store = globalThis as typeof globalThis & { [EPHEMERAL]?: Map<AppId, string> };
  store[EPHEMERAL] ??= new Map();
  const secrets = store[EPHEMERAL];
  let secret = secrets.get(appId);
  if (!secret) {
    secret = `ephemeral-${appId}-${crypto.randomUUID()}`;
    secrets.set(appId, secret);
  }
  return secret;
}

export function loadServerConfig(appId: AppId): ServerConfig {
  const values = environmentWithLocalFallback();
  const secrets = secretsFrom(values);
  profileIsTestOnly(secrets);
  const missingFields = REQUIRED_SECRETS.filter((field) => !secrets[field]);
  if (secrets.clientKey && !isTestClientKey(secrets.clientKey)) {
    missingFields.push("clientKey");
  }
  const port = Number(values.PORT || 8000);
  const publicOrigin = values.PUBLIC_ORIGIN || `http://localhost:${port}`;
  const defaultDb = join(/* turbopackIgnore: true */ process.cwd(), "data", `${appId}.sqlite`);

  return {
    appId,
    port,
    publicOrigin,
    databasePath: values.DATABASE_PATH || defaultDb,
    signingSecret: values.SESSION_SIGNING_SECRET || ephemeralSecret(appId),
    consolePassword: consolePasswordFrom(values.CONSOLE_PASSWORD),
    defaultProfile: {
      id: "default",
      label: "Standard",
      appId,
      isDefault: true,
      isConfigured: missingFields.length === 0,
      missingFields,
      merchantAccount: secrets.merchantAccount,
      capabilities: ["adyen-test"],
      updatedAt: new Date().toISOString(),
    },
    defaultSecrets: secrets,
  };
}
