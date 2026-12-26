import { test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assertEquals, assertThrows } from "../../tools/testing/assert.ts";
import { loadServerConfig, restoreDevEnvFile, unquoteEnvValue } from "./config.ts";

test("a dev .env reloaded by Next gets its `$` values back, and the shell's keys stay", () => {
  const folder = mkdtempSync(join(tmpdir(), "dev-env-"));
  try {
    const file = join(folder, ".env");
    writeFileSync(
      file,
      "ADYEN_API_KEY=AQE$abc-x\nHMAC_KEY=AB$cd\nPORT=8000\nPUBLIC_ORIGIN=http://x\n",
    );
    // What Next's loader leaves after it expanded `$abc` and `$cd` to nothing; HMAC_KEY came from
    // the shell, and Next set PORT to the port it listens on.
    const dev = (): Record<string, string | undefined> => ({
      ADYEN_API_KEY: "AQE-x",
      HMAC_KEY: "shell",
      PORT: "8001",
      PUBLIC_ORIGIN: "http://y",
      NODE_ENV: "development",
      AEION_DEV_ENV_FILE: file,
      AEION_DEV_ENV_SHELL_KEYS: "HMAC_KEY",
    });
    const current = () => ({
      ADYEN_API_KEY: "AQE-x",
      HMAC_KEY: "shell",
      PORT: "8001",
      PUBLIC_ORIGIN: "http://y",
    });
    const env = dev();
    const values: Record<string, string> = current();
    restoreDevEnvFile(values, env);
    assertEquals(values.ADYEN_API_KEY, "AQE$abc-x");
    assertEquals(env.ADYEN_API_KEY, "AQE$abc-x");
    assertEquals(values.HMAC_KEY, "shell");
    assertEquals(env.HMAC_KEY, "shell");
    // No `$`, so Next's loader read it right: what the process holds now stands.
    assertEquals(values.PORT, "8001");
    assertEquals(values.PUBLIC_ORIGIN, "http://y");

    // The file named, but not by the dev launcher or not in dev: nothing is taken from it.
    const changes: Record<string, string | undefined>[] = [
      { NODE_ENV: "production" },
      { NODE_ENV: undefined },
      { AEION_DEV_ENV_SHELL_KEYS: undefined },
    ];
    for (const change of changes) {
      const other: Record<string, string | undefined> = { ...dev(), ...change };
      const otherValues: Record<string, string> = current();
      restoreDevEnvFile(otherValues, other);
      assertEquals(otherValues.ADYEN_API_KEY, "AQE-x");
      assertEquals(other.ADYEN_API_KEY, "AQE-x");
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("an env value quoted by `docker run --env-file` is read without its quotes", () => {
  assertEquals(unquoteEnvValue('"AQE-test-key"'), "AQE-test-key");
  assertEquals(unquoteEnvValue("'8001'"), "8001");
  assertEquals(unquoteEnvValue("plain"), "plain");
  assertEquals(unquoteEnvValue('"unbalanced'), '"unbalanced');
  assertEquals(unquoteEnvValue('"'), '"');
  assertEquals(unquoteEnvValue(""), "");
});

/** The config read with this client key, from an empty folder: no local file adds a value. */
function configWith(clientKey: string) {
  const folder = mkdtempSync(join(tmpdir(), "config-"));
  const cwd = process.cwd();
  const saved = process.env.ADYEN_CLIENT_KEY;
  try {
    process.chdir(folder);
    process.env.ADYEN_CLIENT_KEY = clientKey;
    return loadServerConfig("digital");
  } finally {
    process.chdir(cwd);
    if (saved === undefined) delete process.env.ADYEN_CLIENT_KEY;
    else process.env.ADYEN_CLIENT_KEY = saved;
    rmSync(folder, { recursive: true, force: true });
  }
}

test("a client key pasted with spaces around it is read without them", () => {
  const config = configWith("  test_FAKECLIENTKEY ");
  assertEquals(config.defaultSecrets.clientKey, "test_FAKECLIENTKEY");
  assertEquals(config.defaultProfile.missingFields.includes("clientKey"), false);
  assertEquals(configWith("   ").defaultProfile.missingFields.includes("clientKey"), true);
});

test("a client key without Adyen's test mark stops the config", () => {
  assertThrows(() => configWith("pub_FAKECLIENTKEY"), Error, "must be a TEST client key");
});
