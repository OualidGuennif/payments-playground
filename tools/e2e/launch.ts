// Spec: knowledge/operations/build-and-test.md
// Runs Playwright for tools/e2e/run.ts so that nothing it prints or leaves behind holds a value the
// runner knows: its output is scrubbed line by line, and every error-context.md is deleted.
import { existsSync, readdirSync, rmSync } from "node:fs";
import { basename, join } from "node:path";
import process from "node:process";
import type { Subprocess } from "bun";

/** Every exact occurrence of a secret becomes "…". */
export function scrub(text: string, secrets: readonly string[]): string {
  let scrubbed = text;
  for (const secret of secrets) scrubbed = scrubbed.split(secret).join("…");
  return scrubbed;
}

/** The values worth scrubbing: set, at least 8 characters (shorter would garble plain words),
 * longest first so a secret that contains another is replaced whole. */
export function secretsOf(values: readonly (string | undefined)[]): string[] {
  const kept = values.filter((value): value is string => !!value && value.length >= 8);
  return [...new Set(kept)].sort((a, b) => b.length - a.length);
}

/** Scrubs whole lines only, so a value split across two chunks of output is still caught. */
export function lineScrubber(secrets: readonly string[], write: (text: string) => void) {
  let pending = "";
  return {
    push(chunk: string) {
      pending += chunk;
      const end = pending.lastIndexOf("\n");
      if (end === -1) return;
      write(scrub(pending.slice(0, end + 1), secrets));
      pending = pending.slice(end + 1);
    },
    end() {
      if (pending) write(scrub(pending, secrets));
      pending = "";
    },
  };
}

/** Playwright writes the failing page's text there, typed values included; it is never kept. */
export function removeErrorContexts(results: string): void {
  if (!existsSync(results)) return;
  for (const entry of readdirSync(results, { recursive: true, encoding: "utf8" })) {
    if (basename(entry) === "error-context.md") rmSync(join(results, entry), { force: true });
  }
}

async function relay(
  stream: ReadableStream<Uint8Array>,
  secrets: readonly string[],
  write: (text: string) => void,
): Promise<void> {
  const scrubber = lineScrubber(secrets, write);
  const decoder = new TextDecoder();
  for await (const chunk of stream) scrubber.push(decoder.decode(chunk, { stream: true }));
  scrubber.push(decoder.decode());
  scrubber.end();
}

export async function runPlaywright(options: {
  command: string[];
  cwd: string;
  env: Record<string, string | undefined>;
  secrets: readonly string[];
  results: string;
  onSpawn?: (child: Subprocess) => void;
}): Promise<number> {
  const child = Bun.spawn(options.command, {
    cwd: options.cwd,
    env: options.env,
    stdout: "pipe",
    stderr: "pipe",
  });
  options.onSpawn?.(child);
  try {
    const [code] = await Promise.all([
      child.exited,
      relay(child.stdout, options.secrets, (text) => process.stdout.write(text)),
      relay(child.stderr, options.secrets, (text) => process.stderr.write(text)),
    ]);
    return code;
  } finally {
    removeErrorContexts(options.results);
  }
}
