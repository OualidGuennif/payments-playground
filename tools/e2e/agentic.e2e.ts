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

test("a Google Pay payment the store stops leaves the bag page working", async ({
  page,
  browserErrors,
}) => {
  // Adyen Web calls no onPaymentFailed when beforeSubmit refuses a wallet (6.49.0), so the page has
  // to end the payment itself. Google's SDK is a stand-in: its sheet cannot open in this browser.
  await page.addInitScript(() => {
    class PaymentsClient {
      callbacks: { onPaymentAuthorized?: (data: unknown) => unknown };
      constructor(options: { paymentDataCallbacks?: object }) {
        this.callbacks = options.paymentDataCallbacks ?? {};
      }
      isReadyToPay = async () => ({ result: true });
      prefetchPaymentData = () => undefined;
      createButton({ onClick }: { onClick: () => void }) {
        const button = document.createElement("button");
        button.textContent = "Stand-in Google Pay";
        button.addEventListener("click", onClick);
        return button;
      }
      async loadPaymentData() {
        const name = "E2E Shopper";
        const data = {
          email: "e2e-guest@example.com",
          paymentMethodData: {
            type: "CARD",
            info: {
              cardNetwork: "VISA",
              billingAddress: { name, phoneNumber: "+33612345678", countryCode: "FR" },
            },
            tokenizationData: { type: "PAYMENT_GATEWAY", token: "stand-in" },
          },
          shippingAddress: {
            name,
            address1: "1 rue de Rivoli",
            postalCode: "75001",
            locality: "Paris",
            countryCode: "FR",
          },
          // Not the delivery the page priced: a stopped payment must make it read the price again.
          shippingOptionData: { id: "express" },
        };
        await this.callbacks.onPaymentAuthorized?.(data);
        return data;
      }
    }
    Object.assign(window, { google: { payments: { api: { PaymentsClient } } } });
  });
  // The session data is altered on its way to the store, so Adyen itself refuses to make the session
  // payable: the payment stops there, and the store has to let the checkout go.
  await page.route("**/express-payable", (route) => {
    const body = route.request().postDataJSON() as { sessionData: string };
    const sessionData = [...body.sessionData].reverse().join("");
    return route.continue({ postData: JSON.stringify({ ...body, sessionData }) });
  });
  const sent: string[] = [];
  page.on("request", (request) => {
    if (/\/sessions\/[^/]+\/payments/.test(request.url())) sent.push(request.url());
  });
  await fillBag(page);
  const stopped = page.waitForResponse("**/express-payable");
  await page.getByRole("button", { name: "Stand-in Google Pay" }).click();
  const redrawn = page.waitForResponse("**/express-session", { timeout: 20_000 });
  expect((await stopped).status(), "Adyen refuses the altered session").toBe(502);
  await page.waitForRequest(
    (request) => request.method() === "GET" && /\/api\/checkouts\/[^/]+$/.test(request.url()),
    { timeout: 10_000 },
  );
  await expect(page.getByRole("alert").filter({ hasText: /\S/ })).toBeVisible();
  // A checkout still held would refuse this session until its 15 minutes end.
  expect((await redrawn).ok(), "the freed checkout starts a new express session").toBe(true);
  expect(sent, "nothing goes to Adyen").toEqual([]);
  // Chromium logs the refusal this test provokes; that line alone is expected.
  expect(browserErrors.splice(0)).toEqual([
    "console: Failed to load resource: the server responded with a status of 502 (Bad Gateway)",
  ]);
});
