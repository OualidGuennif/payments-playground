// Spec: knowledge/operations/build-and-test.md
// PayPal Express end to end with the sandbox buyer. The password is typed here: the config keeps
// trace and video off, and the failure screenshot is of the store page, never PayPal's window.
import { expect, fillBag, fillSecret, HOP_MS, hop, openPayPal, redact, test } from "./fixtures.ts";

// PayPal's sandbox logs errors of its own (a 404 on its order lookup) in its frames.
test.use({ ownConsoleOnly: true });

test("PayPal Express: login, approval, Adyen authorises; a deployed store places the order", async ({
  page,
  context,
}) => {
  await fillBag(page);
  const { paypal } = await openPayPal(page, context);
  await paypal.waitForURL(/^https:\/\/www\.sandbox\.paypal\.com\//);

  await fillSecret(paypal.locator("#email"), process.env.PAYPAL_SANDBOX_BUYER_EMAIL ?? "");
  // PayPal asks the email and the password on one page or on two.
  if (await paypal.locator("#btnNext").isVisible()) await paypal.locator("#btnNext").click();
  await fillSecret(paypal.locator("#password"), process.env.PAYPAL_SANDBOX_BUYER_PASSWORD ?? "");
  await paypal.locator("#btnLogin").click();

  const approve = paypal.getByTestId("submit-button-initial");
  try {
    await approve.waitFor({ timeout: 45_000 });
  } catch {
    // Never worked around: a captcha, an anti-bot check or 2FA ends the run, named.
    const where = paypal.isClosed() ? "closed" : new URL(paypal.url()).pathname;
    throw new Error(
      `PayPal showed no approval button after the login (window: ${where}). A captcha, an ` +
        "anti-bot check or a 2FA step may stand in the way; the suite does not get around them.",
    );
  }
  // From the approval to Adyen's answer, what the store page asked and where PayPal's window went,
  // printed only on a failure: methods, paths and statuses, no query, header or body.
  const trail: string[] = [];
  const since = Date.now();
  const at = () => `+${Date.now() - since}ms`;
  const path = (url: string) => URL.parse(url)?.pathname ?? "?";
  const asked = new Set(["document", "fetch", "xhr"]);
  page.on("response", (r) => {
    if (asked.has(r.request().resourceType()))
      trail.push(`${at()} store page ${r.request().method()} ${path(r.url())} ${r.status()}`);
  });
  page.on("requestfailed", (r) => {
    if (asked.has(r.resourceType()))
      trail.push(`${at()} store page ${r.method()} ${path(r.url())} failed`);
  });
  paypal.on("framenavigated", (frame) => {
    if (frame === paypal.mainFrame()) trail.push(`${at()} PayPal window ${path(frame.url())}`);
  });
  paypal.on("close", () => trail.push(`${at()} PayPal window closed`));
  const details = page.waitForResponse(
    (r) => /\/checkoutshopper\/v1\/sessions\/[^/]+\/paymentDetails(\?|$)/.test(r.url()),
    // Well past the sandbox's usual seconds, still under the test's timeout, so it fails named.
    { timeout: 3 * HOP_MS },
  );
  details.catch(() => {});
  try {
    await approve.click();
    const answer = await hop(
      details,
      () =>
        "Adyen's /paymentDetails did not answer after PayPal's approval (PayPal's window: " +
        `${paypal.isClosed() ? "closed" : path(paypal.url())})`,
    );
    expect((await answer.json()).resultCode, "Adyen's /paymentDetails result").toBe("Authorised");
    await expect(page.getByText("Adyen accepted the payment")).toBeVisible();
  } catch (error) {
    console.log(redact(["e2e:paypal: from the approval on", ...trail].join("\n  ")));
    throw error;
  }

  // The order is placed by Adyen's AUTHORISATION webhook (ADR-034), which only reaches a deployed
  // store. A local run says so instead of passing over it in silence.
  if (process.env.E2E_BASE_URL) {
    await expect(page).toHaveURL(/\/orders\//, { timeout: 120_000 });
  } else {
    console.log(
      "e2e:paypal: order confirmation not checked locally; Adyen's webhook reaches only a " +
        "deployed store (E2E_BASE_URL).",
    );
  }
});
