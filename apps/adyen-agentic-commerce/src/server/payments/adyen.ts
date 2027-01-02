// Spec: knowledge/components/adyen-agentic-commerce.md
// Every Adyen call of the app. The client is always built for EnvironmentEnum.TEST, and each request
// lists its fields explicitly: nothing from a browser or an agent is forwarded as is.
import {
  CheckoutAPI,
  Client,
  EnvironmentEnum,
  hmacValidator,
  HttpClientException,
  Types,
} from "@adyen/api-library";
import { CARD_BRANDS } from "../../lib/payment-methods";
import { config, CURRENCY } from "../core/config";

type C = typeof Types.checkout;
const checkoutTypes: C = Types.checkout;

export class PaymentsUnavailable extends Error {}

function api(): { checkout: CheckoutAPI; merchantAccount: string } {
  const { apiKey, merchantAccount } = config().adyen;
  if (!apiKey || !merchantAccount)
    throw new PaymentsUnavailable("Adyen TEST credentials are not set");
  const client = new Client({ apiKey, environment: EnvironmentEnum.TEST });
  return { checkout: new CheckoutAPI(client), merchantAccount };
}

export type SessionRequest = {
  amount: number;
  reference: string;
  returnUrl: string;
  shopperEmail?: string;
  // The signed-in account's reference; a guest has none, so nothing can be stored for them.
  shopperReference?: string;
  purpose: "order" | "card-save";
  // Express checkout (owner, 2026-12-02): the three wallets alone, on the bag and in the chat.
  express?: boolean;
  // Hosted Checkout: Adyen serves the payment page at the `url` it answers, until `expiresAt`.
  hosted?: { expiresAt: Date };
  // The address the shopper already gave: sent with a hosted session so that Adyen's page does
  // not ask for it again (owner, 2026-12-04).
  billingAddress?: BillingAddress;
  metadata: Record<string, string>;
};

export type BillingAddress = {
  street: string;
  houseNumberOrName: string;
  postalCode: string;
  city: string;
  country: string;
};

export const EXPRESS_PAYMENT_METHODS = ["applepay", "googlepay", "paypal"] as const;

// What an order's Drop-in may offer (owner, 2026-11-27). Adyen shows only those the merchant
// account has for the session's country and currency: MB WAY, Bizum and Pix stay listed though
// France in euros hides them. Cards are named by brand, never as "scheme", which would let in
// every brand the account has; Drop-in reads the brands from the session.
export const ORDER_PAYMENT_METHODS = [
  ...CARD_BRANDS,
  "applepay",
  "googlepay",
  "klarna",
  "klarna_account",
  "klarna_paynow",
  "paypal",
  "wero",
  "mbway",
  "bizum",
  "pix",
];

type SessionBody = Types.checkout.CreateCheckoutSessionRequest;

export function sessionRequest(input: SessionRequest, merchantAccount: string): SessionBody {
  const S = checkoutTypes.CreateCheckoutSessionRequest;
  const cardSave = input.purpose === "card-save";
  if (cardSave && !input.shopperReference) throw new Error("A card is saved only to an account");
  const account = input.shopperReference !== undefined;
  return {
    merchantAccount,
    amount: { currency: CURRENCY, value: input.amount },
    reference: input.reference,
    returnUrl: input.returnUrl,
    countryCode: "FR",
    shopperLocale: "en-US",
    // Adyen refuses `channel` on a hosted session (422): its own page decides it.
    channel: input.hosted ? undefined : S.ChannelEnum.Web,
    mode: input.hosted ? S.ModeEnum.Hosted : undefined,
    expiresAt: input.hosted?.expiresAt,
    billingAddress: input.hosted ? input.billingAddress : undefined,
    // A 3-D Secure redirect by POST often fails in an in-app browser, so both ways are GET
    // (owner, 2026-12-04). Adyen refuses the two fields on a hosted session (422): its own page
    // decides them.
    redirectFromIssuerMethod: input.hosted ? undefined : "GET",
    redirectToIssuerMethod: input.hosted ? undefined : "GET",
    shopperReference: input.shopperReference,
    shopperEmail: input.shopperEmail,
    shopperInteraction: S.ShopperInteractionEnum.Ecommerce,
    // A saved card must allow UnscheduledCardOnFile, the model an agent payment uses later.
    recurringProcessingModel: !account
      ? undefined
      : cardSave
        ? S.RecurringProcessingModelEnum.UnscheduledCardOnFile
        : S.RecurringProcessingModelEnum.CardOnFile,
    storePaymentMethodMode: !account
      ? undefined
      : cardSave
        ? S.StorePaymentMethodModeEnum.Enabled
        : S.StorePaymentMethodModeEnum.AskForConsent,
    allowedPaymentMethods: cardSave
      ? [...CARD_BRANDS]
      : input.express
        ? [...EXPRESS_PAYMENT_METHODS]
        : [...ORDER_PAYMENT_METHODS],
    // Adyen offers Klarna only to a session whose line items add up to its amount: one line for
    // the whole order, VAT included, so the sum always matches whatever the order holds. An
    // express session offers no Klarna and sends none: Adyen then takes its final amount, which a
    // wallet's delivery may move, where it refuses one the line items do not add up to.
    lineItems:
      cardSave || input.express
        ? undefined
        : [
            {
              id: input.reference,
              description: "Atelier Velune order",
              quantity: 1,
              amountIncludingTax: input.amount,
              amountExcludingTax: input.amount,
              taxAmount: 0,
              itemCategory: "PHYSICAL_GOODS",
            },
          ],
    metadata: input.metadata,
    // A wallet's sheet may change the delivery, and the amount with it, after the session is made.
    // An express session therefore starts not payable, and the store gives it its final amount
    // once, just before the wallet submits (Adyen's Google Pay express guide, Sessions flow).
    payable: input.express ? false : undefined,
  };
}

export async function createSession(input: SessionRequest) {
  const { checkout, merchantAccount } = api();
  const response = await checkout.PaymentsApi.sessions(sessionRequest(input, merchantAccount), {
    idempotencyKey: `session-${input.reference}`,
  });
  // A hosted session is paid on Adyen's page: it answers a url, and the browser gets no data.
  if (!response.id || !(response.sessionData || (input.hosted && response.url)))
    throw new Error("Adyen returned no session");
  return {
    id: response.id,
    sessionData: response.sessionData ?? "",
    url: response.url,
    expiresAt: response.expiresAt ? new Date(response.expiresAt).toISOString() : undefined,
  };
}

// The one update an express session takes: the store's own final amount, and payable. Adyen
// refuses any update after it (422, seen on TEST 2026-12-03), so the caller asks once a session.
export async function makeSessionPayable(sessionId: string, sessionData: string, amount: number) {
  const { checkout } = api();
  const response = await checkout.PaymentsApi.updateSession(sessionId, {
    sessionData,
    amount: { currency: CURRENCY, value: amount },
    payable: true,
  });
  if (!response.sessionData) throw new Error("Adyen returned no session data");
  return response.sessionData;
}

export type PayPalOrderUpdate = {
  sessionId: string;
  paymentData: string;
  amount: number;
  methods: { id: string; description: string; fee: number; selected: boolean }[];
};

// PayPal's lightbox lets the shopper choose the delivery (Adyen's PayPal express guide): the
// order PayPal holds takes the store's amount and its delivery methods, one of them selected, and
// Adyen answers the payment data the Component goes on with.
export function payPalOrderRequest(
  input: PayPalOrderUpdate,
): Types.checkout.PaypalUpdateOrderRequest {
  return {
    sessionId: input.sessionId,
    paymentData: input.paymentData,
    amount: { currency: CURRENCY, value: input.amount },
    deliveryMethods: input.methods.map((m) => ({
      reference: m.id,
      description: m.description,
      type: checkoutTypes.DeliveryMethod.TypeEnum.Shipping,
      amount: { currency: CURRENCY, value: m.fee },
      selected: m.selected,
    })),
  };
}

export async function updatePayPalOrder(input: PayPalOrderUpdate) {
  const { checkout } = api();
  const response = await checkout.UtilityApi.updatesOrderForPaypalExpressCheckout(
    payPalOrderRequest(input),
  );
  if (!response.paymentData) throw new Error("Adyen returned no payment data");
  return response.paymentData;
}

// No `GET /sessions/{id}` here (ADR-034): Adyen does not update the status it returns, so a
// session's payment is settled by its HMAC-valid AUTHORISATION webhook and by nothing else.

export type StoredCard = {
  storedPaymentMethodId: string;
  brand: string;
  lastFour: string;
  expiryMonth: string;
  expiryYear: string;
  holderName?: string;
  models: string[];
};

export async function storedCards(shopperReference: string): Promise<StoredCard[]> {
  const { checkout, merchantAccount } = api();
  const response = await checkout.RecurringApi.getTokensForStoredPaymentDetails(
    shopperReference,
    merchantAccount,
  );
  return (response.storedPaymentMethods ?? [])
    .filter((m) => m.id && m.lastFour && (m.type === "scheme" || m.brand))
    .map((m) => ({
      storedPaymentMethodId: m.id!,
      brand: m.brand ?? m.type ?? "card",
      lastFour: m.lastFour!,
      expiryMonth: m.expiryMonth ?? "",
      expiryYear: m.expiryYear ?? "",
      holderName: m.holderName,
      models: m.supportedRecurringProcessingModels ?? [],
    }));
}

export async function forgetCard(
  storedPaymentMethodId: string,
  shopperReference: string,
): Promise<void> {
  const { checkout, merchantAccount } = api();
  await checkout.RecurringApi.deleteTokenForStoredPaymentDetails(
    storedPaymentMethodId,
    shopperReference,
    merchantAccount,
  );
}

export type AgentPayment = {
  amount: number;
  reference: string;
  storedPaymentMethodId: string;
  shopperReference: string;
  idempotencyKey: string;
  shopperEmail?: string;
  metadata: Record<string, string>;
};

// Statuses Adyen answers to a request it turns away before making any payment.
const TURNED_AWAY = new Set([400, 401, 403, 422]);

/**
 * Whether this error proves that no payment was made: nothing was sent, or Adyen turned the request
 * away. Anything else (no answer, a 5xx, a rate limit, error 704 for a key still in progress, a
 * `transient-error`) leaves the outcome unknown.
 */
export function neverPaid(error: unknown): boolean {
  if (error instanceof PaymentsUnavailable) return true;
  return (
    error instanceof HttpClientException &&
    TURNED_AWAY.has(error.statusCode) &&
    String(error.errorCode) !== "704" &&
    String(error.responseHeaders?.["transient-error"]) !== "true"
  );
}

/** Adyen's answer as the store keeps it. One without a result says nothing about the payment. */
export function paymentResult(response: Types.checkout.PaymentResponse) {
  if (!response.resultCode) throw new Error("Adyen answered without a result");
  return {
    resultCode: String(response.resultCode),
    pspReference: response.pspReference,
    refusalReason: response.refusalReason,
    refusalReasonCode: response.refusalReasonCode,
  };
}

export async function payWithSavedCard(input: AgentPayment) {
  const { checkout, merchantAccount } = api();
  const P = checkoutTypes.PaymentRequest;
  const response = await checkout.PaymentsApi.payments(
    {
      merchantAccount,
      amount: { currency: CURRENCY, value: input.amount },
      reference: input.reference,
      // Required by the API type; a ContAuth payment never redirects the shopper.
      returnUrl: `${config().publicOrigin}/account`,
      paymentMethod: {
        type: checkoutTypes.CardDetails.TypeEnum.Scheme,
        storedPaymentMethodId: input.storedPaymentMethodId,
      },
      shopperReference: input.shopperReference,
      shopperInteraction: P.ShopperInteractionEnum.ContAuth,
      recurringProcessingModel: P.RecurringProcessingModelEnum.UnscheduledCardOnFile,
      shopperEmail: input.shopperEmail,
      metadata: input.metadata,
    },
    { idempotencyKey: input.idempotencyKey },
  );
  return paymentResult(response);
}

export type NotificationItem = {
  pspReference?: string;
  originalReference?: string;
  merchantReference?: string;
  merchantAccountCode?: string;
  paymentMethod?: string;
  eventCode?: string;
  success?: string;
  amount?: { value?: number; currency?: string };
  eventDate?: string;
  reason?: string;
  additionalData?: Record<string, string>;
};

export function validHmac(item: NotificationItem): boolean {
  const key = config().adyen.hmacKey;
  if (!key || !item.additionalData?.hmacSignature) return false;
  try {
    type Item = Parameters<InstanceType<typeof hmacValidator>["validateHMAC"]>[0];
    return new hmacValidator().validateHMAC(item as Item, key);
  } catch {
    return false;
  }
}
