// Spec: knowledge/operations/build-and-test.md
// Runs Playwright for tools/e2e/run.ts so that nothing it prints or leaves behind holds a value the
// runner knows: the arguments are allowlisted, the values checked, the output scrubbed line by line
// in every form Playwright prints, and every error-context.md deleted. Also the fixture's error
// sanitizer and the one-run-per-checkout lock, kept here so unit tests reach them without a browser.
import {
  closeSync,
  existsSync,
  linkSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import process from "node:process";
import { inspect } from "node:util";
import type { Page, TestInfoError } from "@playwright/test";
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
 * (serialized diagnostics), with newlines as `\n` (a step title, formatProtocolParam), URL-encoded,
 * and through util.inspect (a thrown value that is not an Error: a backslash doubled, a double
 * quote left alone; or, when the text around holds all three quotes, single-quoted with ' escaped
 * too). It truncates none of them. */
export function formsOf(value: string): string[] {
  const forms = [
    value,
    JSON.stringify(value).slice(1, -1),
    value.replaceAll("\n", "\\n"),
    encodeURIComponent(value),
    inspect(value).slice(1, -1),
    // inspect's own single-quoted form: the three quotes in front make it pick single quotes, and
    // its escape of every control character comes with it; the cut drops them and its quotes.
    inspect(`'"\`${value}`).slice(5, -1),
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
// Chromium use, where the browsers are installed, and the deployed app's basic auth. Its address is
// not among them: the runner sets E2E_BASE_URL itself, from its own list.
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
  "E2E_BASIC_AUTH_USER",
  "E2E_BASIC_AUTH_PASSWORD",
];

/** The app's deployed origin when `value` is exactly that string, one final `/` allowed, or why the
 * run stops. Strings are compared, never the parts of a parsed URL: whatever else differs is refused.
 * The refusal leaves the value out, since a URL can hold a password. */
export function deployedOrigin(
  app: { project: string; origin: string },
  value: string,
): { origin: string } | { refusal: string } {
  if (value === app.origin || value === `${app.origin}/`) return { origin: app.origin };
  return {
    refusal:
      `E2E_BASE_URL must be exactly ${app.origin} (one final / is accepted) to test the deployed ` +
      `${app.project} app. Nothing was started.`,
  };
}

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

/** Adyen Web prints the client key in its URLs and errors; nothing the suite writes may hold it. */
export function redact(text: string): string {
  return text
    .replace(/clientKey=[^&\s"'`]+/g, "clientKey=…")
    .replace(/\btest_[A-Za-z0-9]{8,}/g, "test_…");
}

export const WITHHELD = "page snapshot withheld by tools/e2e";

/** The failure screenshot of the store page, with any text showing a client key masked. A capture
 * that fails (a page too large) joins `errors`, its first line redacted, and is never thrown:
 * thrown, it would end the fixture's teardown before the sanitizing, and Playwright would take its
 * own snapshot of the page. */
export async function captureFailure(
  page: Pick<Page, "screenshot" | "getByText">,
  path: string,
  errors: string[],
): Promise<void> {
  try {
    await page.screenshot({
      path,
      fullPage: true,
      mask: [page.getByText(/clientKey=|test_[A-Za-z0-9]{8}/)],
    });
  } catch (error) {
    const first = (error instanceof Error ? error.message : String(error)).split("\n")[0];
    errors.push(`screenshot: ${redact(first)}`);
  }
}

/** Playwright writes each error, and a failing matcher's snapshot of the page, to error-context.md
 * after the auto fixtures' teardown (1.65.2). So the teardown rewrites them first: every snapshot
 * becomes WITHHELD, which also stops Playwright taking its own of the page, and every form of a
 * typed value, and a client key, leaves the message, stack, value and cause. */
export function sanitizeErrors(errors: TestInfoError[], values: readonly string[]): void {
  const clean = (text: string | undefined) =>
    text === undefined ? text : redact(scrub(text, values));
  const visit = (error: TestInfoError) => {
    error.message = clean(error.message);
    error.stack = clean(error.stack);
    error.value = clean(error.value);
    error.errorContext = WITHHELD;
    if (error.cause) visit(error.cause);
  };
  for (const error of errors) visit(error);
}

const errorCode = (error: unknown) => (error as NodeJS.ErrnoException).code;

/** A lock file's pid (undefined when it holds none), or undefined when the file is gone. */
function readLock(path: string): { pid: number | undefined } | undefined {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
  const pid = Number.parseInt(text, 10);
  return { pid: Number.isInteger(pid) && pid > 0 ? pid : undefined };
}

function lockHolder(path: string): number | undefined {
  return readLock(path)?.pid;
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return errorCode(error) === "EPERM";
  }
}

/** Links `from` to `to`; false when `to` exists, or `from` is gone (ENOENT). */
function link(from: string, to: string): boolean {
  try {
    linkSync(from, to);
    return true;
  } catch (error) {
    if (errorCode(error) === "EEXIST" || errorCode(error) === "ENOENT") return false;
    throw error;
  }
}

/** Why a run did not get the lock: a live run holds it, or another run is taking a stale one over
 * (or was killed doing so: the lock is left to its owner, never named as the one to delete). */
export type LockRefusal = { holder: number } | { takingOver: true };

/** One run per checkout: the start purge removes every leftover data folder, which would include a
 * live run's. The lock holds the runner's pid and appears whole (written aside, then hard-linked,
 * which fails if it exists). Returns undefined once this pid holds it, else why not; a lock whose
 * process is gone (a SIGKILL) is taken over. */
export function takeLock(path: string, pid: number = process.pid): LockRefusal | undefined {
  const aside = `${path}.${pid}`;
  const fd = openSync(aside, "w");
  try {
    writeSync(fd, String(pid));
  } finally {
    closeSync(fd);
  }
  try {
    if (link(aside, path)) return held(path);
    const holder = lockHolder(path);
    if (holder !== undefined && isAlive(holder)) return { holder };
    // Gone since the link failed (released): one more link. Present with no pid in it: stale.
    if (holder === undefined && !existsSync(path))
      return link(aside, path) ? held(path) : refusal(path, undefined);
    return takeOver(path, aside, holder, pid);
  } finally {
    rmSync(aside, { force: true });
  }
}

/** A run that lost names the live run that won, never a dead pid or nothing as the one to stop. */
function refusal(path: string, dead: number | undefined): LockRefusal {
  const holder = lockHolder(path);
  return holder !== undefined && holder !== dead && isAlive(holder)
    ? { holder }
    : { takingOver: true };
}

/** Once the lock is held: what a run killed while taking a stale lock over left beside it, a claim
 * (`.dead.<pid>`, always of a dead pid), or its own aside or moved file of a pid now dead. A claim
 * removed under a live run that just made it only makes that run refuse (see takeOver). */
function held(path: string): undefined {
  const folder = dirname(path);
  const prefix = `${basename(path)}.`;
  for (const name of readdirSync(folder)) {
    if (!name.startsWith(prefix)) continue;
    const parts = /^(?:(dead|stale)\.)?(\d+|none)$/.exec(name.slice(prefix.length));
    if (!parts) continue;
    if (parts[1] === "dead" || (parts[2] !== "none" && !isAlive(Number(parts[2]))))
      rmSync(join(folder, name), { force: true });
  }
  return undefined;
}

/** Two runs that read the same dead pid must not both remove the lock: the second would remove the
 * first's new one. Only the run that links the lock to `.dead.<pid>` first goes on (a link fails if
 * the name exists), and only while that name still exists and holds the dead pid; it then moves the
 * lock to a name of its own, reads it again, and removes it only if it still holds that pid. Every
 * other run refuses, having removed nothing but its own claim. */
function takeOver(
  path: string,
  aside: string,
  dead: number | undefined,
  pid: number,
): LockRefusal | undefined {
  const claim = `${path}.dead.${dead ?? "none"}`;
  if (!link(path, claim)) return refusal(path, dead);
  try {
    const claimed = readLock(claim);
    if (!claimed || claimed.pid !== dead) return refusal(path, dead);
    const moved = `${path}.stale.${pid}`;
    try {
      renameSync(path, moved);
    } catch {
      return refusal(path, dead);
    }
    const again = readLock(moved);
    if (!again || again.pid !== dead) {
      link(moved, path);
      rmSync(moved, { force: true });
      return refusal(path, dead);
    }
    rmSync(moved, { force: true });
    return link(aside, path) ? held(path) : refusal(path, dead);
  } finally {
    rmSync(claim, { force: true });
  }
}

/** Removes the lock only while this pid holds it. */
export function releaseLock(path: string, pid: number = process.pid): void {
  if (lockHolder(path) === pid) rmSync(path, { force: true });
}
