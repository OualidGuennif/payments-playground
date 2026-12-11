// Spec: knowledge/components/adyen-v6-styling.md
import { AdyenTestClient } from "@suite/platform/adyen.ts";
import { buildCheckoutAddresses, normalizeCountryCode } from "@suite/platform/addresses.ts";
import {
  claimTimeline,
  countTest,
  createPlatformApi,
  createPlatformContext,
  selectedSecrets,
  serveSecurely,
  visitorShopperReference,
} from "@suite/platform/base-api.ts";
import {
  currencyForCountry,
  defaultAmountForCountry,
  FALLBACK_COUNTRY,
  isSupportedMarket,
} from "@suite/platform/markets.ts";
import {
  buildLineItems,
  resolveShopperEmail,
  sessionRiskFields,
} from "@suite/platform/sessionContext.ts";
import { INSTALLMENT_COUNTRIES } from "@suite/ui/paymentMethods.ts";
import { status } from "elysia";

const context = createPlatformContext("styling");

/** Market for a request body, falling back to a supported European default. */
function marketFrom(value: unknown): string {
  const country = normalizeCountryCode(value, FALLBACK_COUNTRY);
  return isSupportedMarket(country) ? country : FALLBACK_COUNTRY;
}

// Side lookup only, used to populate the "pre-select payment method" dropdown
// with the merchant's real available methods for a country, unrelated to
// (and doesn't affect) the /sessions call the Drop-in preview actually uses.
const app = createPlatformApi(context)
  .post("/api/styling/payment-methods", async ({ body: raw, request: http }) => {
    const body = (raw ?? {}) as { countryCode?: unknown };
    const countryCode = marketFrom(body.countryCode);
    const selected = await selectedSecrets(context, http);
    if (!selected.secrets.merchantAccount) {
      return status(409, { error: "The server needs an Adyen TEST merchant account." });
    }
    // Amount/currency have to match the market: Adyen filters the available
    // methods on both, so a hardcoded EUR amount would return the euro-zone
    // list for every country.
    const response = await new AdyenTestClient(selected.secrets).paymentMethods({
      merchantAccount: selected.secrets.merchantAccount,
      countryCode,
      amount: {
        value: defaultAmountForCountry(countryCode),
        currency: currencyForCountry(countryCode),
      },
      channel: "Web",
    });
    const methods =
      (response as { paymentMethods?: Array<{ type: string; name: string }> }).paymentMethods ?? [];
    return { paymentMethods: methods.map(({ type, name }) => ({ type, name })) };
  })
  .post("/api/styling/session", async ({ body: raw, request: http }) => {
    const body = (raw ?? {}) as {
      countryCode?: unknown;
      shopperLocale?: unknown;
      installments?: unknown;
    };
    const countryCode = marketFrom(body.countryCode);
    const shopperLocale = /^[a-z]{2}-[A-Z]{2}$/.test(String(body.shopperLocale))
      ? String(body.shopperLocale)
      : "en-US";
    // For the Sessions flow, Adyen only honors the installment plan baked into
    // the session token at creation time, a client-side
    // paymentMethodsConfiguration.card.installmentOptions override is ignored.
    const installmentsRequested =
      body.installments === true && INSTALLMENT_COUNTRIES.includes(countryCode);
    const selected = await selectedSecrets(context, http);
    if (!selected.secrets.merchantAccount || !selected.secrets.clientKey) {
      return status(409, {
        error: "The server needs ADYEN_API_KEY, ADYEN_MERCHANT_ACCOUNT and a TEST client key.",
      });
    }
    const order = context.repository.createOrder({
      appId: "styling",
      flow: "v6-styling-dropin",
      amount: {
        value: defaultAmountForCountry(countryCode),
        currency: currencyForCountry(countryCode),
      },
    });
    await claimTimeline(context, http, order.id);
    countTest(context, http);
    const addresses = buildCheckoutAddresses({ countryCode });
    const request = {
      merchantAccount: selected.secrets.merchantAccount,
      amount: order.amount,
      reference: order.reference,
      countryCode,
      shopperLocale,
      // The visitor's own (ADR-026): the cards a visitor saves here are listed for them alone.
      shopperReference: await visitorShopperReference(context, http),
      shopperEmail: resolveShopperEmail(),
      // Required for line-item-aware methods (Klarna and other BNPL) to be
      // considered eligible at all, without it they're silently excluded.
      lineItems: buildLineItems(order.amount),
      // Lets the shopper opt in to saving the card (shown as a checkbox in the
      // Card component) so the "save card" / cardOnFile UI can be previewed.
      storePaymentMethodMode: "askForConsent",
      recurringProcessingModel: "CardOnFile",
      channel: "Web",
      returnUrl: `${context.config.publicOrigin}/`,
      billingAddress: addresses.billingAddress,
      deliveryAddress: {
        ...addresses.deliveryAddress,
        firstName: "Test",
        lastName: "Shopper",
      },
      ...sessionRiskFields(countryCode),
      ...(installmentsRequested ? { installmentOptions: { card: { values: [1, 3, 5] } } } : {}),
    };
    const started = performance.now();
    try {
      const response = await new AdyenTestClient(selected.secrets).sessions(
        request,
        crypto.randomUUID(),
      );
      context.repository.recordApiCall({
        appId: "styling",
        correlationId: order.id,
        name: "Checkout API /sessions",
        method: "POST",
        endpoint: "https://checkout-test.adyen.com/v72/sessions",
        status: 200,
        durationMs: Math.round(performance.now() - started),
        request,
        response,
      });
      context.repository.createSession({
        orderId: order.id,
        kind: "v6-styling-dropin",
        adyenSessionId: String((response as { id?: string }).id ?? ""),
        state: "created",
        expiresAt: String((response as { expiresAt?: string }).expiresAt ?? ""),
      });
      return status(201, { correlationId: order.id, session: response });
    } catch (error) {
      context.repository.recordApiCall({
        appId: "styling",
        correlationId: order.id,
        name: "Checkout API /sessions",
        method: "POST",
        endpoint: "https://checkout-test.adyen.com/v72/sessions",
        status: 500,
        durationMs: Math.round(performance.now() - started),
        request,
        response: {},
        error: error instanceof Error ? error.message : "Session request failed.",
      });
      throw error;
    }
  });

export type App = typeof app;

/** What every route file under src/app exports: the platform's security pass around this app. */
export const handle = serveSecurely(app, context);

/** Whether /console exists: only with a CONSOLE_PASSWORD of 16 characters or more (ADR-036). */
export const consoleOpen = (): boolean => Boolean(context.config.consolePassword);
