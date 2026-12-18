// Spec: knowledge/operations/build-and-test.md
// What every e2e test shares: the browser's errors fail the test, a failure leaves a screenshot of
// the store page with the client key masked and errors with no typed value or page snapshot, and
// Drop-in either mounts or the failure says why. The sanitizing runs in the auto fixture, so it
// covers the test and its beforeEach/afterEach hooks, never beforeAll/afterAll: the suite has none
// (guards.test.ts fails if one appears).
import {
  test as base,
  type BrowserContext,
  expect,
  type Locator,
  type Page,
} from "@playwright/test";
import process from "node:process";
import { formsOf, redact, sanitizeErrors, secretsOf, TYPED_NAMES } from "./launch.ts";

export { redact };

/** fill() for a password or an account. Playwright's error quotes the value in its call log, in a
 * form a cut can miss (a second line comes back indented), so none of its text is passed on but its
 * first line, and only when no form of the value is in it; no cause, no original stack. */
export async function fillSecret(locator: Locator, value: string): Promise<void> {
  try {
    await locator.fill(value);
  } catch (error) {
    const first = (error instanceof Error ? error.message : String(error)).split("\n")[0].trim();
    const forms = [...formsOf(value), ...value.split(/\r?\n/)].filter(Boolean);
    const safe = first && !forms.some((form) => first.includes(form));
    throw new Error(
      `Typing into ${locator} failed; the value is withheld.${safe ? ` ${first}` : ""}`,
    );
  }
}

type Options = {
  /** Count only console errors whose script URL starts with the app's origin, whatever frame logged
   * them (PayPal's sandbox logs errors of its own). */
  ownConsoleOnly: boolean;
};

export const test = base.extend<Options & { browserErrors: string[] }>({
  ownConsoleOnly: [false, { option: true }],
  browserErrors: [
    async ({ page, ownConsoleOnly, baseURL }, use, testInfo) => {
      const errors: string[] = [];
      const own = baseURL ? new URL(baseURL).origin : "";
      page.on("console", (message) => {
        if (message.type() !== "error") return;
        if (ownConsoleOnly && !message.location().url.startsWith(own)) return;
        errors.push(`console: ${redact(message.text())}`);
      });
      page.on("pageerror", (error) => errors.push(`page: ${redact(error.message)}`));
      await use(errors);
      try {
        const failed = testInfo.status !== testInfo.expectedStatus || errors.length > 0;
        if (failed && !page.isClosed()) {
          try {
            // Only this page, never a PayPal window: its login page shows the buyer's account.
            await page.screenshot({
              path: testInfo.outputPath("failure.png"),
              fullPage: true,
              mask: [page.getByText(/clientKey=|test_[A-Za-z0-9]{8}/)],
            });
          } catch (error) {
            // Thrown, it would end the teardown with no error sanitized, and Playwright would take
            // its own snapshot of the page; listed, it fails the assertion below beside the others.
            const first = (error instanceof Error ? error.message : String(error)).split("\n")[0];
            errors.push(`screenshot: ${redact(first)}`);
          }
        }
        // Soft, so its failure is recorded before the sanitizing below rather than after it.
        expect
          .soft(errors, "the browser reported errors, or the failure screenshot failed")
          .toEqual([]);
      } finally {
        sanitizeErrors(testInfo.errors, secretsOf(TYPED_NAMES.map((name) => process.env[name])));
      }
    },
    { auto: true },
  ],
});

export { expect };

/** Waits for Drop-in's list of payment methods; on a timeout the error says what the page said. */
export async function expectDropin(page: Page, browserErrors: string[]): Promise<string[]> {
  const names = page.locator(".adyen-checkout__dropin .adyen-checkout__payment-method__name");
  try {
    await names.first().waitFor({ timeout: 30_000 });
  } catch {
    const said = await page
      .locator("[role=alert], .adyen-checkout__alert-message, .adyen-checkout__status")
      .allInnerTexts();
    throw new Error(
      "Drop-in did not mount with payment methods (API key, client key and its allowed " +
        `origins are the usual causes). The page says: ${redact(said.join(" | ")) || "nothing"}. ` +
        `The browser says: ${browserErrors.join(" | ") || "nothing"}.`,
    );
  }
  return names.allInnerTexts();
}

/** From the shop to the bag, as a shopper does: the first product, its default variant. */
export async function fillBag(page: Page): Promise<void> {
  // When it hydrates, the store's grid hides its cards (GSAP autoAlpha 0) and fades them back in: a
  // click pressed before that and released after it reaches the grid, not the link, and nothing
  // opens. Under reduced motion the store shows its content in place (its spec, invariant 3). Never
  // reset: the rest of the test on this page (bag, PayPal button, checkout, Drop-in, confirmation)
  // runs so too; PayPal's own window and the tests that do not call this keep their motion.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/shop");
  await page.locator("a[href^='/products/']").first().click();
  await expect(page, "the first product's link was clicked, the shop did not open it").toHaveURL(
    /\/products\//,
  );
  const add = page.getByRole("button", { name: /^Add to bag/ });
  await expect(add).toBeEnabled();
  await add.click();
  await page.goto("/cart");
  await expect(page.getByRole("heading", { name: "Bag" })).toBeVisible();
}

/** The PayPal button inside its own frame, drawn by Adyen Web's PayPal component, once PayPal shows
 * that frame. Until then PayPal's SDK keeps the frame hidden (class `invisible`, visibility hidden on
 * the iframe) behind a placeholder frame; the button inside already counts as visible to Playwright,
 * which does not look at the iframe, and a click on it then lands on the placeholder and is lost.
 * The class `visible` is the SDK's own sign that the button can be clicked. */
export function payPalButton(page: Page) {
  return page
    .frameLocator("iframe.component-frame.visible[title*='PayPal']")
    .first()
    .locator("[data-funding-source='paypal']")
    .first();
}

/** Each step after the click, bounded below the test's timeout, fails with its own name. */
export const HOP_MS = 20_000;

export async function hop<T>(step: Promise<T>, failed: () => string): Promise<T> {
  try {
    return await step;
  } catch (error) {
    const first = (error instanceof Error ? error.message : String(error)).split("\n")[0];
    throw new Error(`${failed()} (${redact(first)})`);
  }
}

/** From the bag: PayPal's button, one click, the store's express-payable answer, Adyen's
 * /payments answer and PayPal's window, each failing with its own message. Returns the window and
 * Adyen's answer. */
export async function openPayPal(page: Page, context: BrowserContext) {
  const button = payPalButton(page);
  await expect(button, "PayPal's button was not shown ready by PayPal's SDK").toBeVisible();
  let opened = false;
  context.once("page", () => {
    opened = true;
  });
  const said = (path: RegExp) =>
    page.waitForResponse((r) => r.request().method() === "POST" && path.test(r.url()), {
      timeout: HOP_MS,
    });
  const payable = said(/\/api\/checkouts\/[^/]+\/express-payable$/);
  const payments = said(/\/checkoutshopper\/v1\/sessions\/[^/]+\/payments(\?|$)/);
  const popup = context.waitForEvent("page", { timeout: HOP_MS });
  // Settled even when an earlier step throws first, so none rejects unheard.
  for (const step of [payable, payments, popup]) step.catch(() => {});
  await button.click();
  const store = await hop(
    payable,
    () =>
      `the click on PayPal's button sent the store no express-payable request ` +
      `(PayPal's window ${opened ? "opened" : "did not open"})`,
  );
  expect(store.status(), "the store refused express-payable").toBe(200);
  const adyen = await hop(payments, () => "Adyen's /payments did not answer the PayPal payment");
  expect(adyen.status(), "Adyen's /payments answered with an error").toBe(200);
  const created = await adyen.json();
  const paypal = await hop(popup, () => "PayPal's window did not open");
  return { created, paypal };
}
