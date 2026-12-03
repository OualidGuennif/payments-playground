// Spec: knowledge/components/adyen-agentic-commerce.md
// The store's delivery choices: what each costs, and which choices a request may name.
import { describe, expect, test } from "bun:test";
import {
  ADDRESSES,
  arrivesBy,
  deliveredTo,
  DEFAULT_DELIVERY,
  dayText,
  deliveryFee,
  EXPRESS_FEE,
  FREE_SHIPPING_FROM,
  PICKUP_POINTS,
  parseDelivery,
  placeOf,
  STANDARD_FEE,
  shippingText,
  withMethod,
} from "./delivery";

describe("fees", () => {
  test("standard is free from 100 EUR, express always costs, a pickup point never does", () => {
    expect(deliveryFee("standard", 1200)).toBe(STANDARD_FEE);
    expect(deliveryFee("standard", FREE_SHIPPING_FROM)).toBe(0);
    expect(deliveryFee("express", 1200)).toBe(EXPRESS_FEE);
    expect(deliveryFee("express", FREE_SHIPPING_FROM)).toBe(EXPRESS_FEE);
    expect(deliveryFee("pickup", 1200)).toBe(0);
  });

  test("an empty bag costs nothing, whatever the method", () => {
    for (const method of ["standard", "express", "pickup"] as const)
      expect(deliveryFee(method, 0)).toBe(0);
  });

  test("the totals line names the method", () => {
    expect(shippingText("express", EXPRESS_FEE)).toBe("Express shipping");
    expect(shippingText("pickup", 0)).toBe("Pickup point");
    expect(shippingText("standard", STANDARD_FEE)).toBe("Standard shipping");
    expect(shippingText("standard", 0)).toBe("Free shipping");
  });
});

describe("choices", () => {
  test("the default is standard to the first address", () => {
    expect(DEFAULT_DELIVERY).toEqual({ method: "standard", placeId: ADDRESSES[0]!.id });
    expect(placeOf(DEFAULT_DELIVERY).street).toBe("7 avenue Daumesnil");
  });

  test("a request names a known method and one of its own places, nothing else", () => {
    const relay = PICKUP_POINTS[0]!.id;
    const home = ADDRESSES[0]!.id;
    expect(parseDelivery({ method: "pickup", placeId: relay })).toEqual({
      method: "pickup",
      placeId: relay,
    });
    expect(parseDelivery({ method: "express", placeId: home, extra: 1 })).toEqual({
      method: "express",
      placeId: home,
    });
    for (const input of [
      { method: "pickup", placeId: home },
      { method: "standard", placeId: relay },
      { method: "drone", placeId: home },
      { method: "standard", placeId: "unknown-place" },
      { method: "standard" },
      "standard",
      null,
    ])
      expect(parseDelivery(input)).toBeUndefined();
  });

  test("a method change keeps a place that still fits, else takes the first of the new list", () => {
    const office = ADDRESSES[1]!.id;
    expect(withMethod({ method: "standard", placeId: office }, "express")).toEqual({
      method: "express",
      placeId: office,
    });
    expect(withMethod({ method: "standard", placeId: office }, "pickup")).toEqual({
      method: "pickup",
      placeId: PICKUP_POINTS[0]!.id,
    });
  });
});

describe("arrival", () => {
  const on = (iso: string) => new Date(iso);
  test("counts the method's longest timing in working days, never a weekend", () => {
    // Monday 30 November 2026: five working days is the next Monday.
    expect(arrivesBy("standard", on("2026-11-30T10:00:00Z")).toISOString()).toBe(
      "2026-12-07T00:00:00.000Z",
    );
    // Friday: the next working day is Monday.
    expect(arrivesBy("express", on("2026-12-04T23:59:00Z")).toISOString()).toBe(
      "2026-12-07T00:00:00.000Z",
    );
    // Saturday: four working days from the Monday after.
    expect(arrivesBy("pickup", on("2026-12-05T08:00:00Z")).toISOString()).toBe(
      "2026-12-10T00:00:00.000Z",
    );
  });

  test("reads as a day and a month, the same in every browser", () => {
    expect(dayText(on("2026-12-07T00:00:00Z"))).toBe("Monday 7 December");
  });
});

describe("an order's delivery line", () => {
  const shipTo = {
    name: "Ada Lovelace",
    street: "12 rue de la Roquette",
    postalCode: "75011",
    city: "Paris",
    country: "FR",
  };
  test("a wallet's address shows whole to its account, as its town to anyone else", () => {
    expect(deliveredTo({ shipTo }, true)).toEqual({
      label: "Delivered to",
      text: "Ada Lovelace, 12 rue de la Roquette, 75011 Paris",
    });
    expect(deliveredTo({ shipTo }, false)).toEqual({ label: "Delivered to", text: "75011 Paris" });
    // Another country of the store's delivery area is named after the town.
    const munich = { ...shipTo, postalCode: "80636", city: "Munich", country: "DE" };
    expect(deliveredTo({ shipTo: munich }, false).text).toBe("80636 Munich, Germany");
    expect(deliveredTo({ shipTo: munich }, true).text).toBe(
      "Ada Lovelace, 12 rue de la Roquette, 80636 Munich, Germany",
    );
  });

  test("without one it names the delivery's own place, and a pickup point always", () => {
    expect(deliveredTo({}, false).text).toBe("Home, 7 avenue Daumesnil, 75012 Paris");
    const pickup = { method: "pickup", placeId: "relay-roquette" } as const;
    expect(deliveredTo({ delivery: pickup, shipTo }, true)).toEqual({
      label: "Pickup at",
      text: "Relais Roquette (tobacconist), 2 rue de la Roquette, 75011 Paris",
    });
  });
});
