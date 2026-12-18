// Spec: knowledge/operations/build-and-test.md
import {
  expect,
  expectDropin,
  fillBag,
  fillSecret,
  onSandbox,
  openPayPal,
  test,
} from "./fixtures.ts";

test("shop, bag, PayPal Express: Adyen creates the PayPal order", async ({ page, context }) => {
  await fillBag(page);
  // The order is created when the button is clicked: Adyen answers with PayPal's SDK action,
  // whose token PayPal's window then opens. No PayPal login here; e2e:paypal goes on from there.
  const { created, paypal } = await openPayPal(page, context);
  expect(created.action?.type).toBe("sdk");
  expect(created.action?.paymentMethodType).toBe("paypal");
  expect(created.action?.sdkData?.token, "PayPal order token").toBeTruthy();
  await onSandbox(paypal);
  await paypal.close();
});

test("a guest checkout mounts Drop-in with its payment methods", async ({
  page,
  browserErrors,
}) => {
  await fillBag(page);
  await page.getByRole("button", { name: "Checkout", exact: true }).click();
  await page.waitForURL(/\/checkout\//);
  // The checkout asks for a contact, then a guest's name and phone, before it offers payment.
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Email" }).fill("e2e-guest@example.com");
  await dialog.getByRole("button", { name: "Continue" }).click();
  await dialog.getByRole("button", { name: /^Pay as guest/ }).click();
  await dialog.getByRole("textbox", { name: "First name" }).fill("E2E");
  await dialog.getByRole("textbox", { name: "Last name" }).fill("Shopper");
  await dialog.getByRole("textbox", { name: "Phone number" }).fill("+33612345678");
  await dialog.getByRole("button", { name: "Continue to delivery" }).click();
  const methods = await expectDropin(page, browserErrors);
  expect(methods).toContain("Cards");
});

test("the console signs in with CONSOLE_PASSWORD", async ({ page }) => {
  await page.goto("/console");
  await fillSecret(page.getByLabel("Console password"), process.env.CONSOLE_PASSWORD ?? "");
  await page.getByRole("button", { name: "Sign in" }).click();
  // The sign-in form shows the console's heading too: only the signed-in console offers Sign out.
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await expect(page.getByLabel("Console password")).toHaveCount(0);
});

test("a product card clicked while /shop hydrates opens its page, with motion and a 4x slower CPU (AEI-56)", async ({
  page,
}) => {
  // The animated path, unlike fillBag: if the grid's entrance hid its cards (visibility), a click
  // pressed before it and released after it would reach the grid, not the link. No retry, no
  // second click: either the first click opens the product or the test fails.
  await page.emulateMedia({ reducedMotion: "no-preference" });
  expect(
    await page.evaluate(() => matchMedia("(prefers-reduced-motion: no-preference)").matches),
    "the page runs its motion",
  ).toBe(true);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await page.goto("/shop");
  await page.locator("a[href^='/products/']").first().click();
  await expect(page, "the first product's link was clicked, the shop did not open it").toHaveURL(
    /\/products\//,
    { timeout: 10_000 },
  );
});
