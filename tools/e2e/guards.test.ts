// Spec: knowledge/operations/build-and-test.md
import * as fs from "node:fs";
import {
  existsSync,
  linkSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inspect } from "node:util";
import type { TestInfoError } from "@playwright/test";
import { describe, expect, spyOn, test } from "bun:test";
import {
  captureFailure,
  deployedOrigin,
  formsOf,
  playwrightEnv,
  refusedArgument,
  refusedEnvironment,
  releaseLock,
  sanitizeErrors,
  scrub,
  secretsOf,
  takeLock,
  unsafeAppKeys,
  unsafeSecrets,
  WITHHELD,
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

  test("cover util.inspect's form of a value holding ', \" and a backslash", () => {
    const mixed = `${"a".repeat(4)}'${"b".repeat(3)}"${"c".repeat(3)}\\${"d".repeat(3)}`;
    const printed = `Error: ${inspect(`thrown ${mixed}`)}`;
    expect(printed).not.toContain(mixed);
    expect(formsOf(mixed)).toContain(inspect(mixed).slice(1, -1));
    const scrubbed = scrub(printed, secretsOf([mixed]));
    expect(scrubbed).not.toContain(inspect(mixed).slice(1, -1));
    expect(scrubbed).toContain("thrown …");
  });

  test("cover util.inspect's single-quoted form, chosen when the text holds all three quotes", () => {
    const value = `${"e".repeat(4)}'${"f".repeat(3)}\\${"g".repeat(3)}`;
    // A thrown string holding ', " and ` around the value: inspect falls back to single quotes and
    // escapes the value's quote and backslash, a form the value printed alone never takes.
    const printed = inspect(`"${value}\` thrown`);
    expect(printed.startsWith("'")).toBe(true);
    expect(printed).not.toContain(inspect(value).slice(1, -1));
    const scrubbed = scrub(printed, secretsOf([value]));
    expect(scrubbed).not.toContain("e".repeat(4));
    expect(scrubbed).toBe(`'"…\` thrown'`);
  });

  test("cover that form for a value holding ' beside a tab or an escape character", () => {
    for (const control of ["\t", "\u001b"]) {
      const value = `${"h".repeat(4)}'${control}${"i".repeat(4)}`;
      for (const printed of [inspect(`"${value}\` thrown`), inspect({ thrown: `"${value}\`` })]) {
        expect(printed).toContain(`'"`);
        const scrubbed = scrub(printed, secretsOf([value]));
        expect({ control: JSON.stringify(control), leaked: scrubbed.includes("hhhh") }).toEqual({
          control: JSON.stringify(control),
          leaked: false,
        });
      }
    }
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
      E2E_BASE_URL: "https://caller.invalid",
      ADYEN_API_KEY: plain,
      OPENAI_API_KEY: plain,
      PW_TEST_REPORTER: "json",
    };
    const basics = {
      PATH: "/usr/bin",
      HOME: "/home/x",
      PLAYWRIGHT_BROWSERS_PATH: "/opt/browsers",
    };
    const local = { E2E_URL_AGENTIC: "http://127.0.0.1:8003" };
    expect(playwrightEnv(caller, local)).toEqual({ ...basics, ...local });
    const deployed = { E2E_BASE_URL: "https://runner.invalid" };
    expect(playwrightEnv(caller, deployed)).toEqual({ ...basics, ...deployed });
  });
});

describe("the deployed app", () => {
  const ORIGINS = {
    digital: "https://digital.payments-playground.com",
    agentic: "https://agentic.payments-playground.com",
    styling: "https://styling.payments-playground.com",
  };
  const apps = Object.entries(ORIGINS).map(([project, origin]) => ({ project, origin }));

  test("each app's origin is the PUBLIC_ORIGIN render.yaml gives it", () => {
    const blueprint = readFileSync(join(import.meta.dir, "../../render.yaml"), "utf8");
    const values = [...blueprint.matchAll(/key: PUBLIC_ORIGIN\n\s+value: (\S+)/g)];
    expect(values.map((match) => match[1]).sort()).toEqual(Object.values(ORIGINS).sort());
  });

  for (const app of apps) {
    test(`${app.project}: its own origin is accepted, with or without one final /`, () => {
      expect(deployedOrigin(app, app.origin)).toEqual({ origin: app.origin });
      expect(deployedOrigin(app, `${app.origin}/`)).toEqual({ origin: app.origin });
    });

    test(`${app.project}: any other value is refused, and the refusal does not repeat it`, () => {
      const host = app.origin.slice("https://".length);
      const others = apps.filter((other) => other !== app).map((other) => other.origin);
      const values = [
        `http://${host}`,
        `https://${host.replace("playground", "playgrounds")}`,
        `https://${host}.store.invalid`,
        `https://someone:${plain}@${host}`,
        `https://${host}@store.invalid`,
        `${app.origin}:443`,
        `${app.origin}:8443`,
        `${app.origin}//`,
        `${app.origin}/console`,
        `${app.origin}?q=1`,
        `${app.origin}#top`,
        ` ${app.origin}`,
        `${app.origin} `,
        `${app.origin}\n`,
        app.origin.toUpperCase(),
        host,
        ...others,
      ];
      for (const value of values) {
        const result = deployedOrigin(app, value);
        expect({ value, refused: "refusal" in result }).toEqual({ value, refused: true });
        if (!("refusal" in result)) continue;
        // The same words whatever was received, so nothing of it can be in them.
        expect(result.refusal).toBe(refusal(app));
      }
    });
  }

  const refusal = (app: { project: string; origin: string }) =>
    `E2E_BASE_URL must be exactly ${app.origin} (one final / is accepted) to test the deployed ` +
    `${app.project} app. Nothing was started.`;

  // The real runner, with a .invalid host, made-up values and no browser: were the check missing,
  // this would still reach no site and hold no real value.
  const scratch = join(import.meta.dir, "../../.aeion/tmp/e2e");
  // A lock taken then released leaves no file, but it moves the folder's modification time.
  const touched = () => (existsSync(scratch) ? statSync(scratch).mtimeMs : undefined);
  const [digital, agentic, styling] = apps;
  for (const { suite, app, env } of [
    { suite: "smoke", app: digital, env: { E2E_APP: "digital" } },
    { suite: "smoke", app: agentic, env: { E2E_APP: "agentic" } },
    { suite: "smoke", app: styling, env: { E2E_APP: "styling" } },
    { suite: "paypal", app: agentic, env: {} },
  ]) {
    test(`${suite}, ${app.project}: the runner stops on another origin before it starts anything`, () => {
      const before = touched();
      const child = Bun.spawnSync([process.execPath, join(import.meta.dir, "run.ts"), suite], {
        // Away from the repository, where Bun would load an env file by itself.
        cwd: tmpdir(),
        env: {
          PATH: process.env.PATH,
          PLAYWRIGHT_BROWSERS_PATH: join(tmpdir(), "no-such-browsers"),
          E2E_BASE_URL: "https://store.invalid",
          CONSOLE_PASSWORD: plain,
          PAYPAL_SANDBOX_BUYER_EMAIL: plain,
          PAYPAL_SANDBOX_BUYER_PASSWORD: plain,
          ...env,
        },
        timeout: 30_000,
      });
      expect(child.stderr.toString()).toBe(`e2e: ${refusal(app)}\n`);
      expect(child.stdout.toString()).toBe("");
      expect(child.exitCode).toBe(1);
      expect(touched()).toBe(before);
    }, 40_000);
  }
});

describe("sanitizeErrors", () => {
  const typed = `${"t".repeat(5)}"'${"u".repeat(4)}\\${"v".repeat(3)}`;
  const key = ["test", "k".repeat(12)].join("_");
  const forms = formsOf(typed);
  const holds = (error: TestInfoError) => JSON.stringify(error);

  test("rewrites message, stack, value and cause, and withholds every snapshot", () => {
    const errors: TestInfoError[] = [
      {
        message: `fill("${typed}") clientKey=${key}`,
        stack: `Error: ${JSON.stringify({ typed }).slice(1, -1)}\n    at test`,
        value: inspect(typed),
        errorContext: "# Page snapshot\n- paragraph: secret page",
        cause: { message: `cause ${encodeURIComponent(typed)}` },
      },
    ];
    sanitizeErrors(errors, secretsOf([typed]));
    const [error] = errors;
    for (const form of forms) expect(holds(error)).not.toContain(form);
    expect(holds(error)).not.toContain(key);
    expect(error.errorContext).toBe(WITHHELD);
    expect(error.cause?.errorContext).toBe(WITHHELD);
    expect(error.message).toContain("clientKey=…");
  });

  test("a failed screenshot listed beside a console error: both named, nothing of the page kept", () => {
    // The fixture's path when page.screenshot throws (R4-1): the error is a listed browser error,
    // so the soft assertion fails with it, and no error is left without its context withheld.
    const errors: TestInfoError[] = [
      {
        message:
          'Error: the browser reported errors, or the failure screenshot failed\n- "console: boom"\n' +
          `- "screenshot: page.screenshot: Protocol error: Unable to capture screenshot ${typed}"`,
      },
    ];
    sanitizeErrors(errors, secretsOf([typed]));
    expect(errors[0].message).toContain("console: boom");
    expect(errors[0].message).toContain("screenshot: page.screenshot");
    for (const form of forms) expect(errors[0].message).not.toContain(form);
    expect(errors[0].errorContext).toBe(WITHHELD);
  });
});

describe("captureFailure", () => {
  // A client key shape, built at run time.
  const key = `test_${"K".repeat(24)}`;
  const page = (screenshot: () => Promise<Buffer>) =>
    ({ screenshot, getByText: () => ({}) }) as unknown as Parameters<typeof captureFailure>[0];

  test("a capture that throws joins the errors, first line only, the client key redacted", async () => {
    const errors = ["console: before"];
    await captureFailure(
      page(async () => {
        throw new Error(`Cannot take screenshot larger than 32767 pixels clientKey=${key}\n${key}`);
      }),
      "/nowhere/failure.png",
      errors,
    );
    expect(errors).toEqual([
      "console: before",
      "screenshot: Cannot take screenshot larger than 32767 pixels clientKey=…",
    ]);
  });

  test("a capture that works adds nothing, and masks text showing a client key", async () => {
    const errors: string[] = [];
    let asked: { path?: string; fullPage?: boolean; mask?: unknown[] } = {};
    const fake = {
      screenshot: async (options: typeof asked) => {
        asked = options;
        return Buffer.alloc(0);
      },
      getByText: (text: RegExp) => ({ text }),
    } as unknown as Parameters<typeof captureFailure>[0];
    await captureFailure(fake, "/nowhere/failure.png", errors);
    expect(errors).toEqual([]);
    expect(asked.path).toBe("/nowhere/failure.png");
    expect(asked.fullPage).toBe(true);
    const [masked] = (asked.mask ?? []) as { text: RegExp }[];
    expect(masked.text.test(`clientKey=${key}`) && masked.text.test(key)).toBe(true);
  });
});

describe("the e2e files", () => {
  test("use no beforeAll or afterAll hook, which the auto fixture's sanitizing does not cover", () => {
    const files = readdirSync(import.meta.dir).filter((name) => name.endsWith(".e2e.ts"));
    expect(files.length).toBeGreaterThan(0);
    for (const name of files) {
      const source = readFileSync(join(import.meta.dir, name), "utf8");
      expect({ name, hook: /\b(beforeAll|afterAll)\s*\(/.test(source) }).toEqual({
        name,
        hook: false,
      });
    }
  });
});

/** Reads a child's output a line at a time. */
function lines(stream: ReadableStream<Uint8Array>): () => Promise<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  return async () => {
    while (!buffer.includes("\n")) {
      const { value, done } = await reader.read();
      if (done) return buffer;
      buffer += decoder.decode(value, { stream: true });
    }
    const end = buffer.indexOf("\n");
    const line = buffer.slice(0, end);
    buffer = buffer.slice(end + 1);
    return line;
  };
}

describe("takeLock and releaseLock", () => {
  const dir = () => mkdtempSync(join(tmpdir(), "e2e-lock-"));
  const deadPid = () => Bun.spawnSync(["true"]).pid;

  test("takes a free lock with its pid, leaves nothing aside, and releases it", () => {
    const folder = dir();
    const lock = join(folder, "run.lock");
    expect(takeLock(lock, process.pid)).toBeUndefined();
    expect(readFileSync(lock, "utf8")).toBe(String(process.pid));
    expect(readdirSync(folder)).toEqual(["run.lock"]);
    releaseLock(lock, process.pid);
    expect(existsSync(lock)).toBe(false);
    rmSync(folder, { recursive: true });
  });

  test("names a live holder and leaves its lock", () => {
    const folder = dir();
    const lock = join(folder, "run.lock");
    writeFileSync(lock, String(process.pid));
    expect(takeLock(lock, deadPid())).toEqual({ holder: process.pid });
    expect(readFileSync(lock, "utf8")).toBe(String(process.pid));
    rmSync(folder, { recursive: true });
  });

  test("takes over the lock of a process that is gone", () => {
    const folder = dir();
    const lock = join(folder, "run.lock");
    writeFileSync(lock, String(deadPid()));
    expect(takeLock(lock, process.pid)).toBeUndefined();
    expect(readFileSync(lock, "utf8")).toBe(String(process.pid));
    rmSync(folder, { recursive: true });
  });

  // Each contender loads the lock code, says ready, takes the lock on "go" and says how it went,
  // then stays alive (a holder that exits would leave a lock the next could take over) until its
  // stdin closes.
  const contender = (lock: string) =>
    [
      `import { takeLock } from ${JSON.stringify(join(import.meta.dir, "launch.ts"))};`,
      `console.log("ready");`,
      "for await (const line of console) {",
      `  if (line !== "go") continue;`,
      `  const refused = takeLock(${JSON.stringify(lock)});`,
      `  console.log(!refused ? "held" : "holder" in refused ? "holder " + refused.holder : "taking-over");`,
      "}",
    ].join("\n");
  const start = (code: string, count: number) =>
    Array.from({ length: count }, () => {
      const child = Bun.spawn([process.execPath, "-e", code], { stdin: "pipe", stdout: "pipe" });
      return { child, next: lines(child.stdout) };
    });

  for (const count of [4, 8]) {
    test(`of ${count} runs finding the same dead holder at once, exactly one takes it, 100 rounds over`, async () => {
      const folder = dir();
      const lock = join(folder, "run.lock");
      const code = contender(lock);
      const held: number[] = [];
      const losers: string[] = [];
      for (let round = 0; round < 100; round++) {
        writeFileSync(lock, String(deadPid()));
        const runs = start(code, count);
        for (const run of runs) expect(await run.next()).toBe("ready");
        for (const run of runs) {
          run.child.stdin.write("go\n");
          run.child.stdin.flush();
        }
        const said = await Promise.all(runs.map((run) => run.next()));
        held.push(said.filter((word) => word === "held").length);
        const winner = runs[said.indexOf("held")]?.child.pid;
        expect(readFileSync(lock, "utf8")).toBe(String(winner));
        // A loser names the winner, or says another run is taking over: never a dead pid or 0.
        for (const word of said)
          if (word !== "held" && word !== "taking-over" && word !== `holder ${winner}`)
            losers.push(word);
        for (const run of runs) run.child.stdin.end();
        await Promise.all(runs.map((run) => run.child.exited));
        expect(readdirSync(folder)).toEqual(["run.lock"]);
      }
      expect(held.filter((n) => n !== 1)).toEqual([]);
      expect(losers).toEqual([]);
      rmSync(folder, { recursive: true });
    }, 120_000);
  }

  test("a claim left by a run killed mid-takeover: refused as a takeover, cleared by the next holder", () => {
    const folder = dir();
    const lock = join(folder, "run.lock");
    const dead = deadPid();
    const killed = deadPid();
    // Killed after claiming the stale lock, before moving it: the claim is a link of the lock.
    writeFileSync(lock, String(dead));
    linkSync(lock, `${lock}.dead.${dead}`);
    writeFileSync(`${lock}.${killed}`, String(killed));
    expect(takeLock(lock, process.pid)).toEqual({ takingOver: true });
    expect(readFileSync(lock, "utf8")).toBe(String(dead));
    // What the message then says to do: delete run.lock. The next run holds it and clears the rest.
    rmSync(lock);
    expect(takeLock(lock, process.pid)).toBeUndefined();
    expect(readdirSync(folder)).toEqual(["run.lock"]);
    // Killed after moving it: no lock, the claim and the moved file stay.
    rmSync(lock);
    writeFileSync(`${lock}.stale.${killed}`, String(dead));
    linkSync(`${lock}.stale.${killed}`, `${lock}.dead.${dead}`);
    expect(takeLock(lock, process.pid)).toBeUndefined();
    expect(readdirSync(folder)).toEqual(["run.lock"]);
    rmSync(folder, { recursive: true });
  });

  test("a claim removed before it is read (the winner's cleanup): refused, the live lock never moved", () => {
    const folder = dir();
    const lock = join(folder, "run.lock");
    const dead = deadPid();
    const claim = `${lock}.dead.${dead}`;
    writeFileSync(lock, String(dead));
    // Right after this run links its claim, another run takes the stale lock over and, once it holds
    // it, removes every claim: this run reads a claim that is gone, beside a live lock.
    const realLink = fs.linkSync;
    const linking = spyOn(fs, "linkSync").mockImplementation((from, to) => {
      realLink(from, to);
      if (to !== claim) return;
      rmSync(lock);
      writeFileSync(lock, String(process.pid));
      rmSync(claim);
    });
    // Moved even for an instant, the live lock could be taken by a third run.
    const realRename = fs.renameSync;
    const moved: string[] = [];
    const renaming = spyOn(fs, "renameSync").mockImplementation((from, to) => {
      moved.push(String(from));
      realRename(from, to);
    });
    try {
      expect(takeLock(lock, deadPid())).toEqual({ holder: process.pid });
    } finally {
      linking.mockRestore();
      renaming.mockRestore();
    }
    expect(moved).toEqual([]);
    expect(readFileSync(lock, "utf8")).toBe(String(process.pid));
    expect(readdirSync(folder)).toEqual(["run.lock"]);
    rmSync(folder, { recursive: true });
  });

  test("runs killed 0 to 3 ms into a takeover never leave a lock named as in progress", async () => {
    const folder = dir();
    const lock = join(folder, "run.lock");
    const code = contender(lock);
    const outcomes = new Map<string, number>();
    for (let round = 0; round < 50; round++) {
      writeFileSync(lock, String(deadPid()));
      const runs = start(code, 4);
      for (const run of runs) expect(await run.next()).toBe("ready");
      for (const run of runs) {
        run.child.stdin.write("go\n");
        run.child.stdin.flush();
      }
      await Bun.sleep(round % 4);
      for (const run of runs) run.child.kill(9);
      await Promise.all(runs.map((run) => run.child.exited));
      // Every contender is dead: the next run takes the lock, or is told a takeover is under way;
      // after the advised deletion of run.lock it takes it, and nothing else is left beside it.
      let refused = takeLock(lock, process.pid);
      const outcome = !refused ? "held" : "holder" in refused ? "holder" : "taking-over";
      outcomes.set(outcome, (outcomes.get(outcome) ?? 0) + 1);
      if (refused && "takingOver" in refused) {
        rmSync(lock);
        refused = takeLock(lock, process.pid);
      }
      expect(refused).toBeUndefined();
      expect(readdirSync(folder)).toEqual(["run.lock"]);
      rmSync(lock);
    }
    expect(outcomes.get("holder") ?? 0).toBe(0);
    rmSync(folder, { recursive: true });
  }, 120_000);

  test("takes over a lock holding no pid, and leaves nothing aside", () => {
    const folder = dir();
    const lock = join(folder, "run.lock");
    writeFileSync(lock, "");
    expect(takeLock(lock, process.pid)).toBeUndefined();
    expect(readFileSync(lock, "utf8")).toBe(String(process.pid));
    expect(readdirSync(folder)).toEqual(["run.lock"]);
    rmSync(folder, { recursive: true });
  });

  test("releases only its own lock", () => {
    const folder = dir();
    const lock = join(folder, "run.lock");
    writeFileSync(lock, String(process.pid));
    releaseLock(lock, deadPid());
    expect(existsSync(lock)).toBe(true);
    rmSync(folder, { recursive: true });
  });
});
