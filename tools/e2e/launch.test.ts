// Spec: knowledge/operations/build-and-test.md
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { lineScrubber, removeErrorContexts, scrub, secretsOf } from "./launch.ts";

const SECRET = "dummy-Secret-0123456789";

describe("scrub", () => {
  test("replaces every exact occurrence", () => {
    expect(scrub(`fill("${SECRET}") and ${SECRET}`, [SECRET])).toBe('fill("…") and …');
  });

  test("leaves text without a secret as it is", () => {
    expect(scrub("nothing here", [SECRET])).toBe("nothing here");
  });
});

describe("secretsOf", () => {
  test("drops unset and short values and puts the longest first", () => {
    expect(secretsOf([undefined, "", "short", "abcdefgh", "abcdefgh-longer"])).toEqual([
      "abcdefgh-longer",
      "abcdefgh",
    ]);
  });
});

describe("lineScrubber", () => {
  test("catches a secret split across two chunks", () => {
    const written: string[] = [];
    const scrubber = lineScrubber([SECRET], (text) => written.push(text));
    scrubber.push(`  fill("${SECRET.slice(0, 7)}`);
    scrubber.push(`${SECRET.slice(7)}")\nnext line\n`);
    scrubber.end();
    expect(written.join("")).toBe('  fill("…")\nnext line\n');
  });

  test("flushes a last line without a newline", () => {
    const written: string[] = [];
    const scrubber = lineScrubber([SECRET], (text) => written.push(text));
    scrubber.push(`tail ${SECRET}`);
    scrubber.end();
    expect(written.join("")).toBe("tail …");
  });
});

describe("removeErrorContexts", () => {
  test("deletes every error-context.md and keeps the rest", () => {
    const results = mkdtempSync(join(tmpdir(), "e2e-results-"));
    try {
      mkdirSync(join(results, "a-test"));
      writeFileSync(join(results, "a-test/error-context.md"), "page text");
      writeFileSync(join(results, "a-test/failure.png"), "png");
      removeErrorContexts(results);
      expect(existsSync(join(results, "a-test/error-context.md"))).toBe(false);
      expect(existsSync(join(results, "a-test/failure.png"))).toBe(true);
    } finally {
      rmSync(results, { recursive: true, force: true });
    }
  });

  test("accepts a folder that does not exist", () => {
    expect(() => removeErrorContexts(join(tmpdir(), "no-such-e2e-results"))).not.toThrow();
  });
});
