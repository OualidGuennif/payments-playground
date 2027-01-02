// Spec: knowledge/components/agentic-storefront.md
import { describe, expect, test } from "bun:test";
import { CARD_BRANDS } from "../../lib/payment-methods";
import {
  neverPaid,
  ORDER_PAYMENT_METHODS,
  paymentResult,
  PaymentsUnavailable,
  payPalOrderRequest,
  type SessionRequest,
  sessionRequest,
} from "./adyen";

const order: SessionRequest = {
  amount: 18900,
  reference: "chk_test-a1",
  returnUrl: "http://127.0.0.1:8003/api/return",
  purpose: "order",
  metadata: {},
};

describe("the payment session request", () => {
  test("an order lists exactly the store's methods, Cartes Bancaires first", () => {
    const body = sessionRequest(order, "FakeMerchantECOM");
    expect(body.allowedPaymentMethods).toEqual([
      "cartebancaire",
      "visa",
      "mc",
      "amex",
      "discover",
      "diners",
      "cup",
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
    ]);
    expect(CARD_BRANDS).toEqual([
      "cartebancaire",
      "visa",
      "mc",
      "amex",
      "discover",
      "diners",
      "cup",
    ]);
    // "scheme" would let in every card brand the merchant account has.
    expect(body.allowedPaymentMethods).not.toContain("scheme");
    // A copy: a caller changing one request never changes the next one's list.
    expect(body.allowedPaymentMethods).not.toBe(ORDER_PAYMENT_METHODS);
    expect(body.countryCode).toBe("FR");
    expect(body.amount).toEqual({ currency: "EUR", value: 18900 });
    // Klarna needs line items that add up to the amount.
    expect(body.lineItems).toHaveLength(1);
    expect(body.lineItems?.[0]).toMatchObject({ quantity: 1, amountIncludingTax: 18900 });
  });

  test("a guest's order names no shopper and can keep no card", () => {
    const body = sessionRequest({ ...order, shopperEmail: "guest@example.test" }, "M");
    expect(body.shopperReference).toBeUndefined();
    expect(body.storePaymentMethodMode).toBeUndefined();
    expect(body.recurringProcessingModel).toBeUndefined();
  });

  test("an account's order keeps a card only when the shopper ticks the box", () => {
    const body = sessionRequest({ ...order, shopperReference: "cus_1" }, "M");
    expect(String(body.storePaymentMethodMode)).toBe("askForConsent");
    expect(String(body.recurringProcessingModel)).toBe("CardOnFile");
    expect(body.allowedPaymentMethods).toEqual([...ORDER_PAYMENT_METHODS]);
  });

  test("an express session lists Apple Pay, Google Pay and PayPal alone, guest or account", () => {
    for (const shopperReference of [undefined, "cus_1"]) {
      const body = sessionRequest({ ...order, express: true, shopperReference }, "M");
      expect(body.allowedPaymentMethods).toEqual(["applepay", "googlepay", "paypal"]);
      // Adyen refuses an update at an amount the line items do not add up to: none is sent.
      expect(body.lineItems).toBeUndefined();
      // A wallet's sheet may change the amount: the session starts not payable.
      expect(body.payable).toBe(false);
    }
    // An order's Drop-in session and a card save are payable as made: the field is not sent.
    expect(sessionRequest(order, "M").payable).toBeUndefined();
    expect(
      sessionRequest({ ...order, amount: 0, purpose: "card-save", shopperReference: "c" }, "M")
        .payable,
    ).toBeUndefined();
  });

  // Adyen TEST, 2026-12-04: "The field 'channel' is not supported when mode: 'hosted'" (422).
  test("a hosted session asks for Adyen's page until its end, and sends no channel", () => {
    const expiresAt = new Date("2026-12-04T10:20:00.000Z");
    const body = sessionRequest({ ...order, hosted: { expiresAt } }, "M");
    expect([String(body.mode), body.expiresAt, body.channel]).toEqual([
      "hosted",
      expiresAt,
      undefined,
    ]);
    // Owner, 2026-12-04: the page asks for no billing address when the request carries one.
    // Adyen TEST refuses the redirect methods on a hosted session (422), as it does `channel`.
    const billingAddress = {
      street: "rue de la Paix",
      houseNumberOrName: "12",
      postalCode: "75002",
      city: "Paris",
      country: "FR",
    };
    const full = sessionRequest({ ...order, hosted: { expiresAt }, billingAddress }, "M");
    expect(full.billingAddress).toEqual(billingAddress);
    expect([full.redirectFromIssuerMethod, full.redirectToIssuerMethod]).toEqual([
      undefined,
      undefined,
    ]);
    // A signed-in account's page offers to save the card, on the shopper's consent.
    const account = sessionRequest(
      { ...order, hosted: { expiresAt }, shopperReference: "cus_1" },
      "M",
    );
    expect([
      account.shopperReference,
      String(account.storePaymentMethodMode),
      String(account.recurringProcessingModel),
    ]).toEqual(["cus_1", "askForConsent", "CardOnFile"]);
    expect(body.storePaymentMethodMode).toBeUndefined();
    // The form's own session is unchanged: embedded, on the web channel.
    const embedded = sessionRequest(order, "M");
    expect([embedded.mode, String(embedded.channel)]).toEqual([undefined, "Web"]);
    // The store's own form: both 3-D Secure redirects are GET, which in-app browsers handle
    // where a POST fails (owner, 2026-12-04); /api/return takes either.
    expect([
      embedded.billingAddress,
      embedded.redirectFromIssuerMethod,
      embedded.redirectToIssuerMethod,
    ]).toEqual([undefined, "GET", "GET"]);
    expect(sessionRequest({ ...order, billingAddress }, "M").billingAddress).toBeUndefined();
  });

  test("a PayPal order update carries the store's amount and its delivery methods, one selected", () => {
    const body = payPalOrderRequest({
      sessionId: "CS1",
      paymentData: "pd",
      amount: 2195,
      methods: [
        { id: "standard", description: "Standard", fee: 495, selected: false },
        { id: "express", description: "Express", fee: 995, selected: true },
      ],
    });
    expect(JSON.parse(JSON.stringify(body))).toEqual({
      sessionId: "CS1",
      paymentData: "pd",
      amount: { currency: "EUR", value: 2195 },
      deliveryMethods: [
        {
          reference: "standard",
          description: "Standard",
          type: "Shipping",
          amount: { currency: "EUR", value: 495 },
          selected: false,
        },
        {
          reference: "express",
          description: "Express",
          type: "Shipping",
          amount: { currency: "EUR", value: 995 },
          selected: true,
        },
      ],
    });
  });

  test("a card save lists the card brands alone, stores it, and needs an account", () => {
    const save: SessionRequest = { ...order, amount: 0, purpose: "card-save" };
    const body = sessionRequest({ ...save, shopperReference: "cus_1" }, "M");
    expect(body.allowedPaymentMethods).toEqual([...CARD_BRANDS]);
    expect(body.lineItems).toBeUndefined();
    expect(String(body.storePaymentMethodMode)).toBe("enabled");
    expect(String(body.recurringProcessingModel)).toBe("UnscheduledCardOnFile");
    expect(() => sessionRequest(save, "M")).toThrow("A card is saved only to an account");
  });
});

describe("what an agent payment's answer proves", () => {
  test("a result is kept as Adyen gave it; an answer without one is no answer", () => {
    expect(paymentResult({ resultCode: "Refused", refusalReason: "Declined" } as never)).toEqual({
      resultCode: "Refused",
      pspReference: undefined,
      refusalReason: "Declined",
      refusalReasonCode: undefined,
    });
    expect(() => paymentResult({ pspReference: "PSP1" })).toThrow("without a result");
  });

  test("only a request never sent or turned away proves that nothing was paid", () => {
    expect(neverPaid(new PaymentsUnavailable("not set"))).toBe(true);
    expect(neverPaid(new Error("socket hang up"))).toBe(false);
    // The library's own default status, and a look-alike that is not its error.
    expect(neverPaid({ statusCode: 422 })).toBe(false);
    expect(neverPaid(undefined)).toBe(false);
  });
});
