// Spec: knowledge/operations/build-and-test.md
// What every e2e test shares: the browser's errors fail the test, a failure leaves a screenshot of
// the store page with the client key masked, and Drop-in either mounts or the failure says why.
import { test as base, expect, type Locator, type Page } from "@playwright/test";

/** fill() for a password or an account: Playwright's error quotes the value it was filling, so the
 * error is rethrown with the value cut out, and without its cause, which still holds it. */
export async function fillSecret(locator: Locator, value: string): Promise<void> {
  try {
    await locator.fill(value);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(value ? message.split(value).join("…") : message);
  }
}

/** Adyen Web prints the client key in its URLs and errors; nothing the suite writes may hold it. */
export function redact(text: string): string {
  return text
    .replace(/clientKey=[^&\s"'`]+/g, "clientKey=…")
    .replace(/\btest_[A-Za-z0-9]{8,}/g, "test_…");
}

type Options = {
  /** Count console errors from the app's own frames only (PayPal's sandbox logs its own). */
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
      if (testInfo.status !== testInfo.expectedStatus && !page.isClosed()) {
        // Only this page, never a PayPal window: its login page shows the buyer's account.
        await page.screenshot({
          path: testInfo.outputPath("failure.png"),
          fullPage: true,
          mask: [page.getByText(/clientKey=|test_[A-Za-z0-9]{8}/)],
        });
      }
      expect(errors, "the browser reported errors").toEqual([]);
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
  await page.goto("/shop");
  await page.locator("a[href^='/products/']").first().click();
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
