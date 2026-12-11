// Spec: knowledge/components/adyen-agentic-commerce.md
// The store's own counts (ADR-036): one Analytics on the store's database, the visit a request is
// counted as, and the two routes' rules. The address is hashed by the analytics, never stored.
import { database } from "../core/db";
import { config } from "../core/config";
import { clientKey } from "../core/util";
import { clientIp } from "../protocol";
import { Analytics, countryFrom, type Visit } from "./analytics";

let shared: Analytics | undefined;

export function analytics(): Analytics {
  shared ??= new Analytics(database());
  return shared;
}

export function visitOf(request: Request): Visit {
  return {
    client: clientKey(clientIp(request)),
    userAgent: request.headers.get("user-agent") ?? "",
    country: countryFrom(request.headers.get("cf-ipcountry")),
  };
}

/** A TEST payment started by the visitor; a failed count never fails the payment. */
export function countTest(request: Request): void {
  try {
    analytics().transaction(visitOf(request));
  } catch {
    // The count is a figure, not a record the payment needs.
  }
}

/** The store's own pages only: a browser marks a cross-site call, and an Origin must be ours. */
export function sameSite(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site !== null) return site === "same-origin";
  const origin = request.headers.get("origin");
  return origin === null || origin === config().publicOrigin;
}
