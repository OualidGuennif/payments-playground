// Spec: knowledge/components/adyen-agentic-commerce.md
// Every Adyen call of the app. The client is always built for EnvironmentEnum.TEST, and each request
// lists its fields explicitly: nothing from a browser or an agent is forwarded as is.
import { CheckoutAPI, Client, EnvironmentEnum, hmacValidator, Types } from "@adyen/api-library";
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
  metadata: Record<string, string>;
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
    channel: S.ChannelEnum.Web,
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
    // the whole order, VAT included, so the sum always matches whatever the order holds.
    lineItems: cardSave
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
  if (!response.id || !response.sessionData) throw new Error("Adyen returned no session");
  return { id: response.id, sessionData: response.sessionData };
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

export async function sessionResult(sessionId: string, result: string) {
  const { checkout } = api();
  const response = await checkout.PaymentsApi.getResultOfPaymentSession(sessionId, result);
  return {
    status: response.status ? String(response.status) : "unknown",
    reference: response.reference,
    payments: (response.payments ?? []).map((p) => ({
      pspReference: p.pspReference,
      resultCode: p.resultCode ? String(p.resultCode) : undefined,
      amount: p.amount?.value,
    })),
  };
}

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
  return {
    resultCode: response.resultCode ? String(response.resultCode) : "Error",
    pspReference: response.pspReference,
    refusalReason: response.refusalReason,
    refusalReasonCode: response.refusalReasonCode,
  };
}

export type NetworkTokenPayment = {
  amount: number;
  reference: string;
  // The agent's one-time credential: used for this call only, never stored or traced.
  token: {
    number: string;
    expiryMonth: string;
    expiryYear: string;
    holderName?: string;
    // Read by Adyen from the number (cardBrand), never taken from the agent.
    brand: string;
  };
  idempotencyKey: string;
  shopperEmail?: string;
  metadata: Record<string, string>;
};

// POST /cardDetails: the brand Adyen reads from the number, so an agent sends only the number and
// its expiry. The first brand Adyen supports for this merchant account wins; none is undefined.
export async function cardBrand(number: string): Promise<string | undefined> {
  const { checkout, merchantAccount } = api();
  const response = await checkout.PaymentsApi.cardDetails({ merchantAccount, cardNumber: number });
  return response.brands?.find((b) => b.type && b.supported !== false)?.type;
}

// Owner decision 2026-11-17 (ADR-015): the agent brings a network token's number and expiry, no
// cryptogram and no CVC, and the store pays it merchant-initiated, as an unscheduled card on file.
// Nothing is stored for later: no storePaymentMethod, and no stored-payment id is sent.
export function networkTokenRequest(
  input: NetworkTokenPayment,
  merchantAccount: string,
): Types.checkout.PaymentRequest {
  const P = checkoutTypes.PaymentRequest;
  return {
    merchantAccount,
    amount: { currency: CURRENCY, value: input.amount },
    reference: input.reference,
    // Required by the API type; a ContAuth payment never redirects the shopper.
    returnUrl: `${config().publicOrigin}/agents`,
    paymentMethod: {
      type: checkoutTypes.CardDetails.TypeEnum.NetworkToken,
      brand: input.token.brand,
      number: input.token.number,
      expiryMonth: input.token.expiryMonth,
      expiryYear: input.token.expiryYear,
      holderName: input.token.holderName,
    },
    shopperInteraction: P.ShopperInteractionEnum.ContAuth,
    recurringProcessingModel: P.RecurringProcessingModelEnum.UnscheduledCardOnFile,
    shopperEmail: input.shopperEmail,
    metadata: input.metadata,
  };
}

export async function payWithNetworkToken(input: NetworkTokenPayment) {
  const { checkout, merchantAccount } = api();
  const response = await checkout.PaymentsApi.payments(
    networkTokenRequest(input, merchantAccount),
    { idempotencyKey: input.idempotencyKey },
  );
  return {
    resultCode: response.resultCode ? String(response.resultCode) : "Error",
    pspReference: response.pspReference,
    refusalReason: response.refusalReason,
    refusalReasonCode: response.refusalReasonCode,
  };
}

export type NotificationItem = {
  pspReference?: string;
  originalReference?: string;
  merchantReference?: string;
  merchantAccountCode?: string;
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
