// Spec: knowledge/operations/build-and-test.md
// PayPal Express end to end with the sandbox buyer. The password is typed here: the config keeps
// trace and video off, and the failure screenshot is of the store page, never PayPal's window.
import type { Page } from "@playwright/test";
import {
  expect,
  fillBag,
  fillSecret,
  HOP_MS,
  hop,
  onSandbox,
  openPayPal,
  pathOf,
  redact,
  test,
} from "./fixtures.ts";
import { scrub, secretsOf } from "./launch.ts";

// A captcha, an anti-bot check or 2FA ends the run, named: never worked around.
const NOT_WORKED_AROUND =
  "A captcha, an anti-bot check or a 2FA step may stand in the way; the suite does not get around them.";

// PayPal's sandbox logs errors of its own (a 404 on its order lookup) in its frames.
test.use({ ownConsoleOnly: true });

const deployed = Boolean(process.env.E2E_BASE_URL);

// The receipt is a server render with no refresh of its own: one still pending is read again a
// bounded number of times (the payment never is), well inside the project's timeout.
const RECEIPT_READS = 4;
const RECEIPT_WAIT_MS = 5_000;

async function confirmedReceipt(page: Page): Promise<void> {
  const path = pathOf(page.url());
  const failed = `the order page did not show the confirmed receipt (Adyen's AUTHORISATION) at ${path}`;
  const confirmed = page.getByRole("heading", {
    level: 1,
    name: "Your order is on its way!",
    exact: true,
  });
  for (let read = 1; ; read++) {
    const shown = await confirmed.waitFor({ timeout: RECEIPT_WAIT_MS }).then(
      () => true,
      () => false,
    );
    if (shown) return;
    if (read === RECEIPT_READS) {
      const title = await page
        .locator("h1#receipt-title")
        .textContent({ timeout: 1_000 })
        .catch(() => null);
      if (title?.includes("payment pending"))
        throw new Error(
          `${failed}: it still read "Order received, payment pending." after ${read} reads`,
        );
      throw new Error(`${failed}: it showed no receipt after ${read} reads`);
    }
    const response = await hop(
      page.reload({ timeout: HOP_MS }),
      () => `${failed}: its reload failed`,
    );
    if (response?.status() === 404) throw new Error(`${failed}: it is a 404`);
  }
}

test("PayPal Express: login, approval, Adyen authorises; a deployed store places the order", async ({
  page,
  context,
}) => {
  // PayPal's order starts without the delivery and takes its price in PayPal's window: a bag that
  // ships free would pass without that step.
  await fillBag(page, { paidDelivery: true });
  const { created, paypal } = await openPayPal(page, context);
  // From PayPal's window opening to Adyen's answer: what the store page sent and got, where PayPal's
  // window went and which of its own calls failed, and the test's steps. Printed on a failure and on
  // a green run (the reference to read a red one against): methods, paths and statuses, no query,
  // header or body; PayPal's order token, which its paths may hold, is cut too.
  const trail: string[] = [];
  const since = Date.now();
  const at = () => `+${Date.now() - since}ms`;
  const asked = new Set(["document", "fetch", "xhr"]);
  page.on("request", (r) => {
    if (asked.has(r.resourceType()))
      trail.push(`${at()} store page sent ${r.method()} ${pathOf(r.url())}`);
  });
  page.on("response", (r) => {
    if (asked.has(r.request().resourceType()))
      trail.push(`${at()} store page got ${r.request().method()} ${pathOf(r.url())} ${r.status()}`);
  });
  page.on("requestfailed", (r) => {
    if (asked.has(r.resourceType()))
      trail.push(`${at()} store page failed ${r.method()} ${pathOf(r.url())}`);
  });
  const called = new Set(["fetch", "xhr"]);
  paypal.on("response", (r) => {
    if (called.has(r.request().resourceType()) && r.status() >= 400)
      trail.push(
        `${at()} PayPal window got ${r.request().method()} ${pathOf(r.url())} ${r.status()}`,
      );
  });
  paypal.on("requestfailed", (r) => {
    if (!called.has(r.resourceType())) return;
    // Chromium's net error name only (an abort at unload, a CORS or ORB block), never other text.
    const why = r.failure()?.errorText ?? "";
    trail.push(
      `${at()} PayPal window failed ${r.method()} ${pathOf(r.url())}` +
        (/^net::[A-Z_]{1,40}$/.test(why) ? ` ${why}` : ""),
    );
  });
  paypal.on("framenavigated", (frame) => {
    if (frame === paypal.mainFrame()) trail.push(`${at()} PayPal window ${pathOf(frame.url())}`);
  });
  paypal.on("close", () => trail.push(`${at()} PayPal window closed`));
  const where = () => (paypal.isClosed() ? "closed" : pathOf(paypal.url()));
  const step = (done: string) => trail.push(`${at()} test: ${done}`);
  const orderToken = secretsOf([String(created.action?.sdkData?.token ?? "")]);
  const printTrail = (heading: string) =>
    console.log(scrub(redact([heading, ...trail].join("\n  ")), orderToken));

  // PayPal's sandbox may leave for its error page (code RETRY, seen about 1 s after the approval
  // button showed, before any click): each step from the sandbox on races that navigation and fails
  // at once under its own message. Not a retry: nothing is done again.
  const sandboxError = paypal
    .waitForURL(/\/checkoutweb\/genericError(\?|$)/, { timeout: 0, waitUntil: "commit" })
    .then(
      () => {
        const code = new URL(paypal.url()).searchParams.get("code") ?? "";
        let word = "";
        try {
          word = atob(code);
        } catch {
          // Not base64: left unnamed.
        }
        throw new Error(
          `PayPal's sandbox showed its error page${/^[A-Z_]{1,20}$/.test(word) ? ` (${word})` : ""} ` +
            "before Adyen answered the approval",
        );
      },
      // The window closed: the step under way fails on its own.
      () => new Promise<never>(() => {}),
    );
  sandboxError.catch(() => {});
  const unlessError = <T>(step: Promise<T>) => Promise.race([step, sandboxError]);

  let green = false;
  try {
    await unlessError(onSandbox(paypal));
    step("sandbox reached");
    const email = paypal.locator("#email");
    await unlessError(
      hop(
        email.waitFor({ timeout: HOP_MS }),
        () => `PayPal showed no login form (window: ${where()}). ${NOT_WORKED_AROUND}`,
      ),
    );
    await unlessError(
      hop(
        fillSecret(email, process.env.PAYPAL_SANDBOX_BUYER_EMAIL ?? ""),
        () => `PayPal's login did not take the buyer's email (window: ${where()})`,
      ),
    );
    // PayPal asks the email and the password on one page or on two: wait for whichever it shows
    // first, since the other may come late or stay hidden.
    const next = paypal.locator("#btnNext");
    const password = paypal.locator("#password");
    await unlessError(
      hop(
        password.or(next).filter({ visible: true }).first().waitFor({ timeout: HOP_MS }),
        () =>
          "PayPal showed neither its password field nor its Next button after the email " +
          `(window: ${where()}). ${NOT_WORKED_AROUND}`,
      ),
    );
    if (await next.isVisible())
      await unlessError(
        hop(
          next.click({ timeout: HOP_MS }),
          () => `PayPal's Next button after the email did not take the click (window: ${where()})`,
        ),
      );
    await unlessError(
      hop(
        fillSecret(password, process.env.PAYPAL_SANDBOX_BUYER_PASSWORD ?? ""),
        () => `PayPal's login did not take the buyer's password (window: ${where()})`,
      ),
    );
    await unlessError(
      hop(
        paypal.locator("#btnLogin").click({ timeout: HOP_MS }),
        () => `PayPal's login click did not happen (window: ${where()})`,
      ),
    );
    step("login submitted");

    const approve = paypal.getByTestId("submit-button-initial");
    await unlessError(
      approve.waitFor({ timeout: 45_000 }).catch(() => {
        throw new Error(
          `PayPal showed no approval button after the login (window: ${where()}). ${NOT_WORKED_AROUND}`,
        );
      }),
    );
    step("approval button shown");
    const details = page.waitForResponse(
      (r) => /\/checkoutshopper\/v1\/sessions\/[^/]+\/paymentDetails(\?|$)/.test(r.url()),
      // Well past the sandbox's usual seconds, still under the test's timeout, so it fails named.
      { timeout: 3 * HOP_MS },
    );
    details.catch(() => {});
    await unlessError(
      hop(
        approve.click({ timeout: HOP_MS }),
        () => `PayPal's approval click did not happen (PayPal's window: ${where()})`,
      ),
    );
    step("approval click done");
    const answer = await unlessError(
      hop(
        details,
        () =>
          `Adyen's /paymentDetails did not answer after PayPal's approval (PayPal's window: ${where()})`,
      ),
    );
    expect((await answer.json()).resultCode, "Adyen's /paymentDetails result").toBe("Authorised");
    // A deployed store may already hold the order and leave for it before this transient line is
    // seen: there the confirmed receipt below is the proof.
    if (!deployed) await expect(page.getByText("Adyen accepted the payment")).toBeVisible();
    green = true;
  } finally {
    printTrail(
      green
        ? "e2e:paypal: green up to Adyen's answer; its trail from PayPal's window on (the reference)"
        : "e2e:paypal: from PayPal's window on",
    );
  }

  // The order is placed by Adyen's AUTHORISATION webhook (ADR-034), which only reaches a deployed
  // store: there the order page must show the confirmed receipt, not a 404 or a pending one. A
  // local run says so instead of passing over it in silence.
  if (deployed) {
    await expect(page).toHaveURL(/\/orders\//, { timeout: 120_000 });
    await confirmedReceipt(page);
  } else {
    console.log(
      "e2e:paypal: order confirmation not checked locally; Adyen's webhook reaches only a " +
        "deployed store (E2E_BASE_URL).",
    );
  }
});
