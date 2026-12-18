// Spec: knowledge/operations/build-and-test.md
// What every e2e test shares: the browser's errors fail the test, a failure leaves a screenshot of
// the store page with the client key masked and errors with no typed value or page snapshot, and
// Drop-in either mounts or the failure says why.
import {
  test as base,
  expect,
  type Locator,
  type Page,
  type TestInfo,
  type TestInfoError,
} from "@playwright/test";
import process from "node:process";
import { formsOf, scrub, secretsOf, TYPED_NAMES } from "./launch.ts";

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

/** Adyen Web prints the client key in its URLs and errors; nothing the suite writes may hold it. */
export function redact(text: string): string {
  return text
    .replace(/clientKey=[^&\s"'`]+/g, "clientKey=…")
    .replace(/\btest_[A-Za-z0-9]{8,}/g, "test_…");
}

const WITHHELD = "page snapshot withheld by tools/e2e";

/** Playwright writes each error, and a failing matcher's snapshot of the page, to error-context.md
 * after the auto fixtures' teardown (1.65.2). So the teardown rewrites them first: every snapshot
 * becomes WITHHELD, which also stops Playwright taking its own of the page, and every form of a
 * typed value, and a client key, leaves the message, stack and value. */
function sanitizeErrors(testInfo: TestInfo): void {
  const values = secretsOf(TYPED_NAMES.map((name) => process.env[name]));
  const clean = (text: string | undefined) =>
    text === undefined ? text : redact(scrub(text, values));
  const visit = (error: TestInfoError) => {
    error.message = clean(error.message);
    error.stack = clean(error.stack);
    error.value = clean(error.value);
    error.errorContext = WITHHELD;
    if (error.cause) visit(error.cause);
  };
  for (const error of testInfo.errors) visit(error);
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
          // Only this page, never a PayPal window: its login page shows the buyer's account.
          await page.screenshot({
            path: testInfo.outputPath("failure.png"),
            fullPage: true,
            mask: [page.getByText(/clientKey=|test_[A-Za-z0-9]{8}/)],
          });
        }
        // Soft, so its failure is recorded before the sanitizing below rather than after it.
        expect.soft(errors, "the browser reported errors").toEqual([]);
      } finally {
        sanitizeErrors(testInfo);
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
  // opens. Under reduced motion the store shows its content in place (its spec, invariant 3).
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

/** The PayPal button inside its own frame, drawn by Adyen Web's PayPal component. */
export function payPalButton(page: Page) {
  return page
    .frameLocator("iframe[title*='PayPal']")
    .first()
    .locator("[data-funding-source='paypal']")
    .first();
}
