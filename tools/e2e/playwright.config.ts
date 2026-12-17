// Spec: knowledge/operations/build-and-test.md
// Started by tools/e2e/run.ts, which sets each app's URL. Headless Chromium only; no trace, no video
// and no screenshot of Playwright's own anywhere (passwords are typed, Adyen errors show the client
// key): fixtures.ts takes the one failure screenshot, of the store page, the key masked.
import { defineConfig, devices } from "@playwright/test";

const url = (project: string) => process.env[`E2E_URL_${project.toUpperCase()}`];

// A deployed app behind basic auth: the credentials go to its origin only, never to Adyen or PayPal.
const deployed = process.env.E2E_BASE_URL;
const httpCredentials =
  deployed && process.env.E2E_BASIC_AUTH_USER
    ? {
        username: process.env.E2E_BASIC_AUTH_USER,
        password: process.env.E2E_BASIC_AUTH_PASSWORD ?? "",
        origin: new URL(deployed).origin,
      }
    : undefined;

export default defineConfig({
  testDir: ".",
  outputDir: "../../.aeion/tmp/e2e/results",
  forbidOnly: true,
  // A flaky pass would hide what the suite exists to catch.
  retries: 0,
  workers: 3,
  timeout: 60_000,
  expect: { timeout: 20_000 },
  reporter: [["list"]],
  use: {
    ...devices["Desktop Chrome"],
    headless: true,
    trace: "off",
    video: "off",
    screenshot: "off",
    locale: "en-US",
    httpCredentials,
  },
  projects: [
    { name: "digital", testMatch: "digital.e2e.ts", use: { baseURL: url("digital") } },
    { name: "agentic", testMatch: "agentic.e2e.ts", use: { baseURL: url("agentic") } },
    { name: "styling", testMatch: "styling.e2e.ts", use: { baseURL: url("styling") } },
    {
      name: "paypal",
      testMatch: "paypal.e2e.ts",
      timeout: 240_000,
      use: { baseURL: url("agentic") },
    },
  ],
});
