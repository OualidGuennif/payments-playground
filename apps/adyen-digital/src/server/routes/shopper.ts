// Spec: knowledge/components/adyen-digital.md
// The visitor's own shopperReference (ADR-026), for a page that shows it before any payment.
import { visitorShopperReference } from "@suite/platform/base-api.ts";
import { context } from "../context.ts";
import { Elysia } from "elysia";

export const shopperRoutes = new Elysia().get("/api/digital/shopper", async ({ request, set }) => {
  // The answer differs per visitor: no cache may hand one visitor's reference to another.
  set.headers["cache-control"] = "no-store";
  return { shopperReference: await visitorShopperReference(context, request) };
});
