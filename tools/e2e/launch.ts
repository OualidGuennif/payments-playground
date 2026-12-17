// Spec: knowledge/operations/build-and-test.md
// Runs Playwright for tools/e2e/run.ts so that nothing it prints or leaves behind holds a value the
// runner knows: the arguments are allowlisted, the values checked, the output scrubbed line by line
// in every form Playwright prints, and every error-context.md deleted.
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

/** Shorter values would garble plain words when scrubbed, so the runner refuses them instead. */
export const MIN_SECRET_LENGTH = 8;

/** How Playwright 1.65.2 can print a value: as typed (the call log's `fill("…")`), JSON-escaped
 * (serialized diagnostics), with newlines as `\n` (a step title, formatProtocolParam) and
 * URL-encoded. It truncates none of them. */
export function formsOf(value: string): string[] {
  const forms = [
    value,
    JSON.stringify(value).slice(1, -1),
    value.replaceAll("\n", "\\n"),
    encodeURIComponent(value),
  ];
  return [...new Set(forms.filter(Boolean))];
}

/** The names whose value the runner could not keep out of its output: too short to scrub, or on
 * more than one line (the call log indents the second line, so no form matches it). */
export function unsafeSecrets(values: Record<string, string | undefined>): string[] {
  return Object.entries(values)
    .filter(([, value]) => !!value && (value.length < MIN_SECRET_LENGTH || /[\r\n]/.test(value)))
    .map(([name]) => name);
}

/** The forms to scrub of every value set and long enough, longest first so a secret that contains
 * another is replaced whole. */
export function secretsOf(values: readonly (string | undefined)[]): string[] {
  const kept = values.filter(
    (value): value is string => !!value && value.length >= MIN_SECRET_LENGTH,
  );
  return [...new Set(kept.flatMap(formsOf))].sort((a, b) => b.length - a.length);
}

/** What the tests type: the Playwright worker holds these in its environment. */
export const TYPED_NAMES = [
  "CONSOLE_PASSWORD",
  "PAYPAL_SANDBOX_BUYER_EMAIL",
  "PAYPAL_SANDBOX_BUYER_PASSWORD",
  "E2E_BASIC_AUTH_PASSWORD",
];

/** Each started app's Adyen keys: its server holds them and its pages can show them. */
export const APP_KEY_NAMES = ["ADYEN_API_KEY", "ADYEN_CLIENT_KEY", "ADYEN_HMAC_KEY"];

/** unsafeSecrets for each started app's Adyen keys, named with the app's folder. */
export function unsafeAppKeys<App extends { directory: string }>(
  apps: readonly App[],
  setting: (app: App, key: string) => string | undefined,
): string[] {
  const values: Record<string, string | undefined> = {};
  for (const app of apps) {
    for (const key of APP_KEY_NAMES) values[`${key} (${app.directory})`] = setting(app, key);
  }
  return unsafeSecrets(values);
}

// What the Playwright child inherits from the caller, and nothing else: the system basics Node and
// Chromium use, where the browsers are installed, and the deployed app's settings the config reads.
const PASSED_NAMES = [
  "PATH",
  "HOME",
  "TMPDIR",
  "LANG",
  "LC_ALL",
  "TZ",
  "XDG_CACHE_HOME",
  "XDG_RUNTIME_DIR",
  "PLAYWRIGHT_BROWSERS_PATH",
  "E2E_BASE_URL",
  "E2E_BASIC_AUTH_USER",
  "E2E_BASIC_AUTH_PASSWORD",
];

/** Variables Playwright 1.65.2 reads that change its reporters, artifacts, browser or debugging
 * (PW_TEST_REPORTER, PLAYWRIGHT_LAST_RUN_OUTPUT_FILE, PW_TEST_CONNECT_WS_ENDPOINT, PWDEBUG,
 * SELENIUM_REMOTE_URL...), and Node's own NODE_OPTIONS: set by the caller, they stop the run. */
export function refusedEnvironment(env: Record<string, string | undefined>): string[] {
  return Object.keys(env)
    .filter((name) => env[name] !== undefined)
    .filter(
      (name) =>
        /^(PW_|PWTEST_|PWDEBUG|PLAYWRIGHT_|SELENIUM_REMOTE_)/.test(name) ||
        ["DEBUG", "DEBUG_FILE", "NODE_OPTIONS"].includes(name),
    )
    .filter((name) => name !== "PLAYWRIGHT_BROWSERS_PATH")
    .sort();
}

/** The Playwright child's whole environment: PASSED_NAMES from the caller, then the runner's own. */
export function playwrightEnv(
  caller: Record<string, string | undefined>,
  own: Record<string, string>,
): Record<string, string> {
  const env: Record<string, string> = {};
  for (const name of PASSED_NAMES) {
    const value = caller[name];
    if (value !== undefined) env[name] = value;
  }
  return { ...env, ...own };
}

// What may reach Playwright's command line: test filters and options that write no artifact. The
// runner alone sets the config, the output folder and the reporter.
const VALUE_OPTIONS = new Set([
  "--grep",
  "-g",
  "--grep-invert",
  "--repeat-each",
  "--workers",
  "-j",
  "--max-failures",
]);
const FLAG_OPTIONS = new Set(["--list", "-x"]);

/** The first argument the runner refuses, or undefined when every one is allowed. */
export function refusedArgument(args: readonly string[]): string | undefined {
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (!arg.startsWith("-")) continue;
    if (FLAG_OPTIONS.has(arg)) continue;
    // Only a long option takes `=value`: Playwright reads `-j=1` as the value "=1".
    const inline = arg.startsWith("--") && arg.includes("=");
    if (!arg.startsWith("--") && arg.includes("=")) return arg;
    const name = inline ? arg.slice(0, arg.indexOf("=")) : arg;
    if (!VALUE_OPTIONS.has(name)) return arg;
    if (inline) continue;
    // A value that looks like an option could be read as one: `-g --config x.ts`.
    const value = args[index + 1];
    if (value === undefined || value.startsWith("-")) return arg;
    index++;
  }
  return undefined;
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
