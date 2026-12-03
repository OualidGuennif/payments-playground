// What each wallet's answer gives the store as the buyer's contact, and when it gives too little.
// Spec: knowledge/components/adyen-agentic-commerce.md
import { describe, expect, test } from "bun:test";
import { expressAddress, phoneOf } from "@/server/commerce/guest";
import {
  applePayAddress,
  applePayContact,
  deliversTo,
  googlePayContact,
  payPalContact,
  repricedRefusal,
  splitName,
} from "./expressContact";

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
    // PayPal shares no phone for a payer who has none: no contact, so no payment goes on.
    expect(payPalContact({ payer: { ...order.payer, phone: undefined } })).toBeUndefined();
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

  test("Apple Pay: the sheet's address is one the store takes, and France is the one country", () => {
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
    for (const elsewhere of ["BE", "FRA", "", undefined, 250])
      expect(deliversTo(elsewhere)).toBe(false);
  });

  test("a refused claim reprices the wallets for a changed bag or a withdrawn offer, nothing else", () => {
    expect(repricedRefusal("checkout_changed")).toBe(true);
    expect(repricedRefusal("welcome_offer_ineligible")).toBe(true);
    // Another payment under way, a contact refused, an unknown answer: the price still stands.
    for (const other of ["payment_in_progress", "invalid_buyer", "not_found", undefined, 409])
      expect(repricedRefusal(other)).toBe(false);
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
