// Spec: knowledge/operations/build-and-test.md
import type { Page } from "@playwright/test";
import {
  expect,
  expectDropin,
  fillBag,
  fillSecret,
  HOP_MS,
  onSandbox,
  openPayPal,
  test,
} from "./fixtures.ts";
import { doubleAsk, widgets } from "./ask.ts";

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

// AEI-168: "yes, pay" agrees to a total only once the shopper has had it in view. The panel and the
// widget are the built ones; the answers of /api/ask are doubles, so no model and no payment.
const A = 1695;
const B = 2495;
const C = 3695;
const YES = "Yes, pay with my card";

test("a typed yes names the last total that was in view, never one that changed out of sight", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const ask = await doubleAsk(page);
  await page.goto("/shop");
  await page.locator("#ask-launcher").click();
  await ask.say("Check out my bag", { text: "Your bag is ready.", widgets: [widgets.bag(A)] });
  await ask.inView(A);

  // Minimised, an answer adds express delivery: the bar shows two lines of text and no total.
  await ask.minimise();
  await ask.say("Make it express", { text: "Express it is.", widgets: [widgets.bag(B)] });
  await ask.drawn(B);
  await ask.say(YES, { text: "The total changed." });
  expect(ask.sent.at(-1), "the new total was never in view").toBe(A);

  await ask.open();
  await ask.inView(B);
  await ask.say(YES, { text: "Agreed." });
  expect(ask.sent.at(-1)).toBe(B);

  // Behind the Collection tab, a tap on a card changes the bag and leaves the collection in view.
  await ask.say("Show me socks", { text: "Here they are.", widgets: [widgets.collection] });
  ask.answerTap(C, 2);
  await ask.frame.getByRole("button", { name: "One more Rib socks" }).click();
  await expect(ask.frame.locator(".held")).toHaveText("2");
  await ask.say(YES, { text: "The bag changed." });
  expect(ask.sent.at(-1), "the collection hid the bag's new total").toBe(B);
  await ask.frame.getByRole("button", { name: /^Bag/ }).click();
  await ask.inView(C);
  await ask.say(YES, { text: "Agreed again." });
  expect(ask.sent.at(-1)).toBe(C);
  // Once per bag, however often each was drawn.
  expect(await ask.told()).toEqual([A, B, C]);
});

test("a voice call is told a total once it is in view, never while the panel is minimised", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const ask = await doubleAsk(page);
  ask.hear({ text: "Your bag is ready.", widgets: [widgets.bag(A)] });
  await page.goto("/shop");
  await page.locator("#ask-launcher").click();
  await ask.inView(A);
  await ask.call();
  await expect.poll(() => ask.facts.at(-1)).toBe(A);

  await ask.minimise();
  ask.hear({ text: "Express it is.", widgets: [widgets.bag(B)] });
  await ask.drawn(B);
  expect(ask.facts, "the new total was never in view").not.toContain(B);

  await ask.open();
  await ask.inView(B);
  await expect.poll(() => ask.facts.at(-1)).toBe(B);
});

/** Google's SDK replaced by a stand-in, since its sheet cannot open in this browser: one button, whose
 * sheet shares a contact and an address and chooses express delivery. Returns the payments sent. */
async function standInGooglePay(page: Page): Promise<string[]> {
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
          // Not the delivery the page priced: the amount moves with it.
          shippingOptionData: { id: "express" },
        };
        await this.callbacks.onPaymentAuthorized?.(data);
        return data;
      }
    }
    Object.assign(window, { google: { payments: { api: { PaymentsClient } } } });
  });
  const sent: string[] = [];
  page.on("request", (request) => {
    if (/\/sessions\/[^/]+\/payments/.test(request.url())) sent.push(request.url());
  });
  return sent;
}
const googlePay = (page: Page) => page.getByRole("button", { name: "Stand-in Google Pay" });

test("a Google Pay payment the store stops leaves the bag page working", async ({
  page,
  browserErrors,
}) => {
  // Adyen Web calls no onPaymentFailed when beforeSubmit refuses a wallet (6.49.0), so the page has
  // to end the payment itself.
  const sent = await standInGooglePay(page);
  // The session data is altered on its way to the store, so Adyen TEST itself refuses the update.
  await page.route("**/express-payable", (route) => {
    const body = route.request().postDataJSON() as { sessionData: string };
    const sessionData = [...body.sessionData].reverse().join("");
    return route.continue({ postData: JSON.stringify({ ...body, sessionData }) });
  });
  await fillBag(page);
  await expect(googlePay(page)).toBeVisible();
  const stopped = page.waitForResponse("**/express-payable");
  const priceRead = page.waitForRequest(
    (request) => request.method() === "GET" && /\/api\/checkouts\/[^/]+$/.test(request.url()),
    { timeout: HOP_MS },
  );
  const redrawn = page.waitForResponse("**/express-session", { timeout: HOP_MS });
  await googlePay(page).click();
  expect((await stopped).status(), "Adyen refuses the altered session").toBe(502);
  await priceRead;
  // A checkout still held would refuse a new session until its 15 minutes end.
  expect((await redrawn).status(), "the freed checkout starts a new express session").toBe(200);
  await expect(googlePay(page), "the wallets are back").toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: /\S/ })).toBeVisible();
  expect(sent, "nothing goes to Adyen").toEqual([]);
  // Chromium logs the refusal this test provokes; that line alone is expected.
  expect(browserErrors.splice(0)).toEqual([
    "console: Failed to load resource: the server responded with a status of 502 (Bad Gateway)",
  ]);
});

test("express delivery chosen in Google Pay's sheet: Adyen takes the session at the new amount", async ({
  page,
}) => {
  const sent = await standInGooglePay(page);
  // The stand-in holds no Google token, so Adyen's answer to the payment is a double: a refusal.
  let paidWith: unknown;
  await page.route(/\/sessions\/[^/]+\/payments/, (route) => {
    paidWith = (route.request().postDataJSON() as { sessionData?: unknown }).sessionData;
    return route.fulfill({ json: { resultCode: "Refused", sessionData: paidWith } });
  });
  await fillBag(page);
  await expect(googlePay(page)).toBeVisible();
  const claimed = page.waitForRequest("**/express-contact");
  const answered = page.waitForResponse("**/express-payable");
  await googlePay(page).click();
  expect((await claimed).postDataJSON()).toMatchObject({ delivery: "express" });
  const payable = await answered;
  expect(payable.status(), "Adyen takes the amount the delivery moved").toBe(200);
  await expect.poll(() => sent.length, "the payment goes on").toBe(1);
  expect(paidWith, "with the data Adyen returned").toBe((await payable.json()).sessionData);
});
