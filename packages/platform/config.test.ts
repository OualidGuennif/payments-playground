import { test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assertEquals } from "../../testing/assert.ts";
import { restoreDevEnvFile, unquoteEnvValue } from "./config.ts";

test("a dev .env reloaded by Next gets its `$` values back, and the shell's keys stay", () => {
  const folder = mkdtempSync(join(tmpdir(), "dev-env-"));
  try {
    const file = join(folder, ".env");
    writeFileSync(file, "ADYEN_API_KEY=AQE$abc-x\nPORT=8001\n");
    // What Next's loader leaves after it expanded `$abc` to nothing; PORT came from the shell.
    const env: Record<string, string | undefined> = {
      ADYEN_API_KEY: "AQE-x",
      PORT: "9000",
      AEION_DEV_ENV_FILE: file,
      AEION_DEV_ENV_SHELL_KEYS: "PORT",
    };
    const values: Record<string, string> = { ADYEN_API_KEY: "AQE-x", PORT: "9000" };
    restoreDevEnvFile(values, env);
    assertEquals(values.ADYEN_API_KEY, "AQE$abc-x");
    assertEquals(env.ADYEN_API_KEY, "AQE$abc-x");
    assertEquals(values.PORT, "9000");
    assertEquals(env.PORT, "9000");

    // Outside `bun run dev:*` nothing names the file, and nothing is read.
    const plain: Record<string, string | undefined> = { ADYEN_API_KEY: "AQE-x" };
    const plainValues: Record<string, string> = { ADYEN_API_KEY: "AQE-x" };
    restoreDevEnvFile(plainValues, plain);
    assertEquals(plainValues.ADYEN_API_KEY, "AQE-x");
    assertEquals(plain.ADYEN_API_KEY, "AQE-x");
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
