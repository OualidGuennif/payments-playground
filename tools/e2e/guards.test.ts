// Spec: knowledge/operations/build-and-test.md
import { describe, expect, test } from "bun:test";
import { formsOf, refusedArgument, scrub, secretsOf, unsafeSecrets } from "./launch.ts";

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
});
