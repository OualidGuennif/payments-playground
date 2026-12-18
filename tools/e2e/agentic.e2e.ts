// Spec: knowledge/operations/build-and-test.md
import { expect, expectDropin, fillBag, fillSecret, openPayPal, test } from "./fixtures.ts";

test("shop, bag, PayPal Express: Adyen creates the PayPal order", async ({ page, context }) => {
  await fillBag(page);
  // The order is created when the button is clicked: Adyen answers with PayPal's SDK action,
  // whose token PayPal's window then opens. No PayPal login here; e2e:paypal goes on from there.
  const { created, paypal } = await openPayPal(page, context);
  expect(created.action?.type).toBe("sdk");
  expect(created.action?.paymentMethodType).toBe("paypal");
  expect(created.action?.sdkData?.token, "PayPal order token").toBeTruthy();
  await paypal.waitForURL(/^https:\/\/www\.sandbox\.paypal\.com\//);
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
