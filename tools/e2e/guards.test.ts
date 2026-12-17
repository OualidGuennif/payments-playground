// Spec: knowledge/operations/build-and-test.md
import { describe, expect, test } from "bun:test";
import {
  formsOf,
  playwrightEnv,
  refusedArgument,
  refusedEnvironment,
  scrub,
  secretsOf,
  unsafeAppKeys,
  unsafeSecrets,
} from "./launch.ts";

// Dummy values are built at run time: a literal shaped like a key would trip the secret scan.
const plain = "w".repeat(10);
const quoted = `${"q".repeat(6)}"\\${"z".repeat(4)}`;
const spaced = `${"m".repeat(5)} &${"n".repeat(5)}`;

describe("unsafeSecrets", () => {
  test("names a value shorter than eight characters, never the value", () => {
    expect(unsafeSecrets({ CONSOLE_PASSWORD: "r".repeat(6) })).toEqual(["CONSOLE_PASSWORD"]);
  });

  test("names a value on more than one line", () => {
    const lines = `${"a".repeat(8)}\n${"b".repeat(8)}`;
    expect(unsafeSecrets({ A: lines, B: `${"c".repeat(8)}\r` })).toEqual(["A", "B"]);
  });

  test("accepts a long single-line value and ignores one that is not set", () => {
    expect(unsafeSecrets({ A: plain, B: undefined, C: "" })).toEqual([]);
  });
});

describe("formsOf and secretsOf", () => {
  test("cover the JSON-escaped and URL-encoded forms", () => {
    const forms = formsOf(quoted);
    expect(forms).toContain(quoted);
    expect(forms).toContain(JSON.stringify(quoted).slice(1, -1));
    expect(formsOf(spaced)).toContain(encodeURIComponent(spaced));
  });

  test("the scrubber removes every form Playwright prints", () => {
    const secrets = secretsOf([quoted, spaced]);
    const printed = `fill("${quoted}") ${JSON.stringify({ v: quoted })} ?q=${encodeURIComponent(spaced)}`;
    const scrubbed = scrub(printed, secrets);
    expect(scrubbed).not.toContain(quoted);
    expect(scrubbed).not.toContain(JSON.stringify(quoted).slice(1, -1));
    expect(scrubbed).not.toContain(encodeURIComponent(spaced));
  });

  test("keeps values under eight characters out, which the runner refuses before", () => {
    expect(secretsOf(["s".repeat(7)])).toEqual([]);
  });
});

describe("refusedArgument", () => {
  test("allows filters and the options that write no artifact", () => {
    const allowed = ["digital.e2e.ts", "-g", "Drop-in", "--grep=card", "--grep-invert", "paypal"];
    allowed.push(
      "--repeat-each=2",
      "--workers",
      "1",
      "-j",
      "2",
      "--max-failures=1",
      "-x",
      "--list",
    );
    expect(refusedArgument(allowed)).toBeUndefined();
  });

  test("refuses another config, output folder or reporter, naming the argument", () => {
    expect(refusedArgument(["--config", "other.config.ts"])).toBe("--config");
    expect(refusedArgument(["--output=/var/tmp/elsewhere"])).toBe("--output=/var/tmp/elsewhere");
    expect(refusedArgument(["--reporter=json"])).toBe("--reporter=json");
  });

  test("refuses recording, interactive and unknown options", () => {
    for (const arg of ["--trace=on", "--video", "--screenshot=on", "--ui", "--debug", "--headed"]) {
      expect(refusedArgument([arg])).toBe(arg);
    }
    expect(refusedArgument(["--"])).toBe("--");
  });

  test("refuses an option-shaped value and a missing value", () => {
    expect(refusedArgument(["-g", "--config", "other.config.ts"])).toBe("-g");
    expect(refusedArgument(["--workers"])).toBe("--workers");
  });

  test("refuses a short option with =, which Playwright reads as part of the value", () => {
    for (const arg of ["-j=1", "-g=Drop-in", "-x=1"]) expect(refusedArgument([arg])).toBe(arg);
    expect(refusedArgument(["-j", "1", "-g", "Drop-in", "--workers=1"])).toBeUndefined();
  });
});

describe("unsafeAppKeys", () => {
  test("names each started app's short or multiline Adyen key with its folder", () => {
    const apps = [{ directory: "apps/one" }, { directory: "apps/two" }];
    const values: Record<string, Record<string, string>> = {
      "apps/one": { ADYEN_API_KEY: "k".repeat(6), ADYEN_CLIENT_KEY: plain },
      "apps/two": { ADYEN_HMAC_KEY: `${"h".repeat(8)}\n`, ADYEN_API_KEY: plain },
    };
    const setting = (app: { directory: string }, key: string) => values[app.directory][key];
    expect(unsafeAppKeys(apps, setting)).toEqual([
      "ADYEN_API_KEY (apps/one)",
      "ADYEN_HMAC_KEY (apps/two)",
    ]);
  });

  test("accepts long single-line keys and keys that are not set", () => {
    expect(unsafeAppKeys([{ directory: "apps/one" }], () => plain)).toEqual([]);
    expect(unsafeAppKeys([{ directory: "apps/one" }], () => undefined)).toEqual([]);
  });
});

describe("refusedEnvironment and playwrightEnv", () => {
  test("names every Playwright, debug and Node option variable the caller set", () => {
    const env = {
      PW_TEST_REPORTER: "json",
      PLAYWRIGHT_LAST_RUN_OUTPUT_FILE: "x",
      PW_TEST_CONNECT_WS_ENDPOINT: "ws://127.0.0.1:9",
      PWDEBUG: "1",
      PWTEST_WATCH: "1",
      SELENIUM_REMOTE_URL: "http://127.0.0.1:9",
      DEBUG: "pw:api",
      NODE_OPTIONS: "--require x",
      PLAYWRIGHT_BROWSERS_PATH: "/opt/browsers",
      PATH: "/usr/bin",
      UNSET: undefined,
    };
    expect(refusedEnvironment(env)).toEqual([
      "DEBUG",
      "NODE_OPTIONS",
      "PLAYWRIGHT_LAST_RUN_OUTPUT_FILE",
      "PWDEBUG",
      "PWTEST_WATCH",
      "PW_TEST_CONNECT_WS_ENDPOINT",
      "PW_TEST_REPORTER",
      "SELENIUM_REMOTE_URL",
    ]);
  });

  test("the child gets the system basics and the runner's values, never the rest", () => {
    const caller = {
      PATH: "/usr/bin",
      HOME: "/home/x",
      PLAYWRIGHT_BROWSERS_PATH: "/opt/browsers",
      E2E_BASE_URL: "https://store.example",
      ADYEN_API_KEY: plain,
      OPENAI_API_KEY: plain,
      PW_TEST_REPORTER: "json",
    };
    expect(playwrightEnv(caller, { E2E_URL_AGENTIC: "http://127.0.0.1:8003" })).toEqual({
      PATH: "/usr/bin",
      HOME: "/home/x",
      PLAYWRIGHT_BROWSERS_PATH: "/opt/browsers",
      E2E_BASE_URL: "https://store.example",
      E2E_URL_AGENTIC: "http://127.0.0.1:8003",
    });
  });
});
