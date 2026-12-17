// Spec: knowledge/operations/build-and-test.md
import { expect, expectDropin, test } from "./fixtures.ts";

test("the styled Drop-in mounts with its payment methods", async ({ page, browserErrors }) => {
  await page.goto("/");
  await expect(page.locator("main")).toBeVisible();
  const methods = await expectDropin(page, browserErrors);
  expect(methods).toContain("Cards");
});
