// What each wallet's answer gives the store as the buyer's contact, and when it gives too little.
// Spec: knowledge/components/adyen-agentic-commerce.md
import { describe, expect, test } from "bun:test";
import { expressAddress, phoneOf } from "@/server/commerce/guest";
import {
  applePayAddress,
  applePayContact,
  deliversTo,
  type ExpressDelivery,
  googlePayAddress,
  googlePayChange,
  googlePayContact,
  googlePayMethod,
  googlePayOptions,
  googlePayTransaction,
  payPalAddress,
  payPalContact,
  payPalMethod,
  repricedRefusal,
  sessionOver,
  splitName,
} from "./expressContact";

// A bag of 12 EUR that ships: what the store gives with an express session.
const OFFERED: ExpressDelivery = {
  method: "standard",
  subtotal: 1200,
  discount: 0,
  options: [
    { id: "standard", fee: 495, total: 1695 },
    { id: "express", fee: 995, total: 2195 },
  ],
};

const ADA = { email: "ada@example.com", firstName: "Ada", lastName: "Lovelace" };

describe("an express wallet's contact", () => {
  test("Apple Pay: the shipping contact's email, names and phone", () => {
    const event = {
      payment: {
        shippingContact: {
          emailAddress: " ada@example.com ",
          givenName: "Ada",
          familyName: "Lovelace",
          phoneNumber: "+33 6 12 34 56 78",
        },
      },
    };
    expect(applePayContact(event)).toEqual({ ...ADA, phone: "+33 6 12 34 56 78" });
    const { phoneNumber: _, ...noPhone } = event.payment.shippingContact;
    expect(applePayContact({ payment: { shippingContact: noPhone } })).toBeUndefined();
  });

  test("Google Pay: the email, and the billing address's one name and phone", () => {
    const data = {
      email: "ada@example.com",
      paymentMethodData: {
        info: { billingAddress: { name: "Ada Lovelace", phoneNumber: "+33612345678" } },
      },
    };
    expect(googlePayContact(data)).toEqual({ ...ADA, phone: "+33612345678" });
    expect(googlePayContact({ ...data, email: undefined })).toBeUndefined();
    const single = { info: { billingAddress: { name: "Ada", phoneNumber: "+33612345678" } } };
    expect(googlePayContact({ ...data, paymentMethodData: single })).toBeUndefined();
  });

  test("PayPal: the payer's email, names and national number", () => {
    const order = {
      payer: {
        email_address: "ada@example.com",
        name: { given_name: "Ada", surname: "Lovelace" },
        phone: { phone_number: { national_number: "0612345678" } },
      },
    };
    const contact = payPalContact(order);
    expect(contact).toEqual({ ...ADA, phone: "0612345678" });
    expect(phoneOf(contact?.phone)).toBe("0612345678");
    // PayPal shares a phone only when the merchant's PayPal account asks for one: the email
    // and the name still make its contact, and the store waives the phone for PayPal alone.
    expect(payPalContact({ payer: { ...order.payer, phone: undefined } })).toEqual({
      ...ADA,
      phone: "",
    });
    const nameless = { ...order.payer, name: { given_name: "Ada" } };
    expect(payPalContact({ payer: nameless })).toBeUndefined();
    expect(payPalContact({ payer: { ...order.payer, email_address: " " } })).toBeUndefined();
  });

  test("PayPal: the approved order's shipping address, whole or not at all", () => {
    const shipping = {
      name: { full_name: "Ada Lovelace" },
      address: {
        address_line_1: " Erika-Mann-Straße 33 ",
        address_line_2: "Haus B",
        admin_area_2: "Munich",
        admin_area_1: "BY",
        postal_code: "80636",
        country_code: "de",
      },
    };
    expect(payPalAddress({ purchase_units: [{ shipping }] })).toEqual({
      name: "Ada Lovelace",
      street: "Erika-Mann-Straße 33, Haus B",
      postalCode: "80636",
      city: "Munich",
      country: "DE",
    });
    const { postal_code: _, ...noCode } = shipping.address;
    for (const odd of [
      undefined,
      {},
      { purchase_units: "x" },
      { purchase_units: [] },
      { purchase_units: [{ shipping: { ...shipping, address: noCode } }] },
      { purchase_units: [{ shipping: { address: shipping.address } }] },
    ])
      expect(payPalAddress(odd)).toBeUndefined();
  });

  test("PayPal: the delivery chosen in the lightbox, by its reference or its label", () => {
    expect(payPalMethod({ id: "express", label: "Express" }, OFFERED)).toBe("express");
    expect(payPalMethod({ id: "standard" }, OFFERED)).toBe("standard");
    // PayPal may answer an id of its own: the label the store sent names the method.
    expect(payPalMethod({ id: "1", label: "Express" }, OFFERED)).toBe("express");
    for (const odd of [
      undefined,
      {},
      { id: "pickup" },
      { id: "x", label: "Pickup point" },
      "express",
    ])
      expect(payPalMethod(odd, OFFERED)).toBeUndefined();
  });

  test("an answer of another shape gives no contact, never a guess", () => {
    for (const odd of [undefined, null, "paid", 42, {}, { payment: "x" }, { payer: [] }]) {
      expect(applePayContact(odd)).toBeUndefined();
      expect(googlePayContact(odd)).toBeUndefined();
      expect(payPalContact(odd)).toBeUndefined();
    }
  });

  test("Apple Pay: the delivery address its sheet asked for, whole or not at all", () => {
    const shippingContact = {
      givenName: "Ada",
      familyName: "Lovelace",
      addressLines: [" 7 avenue Daumesnil ", "Bâtiment B", ""],
      postalCode: "75012",
      locality: "Paris",
      countryCode: "fr",
    };
    expect(applePayAddress({ payment: { shippingContact } })).toEqual({
      name: "Ada Lovelace",
      street: "7 avenue Daumesnil, Bâtiment B",
      postalCode: "75012",
      city: "Paris",
      country: "FR",
    });
    // A part missing is no address: the store never completes one with a guess.
    for (const missing of ["addressLines", "postalCode", "locality", "countryCode"] as const)
      expect(
        applePayAddress({ payment: { shippingContact: { ...shippingContact, [missing]: "" } } }),
      ).toBeUndefined();
    expect(applePayAddress({ payment: {} })).toBeUndefined();
    expect(applePayAddress(undefined)).toBeUndefined();
  });

  test("Apple Pay: the sheet's address is one the store takes, in Europe only", () => {
    const shippingContact = {
      givenName: "Ada",
      familyName: "Lovelace",
      addressLines: ["7 avenue Daumesnil"],
      postalCode: "75012",
      locality: "Paris",
      countryCode: "FR",
    };
    const read = applePayAddress({ payment: { shippingContact } });
    expect(expressAddress(read)).toEqual(read);
    // What the sheet is told before the payment, from the country alone.
    expect(deliversTo("FR")).toBe(true);
    expect(deliversTo(" fr ")).toBe(true);
    for (const europe of ["DE", "be", "GB", "CH"]) expect(deliversTo(europe)).toBe(true);
    for (const elsewhere of ["US", "JP", "RS", "FRA", "", undefined, 250])
      expect(deliversTo(elsewhere)).toBe(false);
  });

  test("a refused claim reprices the wallets for a changed bag or a withdrawn offer, nothing else", () => {
    expect(repricedRefusal("checkout_changed")).toBe(true);
    expect(repricedRefusal("welcome_offer_ineligible")).toBe(true);
    // Another payment under way, a contact refused, an unknown answer: the price still stands.
    for (const other of ["payment_in_progress", "invalid_buyer", "not_found", undefined, 409])
      expect(repricedRefusal(other)).toBe(false);
  });

  test("a session the store will never make payable is over; one that may still pay is not", () => {
    for (const code of ["checkout_changed", "checkout_not_payable", "not_found", "session_failed"])
      expect(sessionOver(code)).toBe(true);
    for (const code of ["payment_in_progress", "rate_limited", "invalid_request", undefined])
      expect(sessionOver(code)).toBe(false);
  });

  test("Google Pay: the address and the delivery its sheet asked for", () => {
    const shippingAddress = {
      name: "Ada Lovelace",
      address1: " 7 avenue Daumesnil ",
      address2: "Bâtiment B",
      address3: "",
      postalCode: "75012",
      locality: "Paris",
      countryCode: "fr",
    };
    const read = googlePayAddress({ shippingAddress });
    expect(read).toEqual({
      name: "Ada Lovelace",
      street: "7 avenue Daumesnil, Bâtiment B",
      postalCode: "75012",
      city: "Paris",
      country: "FR",
    });
    expect(expressAddress(read)).toEqual(read);
    for (const missing of ["name", "address1", "postalCode", "locality", "countryCode"] as const)
      expect(
        googlePayAddress({ shippingAddress: { ...shippingAddress, address2: "", [missing]: "" } }),
      ).toBeUndefined();
    expect(googlePayAddress({})).toBeUndefined();
    // Only a method the store offered with the session is a choice.
    expect(googlePayMethod({ shippingOptionData: { id: "express" } }, OFFERED)).toBe("express");
    for (const odd of [{ shippingOptionData: { id: "pickup" } }, {}, undefined])
      expect(googlePayMethod(odd, OFFERED)).toBeUndefined();
  });

  test("Google Pay: the sheet shows the store's own fee and total for each delivery", () => {
    expect(googlePayOptions(OFFERED)).toEqual({
      defaultSelectedOptionId: "standard",
      shippingOptions: [
        { id: "standard", label: "Standard · €4.95", description: "3 to 5 working days" },
        { id: "express", label: "Express · €9.95", description: "Next working day" },
      ],
    });
    expect(googlePayTransaction(OFFERED)).toEqual({
      displayItems: [
        { label: "Subtotal", type: "SUBTOTAL", price: "12.00" },
        { label: "Delivery", type: "LINE_ITEM", price: "4.95" },
      ],
      countryCode: "FR",
      currencyCode: "EUR",
      totalPriceStatus: "FINAL",
      totalPrice: "16.95",
      totalPriceLabel: "Total",
    });
    // Free standard delivery and a welcome offer, as the store priced them.
    const free: ExpressDelivery = {
      method: "express",
      subtotal: 12000,
      discount: 1200,
      options: [
        { id: "standard", fee: 0, total: 10800 },
        { id: "express", fee: 995, total: 11795 },
      ],
    };
    expect(googlePayOptions(free).defaultSelectedOptionId).toBe("express");
    expect(googlePayOptions(free).shippingOptions[0]?.label).toBe("Standard · Free");
    expect(googlePayTransaction(free, "standard")).toMatchObject({
      displayItems: [
        { label: "Subtotal", price: "120.00" },
        { label: "Welcome offer", type: "DISCOUNT", price: "-12.00" },
        { label: "Delivery", price: "0.00" },
      ],
      totalPrice: "108.00",
    });
  });

  test("Google Pay: each change of the sheet is answered from the store's prices, Europe only", () => {
    // The sheet opens, or the address moves: the options again, and the total of the chosen one.
    const opened = googlePayChange(OFFERED, {
      callbackTrigger: "INITIALIZE",
      shippingAddress: { countryCode: "FR", postalCode: "75012", locality: "Paris" },
      shippingOptionData: { id: "shipping_option_unselected" },
    });
    expect(opened).toEqual({
      newShippingOptionParameters: googlePayOptions(OFFERED),
      newTransactionInfo: googlePayTransaction(OFFERED),
    });
    // Another delivery: its total alone.
    const chosen = googlePayChange(OFFERED, {
      callbackTrigger: "SHIPPING_OPTION",
      shippingAddress: { countryCode: "FR" },
      shippingOptionData: { id: "express" },
    });
    expect(chosen).toEqual({ newTransactionInfo: googlePayTransaction(OFFERED, "express") });
    expect(chosen.newTransactionInfo?.totalPrice).toBe("21.95");
    // Another country is said in the sheet, before any payment.
    expect(
      googlePayChange(OFFERED, {
        callbackTrigger: "SHIPPING_ADDRESS",
        shippingAddress: { countryCode: "US" },
      }),
    ).toEqual({
      error: {
        reason: "SHIPPING_ADDRESS_UNSERVICEABLE",
        message: "Atelier Velune delivers in Europe only.",
        intent: "SHIPPING_ADDRESS",
      },
    });
  });

  test("one full name splits at its last word", () => {
    expect(splitName("  Ada  King Lovelace ")).toEqual({
      firstName: "Ada King",
      lastName: "Lovelace",
    });
    expect(splitName("Ada")).toEqual({ firstName: "Ada", lastName: "" });
    expect(splitName("")).toEqual({ firstName: "", lastName: "" });
  });
});
