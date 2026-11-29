// Spec: knowledge/components/adyen-digital.md
import { describe, expect, test } from "bun:test";
import { DEFAULT_DUMMY_SHOPPER_EMAIL } from "@suite/platform/sessionContext.ts";
import { printed, SAMPLE, samplePaymentRequest, sampleSessionRequest } from "./samplePayloads.ts";

describe("the wiki's bonus payloads", () => {
  test("the Sessions body carries the fields the tip is about, with placeholders for the account", () => {
    const session = sampleSessionRequest();
    expect(session.merchantAccount).toBe(SAMPLE.merchantAccount);
    expect(session.shopperReference).toBe(SAMPLE.shopperReference);
    expect(session.reference).toBe(SAMPLE.orderReference);
    expect(session.returnUrl).toBe(`${SAMPLE.origin}/result?orderId=${SAMPLE.orderId}`);
    for (const field of [
      "amount",
      "channel",
      "countryCode",
      "shopperLocale",
      "shopperEmail",
      "shopperName",
      "telephoneNumber",
      "billingAddress",
      "deliveryAddress",
      "lineItems",
      "accountInfo",
      "additionalData",
      "authenticationData",
      "storePaymentMethodMode",
      "recurringProcessingModel",
      "expiresAt",
    ]) {
      expect(session[field], field).toBeDefined();
    }
    // /sessions refuses merchantRiskIndicator: the sample must not teach it there.
    expect("merchantRiskIndicator" in session).toBe(false);
  });

  test("the Payments body adds what only /payments takes", () => {
    const payment = samplePaymentRequest();
    expect(payment.merchantAccount).toBe(SAMPLE.merchantAccount);
    expect(payment.metadata).toEqual({ playground: "adyen-digital", flow: "advanced" });
    for (const field of [
      "paymentMethod",
      "browserInfo",
      "origin",
      "shopperIP",
      "shopperInteraction",
      "merchantRiskIndicator",
      "riskData",
      "shopperConversionId",
      "accountInfo",
      "authenticationData",
    ]) {
      expect(payment[field], field).toBeDefined();
    }
    expect((payment.paymentMethod as { type: string }).type).toBe("scheme");
  });

  test("no sample names the playground's own shopper, a real card value or a clock", () => {
    const text = printed(sampleSessionRequest()) + printed(samplePaymentRequest());
    expect(text.includes(DEFAULT_DUMMY_SHOPPER_EMAIL)).toBe(false);
    expect(text.includes("adyenjs_")).toBe(false);
    expect(text.includes("undefined")).toBe(false);
    // Built twice, the same text: the page is static.
    expect(printed(sampleSessionRequest()) + printed(samplePaymentRequest())).toBe(text);
  });

  test("what the page prints is the builders' JSON, only laid out", () => {
    for (const body of [sampleSessionRequest(), samplePaymentRequest()]) {
      const text = printed(body);
      expect(JSON.parse(text)).toEqual(JSON.parse(JSON.stringify(body)));
      expect(text.startsWith("{\n")).toBe(true);
      expect(text).toContain('"amount": { "value": 4200, "currency": "EUR" }');
    }
  });
});
