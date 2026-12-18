// Spec: knowledge/operations/build-and-test.md
import { expect, expectDropin, test } from "./fixtures.ts";

// Adyen's published TEST Visa (packages/ui/testData.ts); on this account it authorises without 3DS.
const CARD = { number: "4111 1111 1111 1111", expiry: "03/30", cvc: "737" };

test.beforeEach(async ({ page }) => {
  await page.goto("/sessions?integration=dropin");
  await expect(page.locator("main")).toBeVisible();
});

test("the Sessions page mounts Drop-in with its payment methods", async ({
  page,
  browserErrors,
}) => {
  const methods = await expectDropin(page, browserErrors);
  expect(methods).toContain("Cards");
});

test("a TEST card payment is Authorised", async ({ page, browserErrors }) => {
  await expectDropin(page, browserErrors);
  await page.getByRole("radio", { name: /^Cards/ }).click();
  // Each card field is Adyen's own iframe; data-cse names which one.
  const field = (name: string) =>
    page.frameLocator(`[data-cse="${name}"] iframe`).getByRole("textbox");
  await field("encryptedCardNumber").fill(CARD.number);
  await field("encryptedExpiryDate").fill(CARD.expiry);
  await field("encryptedSecurityCode").fill(CARD.cvc);
  await page.getByRole("textbox", { name: "Name on card" }).fill("E2E Shopper");
  const answer = page.waitForResponse((response) =>
    /\/checkoutshopper\/v1\/sessions\/[^/]+\/payments/.test(response.url()),
  );
  await page.locator(".adyen-checkout__button--pay").click();
  expect((await (await answer).json()).resultCode).toBe("Authorised");
  await expect(page.getByText("Payment authorised")).toBeVisible();
});
