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
import {
  FREE_SHIPPING_FROM,
  STANDARD_FEE,
} from "../../apps/adyen-agentic-commerce/src/lib/delivery.ts";
import {
  captureFailure,
  formsOf,
  redact,
  sanitizeErrors,
  secretsOf,
  TYPED_NAMES,
} from "./launch.ts";

export { redact };

/** Each step after the click, bounded below the test's timeout, fails with its own name. */
export const HOP_MS = 20_000;

/** fill() for a password or an account, bounded: a field that never shows fails in `timeout`, not at
 * the test's timeout. Playwright's error quotes the value in its call log, in a form a cut can miss
 * (a second line comes back indented), so none of its text is passed on but its first line, and only
 * when no form of the value is in it; no cause, no original stack. */
export async function fillSecret(
  locator: Locator,
  value: string,
  timeout: number = HOP_MS,
): Promise<void> {
  try {
    await locator.fill(value, { timeout });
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
        // Only this page, never a PayPal window: its login page shows the buyer's account.
        if (failed && !page.isClosed())
          await captureFailure(page, testInfo.outputPath("failure.png"), errors);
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

/** A product that does not reach free delivery, and has every variant in stock: its page in the shop. */
async function paidDeliveryProduct(page: Page): Promise<string> {
  const answer = await page.request.get(`/api/catalog?max_price=${FREE_SHIPPING_FROM - 1}`);
  const { products } = (await answer.json()) as {
    products: { id: string; variants: { available: boolean }[] }[];
  };
  const product = products.find((p) => p.variants.every((v) => v.available));
  if (!product) throw new Error("the shop has no product whose delivery is paid");
  return `/products/${product.id}`;
}

/** From the shop to the bag, as a shopper does: the first product, its default variant; with
 * `paidDelivery`, a product whose order pays its delivery. */
export async function fillBag(page: Page, options: { paidDelivery?: boolean } = {}): Promise<void> {
  // Under reduced motion the store shows its content in place (its spec, invariant 3), so the rest
  // of the purchase does not depend on the animations' timing; the animated click on a card has its
  // own test (AEI-56). Never reset: the rest of the test on this page (bag, PayPal button, checkout,
  // Drop-in, confirmation) runs so too; PayPal's own window and the tests that do not call this keep
  // their motion.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/shop");
  const product = options.paidDelivery ? await paidDeliveryProduct(page) : "/products/";
  await page.locator(`a[href^='${product}']`).first().click();
  await expect(page, "the product's link was clicked, the shop did not open it").toHaveURL(
    new RegExp(product),
  );
  const add = page.getByRole("button", { name: /^Add to bag/ });
  await expect(add).toBeEnabled();
  await add.click();
  await page.goto("/cart");
  await expect(page.getByRole("heading", { name: "Bag" })).toBeVisible();
  if (options.paidDelivery)
    await expect(
      page.getByRole("complementary", { name: "Order summary" }).locator("dl"),
      "this bag's delivery is paid",
    ).toContainText((STANDARD_FEE / 100).toFixed(2));
}

/** The PayPal button inside its own frame, drawn by Adyen Web's PayPal component, in the frame PayPal
 * shows (class `visible`): until then PayPal's SDK keeps it hidden behind a placeholder frame, and a
 * click lands on the placeholder. Shown is not ready: see openPayPal. */
export function payPalButton(page: Page) {
  return page
    .frameLocator("iframe.component-frame.visible[title*='PayPal']")
    .first()
    .locator("[data-funding-source='paypal']")
    .first();
}

export async function hop<T>(step: Promise<T>, failed: () => string): Promise<T> {
  try {
    return await step;
  } catch (error) {
    // The first line only: Playwright's call log after it quotes URLs, PayPal's order token among them.
    const first = (error instanceof Error ? error.message : String(error)).split("\n")[0];
    throw new Error(`${failed()} (${redact(first)})`);
  }
}

/** A URL's path, never its query: "about:blank" for a window that has not navigated. */
export function pathOf(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "about:" ? url : parsed.pathname;
  } catch {
    return "?";
  }
}

/** From the bag: PayPal's button, once ready, one click, the store's express-payable answer, Adyen's
 * /payments answer and PayPal's window, each failing with its own message. Returns the window and
 * Adyen's answer. */
export async function openPayPal(page: Page, context: BrowserContext) {
  const button = payPalButton(page);
  await expect(button, "PayPal's button was not shown by PayPal's SDK").toBeVisible();
  // PayPal shows the button's frame before it binds the button's click handler: the frame's last
  // inline script (spb.setupButton) binds it synchronously while the document still parses, so
  // before the frame's DOMContentLoaded. A click in between is lost, a shopper's too (PayPal's gap,
  // not the store's, which adds no handler); a slow frame widens it from its usual 84 to 365 ms
  // to seconds.
  const handle = await hop(
    button.elementHandle({ timeout: HOP_MS }),
    () => "PayPal's button could not be reached in its frame",
  );
  const frame = await handle.ownerFrame();
  if (!frame) throw new Error("PayPal's button is in no frame");
  await hop(
    frame.waitForLoadState("domcontentloaded", { timeout: HOP_MS }),
    () => "PayPal's button frame did not finish parsing its document",
  );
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
  await hop(button.click({ timeout: HOP_MS }), () => "the click on PayPal's button did not happen");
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

/** PayPal's window reaches its sandbox, or fails naming where it stopped. */
export async function onSandbox(paypal: Page): Promise<void> {
  await hop(
    paypal.waitForURL(/^https:\/\/www\.sandbox\.paypal\.com\//, { timeout: HOP_MS }),
    () => `PayPal's window did not reach its sandbox (window: ${pathOf(paypal.url())})`,
  );
}
