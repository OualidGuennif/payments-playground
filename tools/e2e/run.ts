// Spec: knowledge/operations/build-and-test.md
// `bun run e2e` (smoke, every app) and `bun run e2e:paypal` (PayPal Express end to end, the agentic
// store): builds and starts the apps' standalone servers on temporary databases and the dev ports,
// as verify.ts does, runs Playwright on headless Chromium against them, and stops them whatever
// happens. With E2E_BASE_URL, which must be the app's origin in APPS, it starts nothing and tests that
// deployed app instead.
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import process from "node:process";
import type { Subprocess } from "bun";
import { parseDotenv } from "../../packages/platform/dotenv.ts";
import { type Standalone, startAll } from "../build/standalone.ts";
import {
  APP_KEY_NAMES,
  deployedOrigin,
  MIN_SECRET_LENGTH,
  playwrightEnv,
  refusedArgument,
  refusedEnvironment,
  releaseLock,
  runPlaywright,
  secretsOf,
  takeLock,
  unsafeAppKeys,
  unsafeSecrets,
} from "./launch.ts";

const root = resolve(import.meta.dir, "../..");
const [suite, ...playwrightArgs] = process.argv.slice(2);
if (suite !== "smoke" && suite !== "paypal") {
  throw new Error("Usage: bun tools/e2e/run.ts <smoke|paypal> [playwright arguments]");
}
// Another config, output folder or reporter would write what the scrubber never sees: a trace, a
// raw error-context.md, a JSON report holding a typed value. Only filters pass.
const refused = refusedArgument(playwrightArgs);
if (refused) {
  fail(
    `${refused} is refused: the runner keeps the config, the artifacts and the reporter. Allowed: ` +
      "test filters, --grep/-g, --grep-invert, --repeat-each, --workers/-j, --max-failures, -x, --list.",
  );
}
// The same holds for Playwright's own variables (a reporter, a last-run file, a remote browser,
// the inspector): the child never inherits them, and one set here is named rather than dropped.
const inherited = refusedEnvironment(process.env);
if (inherited.length > 0) {
  const [verb, them] = inherited.length > 1 ? ["are", "them"] : ["is", "it"];
  fail(
    `${inherited.join(", ")} ${verb} set: Playwright reads ${them} to change its reporter, ` +
      `artifacts, browser or debugging, which the runner keeps. Unset ${them}, then run again. ` +
      "Nothing was started.",
  );
}

// The documented dev ports: the TEST client key's allowed origins name them (Adyen refuses
// http://127.0.0.1:8201, checked 2026-12-17), and Drop-in only mounts on an allowed origin. A dev
// server already on one of them stops the run (below) rather than being tested by mistake.
// `origin` is the app's PUBLIC_ORIGIN in render.yaml: the one deployed address its tests accept.
const APPS = [
  {
    project: "digital",
    directory: "apps/adyen-digital",
    build: "build:digital",
    port: 8001,
    origin: "https://digital.payments-playground.com",
  },
  {
    project: "agentic",
    directory: "apps/adyen-agentic-commerce",
    build: "build:agentic",
    port: 8003,
    origin: "https://agentic.payments-playground.com",
  },
  {
    project: "styling",
    directory: "apps/adyen-v6-styling",
    build: "build:styling",
    port: 8004,
    origin: "https://styling.payments-playground.com",
  },
] as const;
type App = (typeof APPS)[number];

// What an app needs to show a Drop-in: without one of these the test can only fail, so the run
// stops first and names it (fail closed, never a skip).
const SERVER_NAMES = ["ADYEN_API_KEY", "ADYEN_MERCHANT_ACCOUNT", "ADYEN_CLIENT_KEY"];
// What the tests themselves type, read from the agentic store's environment.
const TEST_NAMES =
  suite === "paypal"
    ? ["PAYPAL_SANDBOX_BUYER_EMAIL", "PAYPAL_SANDBOX_BUYER_PASSWORD"]
    : ["CONSOLE_PASSWORD"];

const requested = process.env.E2E_BASE_URL;
const selected: App[] = selectApps();
// From here on only the list's own value is used, never the caller's string.
const deployed = requested ? acceptedOrigin(selected[0], requested) : undefined;

function selectApps(): App[] {
  if (suite === "paypal") return APPS.filter((app) => app.project === "agentic");
  if (!requested) return [...APPS];
  // One deployed URL is one app: E2E_APP says which, so its tests are the ones that run.
  const app = APPS.find((candidate) => candidate.project === process.env.E2E_APP);
  if (!app) fail("E2E_BASE_URL needs E2E_APP set to digital, agentic or styling.");
  return [app];
}

function acceptedOrigin(app: App, value: string): string {
  const result = deployedOrigin(app, value);
  if ("refusal" in result) fail(result.refusal);
  return result.origin;
}

function fail(message: string): never {
  console.error(`e2e: ${message}`);
  process.exit(1);
}

/** The app's .env as bun-app.ts reads it (no `$` expansion): what the shell does not set. */
function fileEnv(app: App): Record<string, string> {
  let file: Record<string, string> = {};
  try {
    file = parseDotenv(readFileSync(join(root, app.directory, ".env"), "utf8"));
  } catch {
    // No .env: the shell (or aeion-env) carries everything.
  }
  // startStandalone sets how the server runs and listens; a .env must not change it.
  const ignored = new Set(["HOSTNAME", "NODE_ENV", "__NEXT_PROCESSED_ENV"]);
  return Object.fromEntries(
    Object.entries(file).filter(([key]) => process.env[key] === undefined && !ignored.has(key)),
  );
}

const files = new Map(APPS.map((app) => [app.project, fileEnv(app)]));
const setting = (app: App, key: string) => process.env[key] || files.get(app.project)?.[key];
const missing: string[] = [];
for (const app of selected) {
  const names = [
    ...(deployed ? [] : SERVER_NAMES),
    ...(app.project === "agentic" ? TEST_NAMES : []),
  ];
  for (const name of names) if (!setting(app, name)) missing.push(`${name} (${app.directory})`);
}
if (missing.length > 0) {
  fail(
    `missing ${missing.join(", ")}. Set them in the app's .env or the shell; on the Hetzner ` +
      "host run through aeion-env. Nothing was started.",
  );
}

const testEnv: Record<string, string> = {};
for (const name of TEST_NAMES) testEnv[name] = setting(APPS[1], name) ?? "";
// A value the scrubber cannot recognise is refused before anything starts (fail closed).
const unsafe = unsafeSecrets({
  ...testEnv,
  E2E_BASIC_AUTH_PASSWORD: process.env.E2E_BASIC_AUTH_PASSWORD,
});
if (unsafe.length > 0) {
  fail(
    `${unsafe.join(", ")} must hold at least ${MIN_SECRET_LENGTH} characters on one line, or the ` +
      "run could not keep it out of its output. Nothing was started.",
  );
}
// The started apps' Adyen keys are scrubbed too, under the same rule.
const unsafeKeys = deployed ? [] : unsafeAppKeys(selected, setting);
if (unsafeKeys.length > 0) {
  fail(
    `${unsafeKeys.join(", ")} must hold at least ${MIN_SECRET_LENGTH} characters on one line, or ` +
      "the run could not keep it out of its output. Nothing was started.",
  );
}
// Every value the run holds that must never reach its output.
const secrets = secretsOf([
  ...Object.values(testEnv),
  ...APPS.flatMap((app) => APP_KEY_NAMES.map((key) => setting(app, key))),
  process.env.E2E_BASIC_AUTH_PASSWORD,
]);

// Scratch and failure artifacts stay in the ignored .aeion/tmp (AGENTS.md rule 12).
const scratch = join(root, ".aeion/tmp/e2e");
const results = join(scratch, "results");
mkdirSync(scratch, { recursive: true });
// One run per checkout: the purge below removes every data folder, a live run's included. Taken
// once the run is known to proceed and before anything is removed, released in the finally below.
const lock = join(scratch, "run.lock");
const lockRefusal = takeLock(lock);
if (lockRefusal && "holder" in lockRefusal) {
  fail(
    `another e2e run is in progress (pid ${lockRefusal.holder}) in this checkout: wait for it or stop ` +
      "it, then run again. Nothing was removed or started. The lock is .aeion/tmp/e2e/run.lock: if " +
      `pid ${lockRefusal.holder} is not an e2e run (a reboot or a reused pid), delete this file.`,
  );
}
if (lockRefusal) {
  fail(
    "another e2e run is taking over a stale lock in this checkout: run again in a moment. Nothing " +
      "was removed or started. If this message comes back, a run was killed while taking the lock " +
      "over: delete .aeion/tmp/e2e/run.lock.",
  );
}
let data: string | undefined;
let servers: Standalone[] = [];
let child: Subprocess | undefined;
let build: number | undefined;
let interrupted = false;

// A signal stops the build or Playwright, then the servers, through the finally below; SIGHUP too,
// which a closed terminal sends and which would otherwise end the runner alone. The build
// runs in its own process group, killed whole: `bun run` does not pass a signal on to its script's
// children, which would outlive the run.
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(signal, () => {
    interrupted = true;
    if (build) {
      try {
        process.kill(-build, "SIGTERM");
      } catch {
        // The group has already exited.
      }
    }
    child?.kill("SIGTERM");
  });
}

async function run(command: string[]): Promise<number> {
  child = Bun.spawn(command, {
    cwd: root,
    env: process.env,
    stdout: "inherit",
    stderr: "inherit",
    detached: true,
  });
  build = child.pid;
  try {
    return await child.exited;
  } finally {
    build = undefined;
    child = undefined;
  }
}

/** A server already on a port is never reused: it may run other code than this commit. */
async function assertPortsFree(): Promise<void> {
  for (const app of selected) {
    // Both ways: macOS may let 127.0.0.1 bind beside a server on 0.0.0.0, which still answers.
    let busy = false;
    try {
      Bun.listen({ hostname: "127.0.0.1", port: app.port, socket: { data() {} } }).stop(true);
    } catch {
      busy = true;
    }
    try {
      (await Bun.connect({ hostname: "127.0.0.1", port: app.port, socket: { data() {} } })).end();
      busy = true;
    } catch {
      // Refused: nothing listens there.
    }
    if (busy) {
      throw new Error(
        `port ${app.port} (${app.directory}) is already in use, by a dev server or another ` +
          "worktree's run: stop it, then run again. The suite never tests a server it did not start.",
      );
    }
  }
}

/** What a run killed with SIGKILL left: its results (error-context.md is sanitized by the fixture
 * but still written) and its databases. Only under the lock, so no other run of this checkout is
 * in progress, and only once this run is known to proceed. */
function removeLeftovers(): void {
  rmSync(results, { recursive: true, force: true });
  for (const entry of readdirSync(scratch)) {
    if (entry.startsWith("data-")) rmSync(join(scratch, entry), { recursive: true, force: true });
  }
}

let exitCode = 1;
const started = Date.now();
try {
  const urls: Record<string, string> = {};
  if (deployed) {
    removeLeftovers();
    urls.E2E_BASE_URL = deployed;
    for (const app of selected) urls[`E2E_URL_${app.project.toUpperCase()}`] = deployed;
  } else {
    // Before the build, so a busy port fails at once, and again just before the servers start.
    await assertPortsFree();
    removeLeftovers();
    data = mkdtempSync(join(scratch, "data-"));
    const databases = data;
    for (const app of selected) {
      if (interrupted) break;
      const code = await run(["bun", "run", app.build]);
      if (code !== 0) throw new Error(`${app.build} failed with exit code ${code}.`);
    }
    if (!interrupted) {
      // Next leaves .next/static out of the standalone tree and each Dockerfile copies it in; so
      // does this run, or a browser gets 404s for every script and style. Never in startStandalone:
      // the image build runs it too, and must not find a copy where its COPY writes.
      for (const app of selected) {
        const built = join(root, app.directory, ".next");
        cpSync(join(built, "static"), join(built, "standalone", app.directory, ".next/static"), {
          recursive: true,
        });
      }
      await assertPortsFree();
      servers = await startAll(
        selected.map((app) => ({
          directory: app.directory,
          port: app.port,
          env: {
            ...files.get(app.project),
            PORT: String(app.port),
            PUBLIC_ORIGIN: `http://127.0.0.1:${app.port}`,
            DATABASE_PATH: join(databases, `${app.project}.sqlite`),
            // A throwaway local server: its own .env's basic auth would only answer 401.
            PLAYGROUND_BASIC_AUTH_USER: "",
            PLAYGROUND_BASIC_AUTH_PASSWORD: "",
          },
        })),
      );
      for (const [index, app] of selected.entries()) {
        urls[`E2E_URL_${app.project.toUpperCase()}`] = servers[index].origin;
      }
    }
  }
  if (!interrupted) {
    const node = Bun.which("node");
    if (!node) throw new Error("Playwright's test runner needs Node.js on the PATH.");
    // Playwright's call log prints every fill() value and error-context.md holds the failing page's
    // text: runPlaywright scrubs the first and deletes the second.
    exitCode = await runPlaywright({
      command: [
        node,
        join(root, "node_modules/@playwright/test/cli.js"),
        "test",
        "--config",
        "tools/e2e/playwright.config.ts",
        ...selected.map((app) => `--project=${suite === "paypal" ? "paypal" : app.project}`),
        ...playwrightArgs,
      ],
      cwd: root,
      // Built here, never inherited whole: the vault's other keys and Playwright's variables stay out.
      env: playwrightEnv(process.env, { ...urls, ...testEnv }),
      secrets,
      results,
      onSpawn: (spawned) => {
        child = spawned;
      },
    });
    child = undefined;
  }
} catch (error) {
  console.error(`e2e: ${error instanceof Error ? error.message : String(error)}`);
  exitCode = 1;
} finally {
  await Promise.allSettled(servers.map((server) => server.stop()));
  if (data) rmSync(data, { recursive: true, force: true });
  releaseLock(lock);
}
const seconds = Math.round((Date.now() - started) / 1000);
console.log(
  `e2e ${suite}: ${interrupted ? "interrupted" : exitCode === 0 ? "passed" : "FAILED"} in ${seconds} s`,
);
process.exit(interrupted ? 130 : exitCode);
