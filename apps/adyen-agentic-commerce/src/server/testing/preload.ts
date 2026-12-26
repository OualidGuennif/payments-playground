// Runs before every test file: fixed TEST-shaped settings (overriding anything Bun loaded from the
// app's env file) and the Adyen module replaced by the scripted double, so no test reaches Adyen.
// Spec: knowledge/components/adyen-agentic-commerce.md
import { mock } from "bun:test";
import { HttpClientException } from "@adyen/api-library";

Object.assign(process.env, {
  PUBLIC_ORIGIN: "http://127.0.0.1:8003",
  ADYEN_ENVIRONMENT: "TEST",
  ADYEN_API_KEY: "fake-api-key-for-tests",
  ADYEN_MERCHANT_ACCOUNT: "FakeMerchantECOM",
  ADYEN_CLIENT_KEY: "test_FAKECLIENTKEYFORTESTS",
  ADYEN_HMAC_KEY: "00112233445566778899AABBCCDDEEFF00112233445566778899AABBCCDDEEFF",
  DATABASE_PATH: ":memory:",
  PLAYGROUND_BASIC_AUTH_USER: "",
  PLAYGROUND_BASIC_AUTH_PASSWORD: "",
});

const real = await import("../payments/adyen");
const { fake } = await import("./fake-adyen");
const payableError = () =>
  fake.payableFails === "refused"
    ? new HttpClientException({ message: "Adyen refused the update", statusCode: 422 })
    : new Error("Adyen did not answer");
mock.module("../payments/adyen", () => ({
  ...real,
  storedCards: async (shopperReference: string) => {
    fake.lookups.push(shopperReference);
    const onLookup = fake.onLookup;
    fake.onLookup = undefined;
    onLookup?.();
    return fake.cards;
  },
  payWithSavedCard: async (input: Parameters<typeof real.payWithSavedCard>[0]) => {
    const settle = fake.settle;
    fake.settle = undefined;
    await settle?.();
    return fake.answer(input);
  },
  createSession: async (input: Parameters<typeof real.createSession>[0]) => {
    fake.sessions.push(input);
    fake.onSession?.();
    if (fake.sessionFails) throw new Error("Adyen refused the session");
    return {
      id: `CS_${input.reference}`,
      sessionData: "fake",
      url: input.hosted ? `https://test.adyen.link/${input.reference}` : undefined,
      expiresAt: input.hosted?.expiresAt.toISOString(),
    };
  },
  makeSessionPayable: async (sessionId: string, _sessionData: string, amount: number) => {
    fake.payable.push({ sessionId, amount });
    const settle = fake.settle;
    fake.settle = undefined;
    await settle?.();
    if (fake.payableFails) throw payableError();
    return "fake-payable";
  },
  updatePayPalOrder: async (input: Parameters<typeof real.updatePayPalOrder>[0]) => {
    fake.paypalOrders.push({ ...input, paymentData: "sent" });
    if (fake.payableFails) throw payableError();
    return `paypal-${fake.paypalOrders.length}`;
  },
  forgetCard: async (id: string) => {
    fake.cards = fake.cards.filter((c) => c.storedPaymentMethodId !== id);
  },
}));
