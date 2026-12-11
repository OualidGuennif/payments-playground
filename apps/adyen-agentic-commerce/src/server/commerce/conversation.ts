// Spec: knowledge/components/conversational-checkout.md
// The checkout as conversation steps, for both channels: the remote MCP and the page's WebMCP tools
// call these same functions and read this same view. An adapter brings only the caller's proof of
// identity (a bearer token, or the site's session); it holds no rule of its own. Nothing here
// reaches Adyen but `prepare`, through hosted.ts.
import type {
  AddressesAnswer,
  DeliveryOption,
  ErrorCode,
  FieldProblem,
  Mode,
  ModeChoice,
  NextAction,
  OptionsAnswer,
  Status,
  Step,
  StepAnswer,
  View,
} from "../../lib/conversation";
import {
  ADDRESSES,
  DEFAULT_DELIVERY,
  type Delivery,
  deliversTo,
  METHODS,
  PICKUP_POINTS,
  placeOf,
  placeText,
  type ShipTo,
  withMethod,
} from "../../lib/delivery";
import { maskEmail, maskName, maskPhone } from "../../lib/mask";
import { type Customer, customerById } from "../accounts/customers";
import { CURRENCY, paymentsConfigured } from "../core/config";
import { get } from "../core/db";
import { credentialFingerprint } from "../core/fingerprint";
import type { Auth } from "../oauth/oauth";
import { trace } from "../core/trace";
import { isRecord } from "../core/util";
import { loadCart } from "./carts";
import {
  buyerOf,
  claimCheckout,
  createCheckout,
  emailKey,
  isFirstOrderEligible,
  loadCheckout,
  saveCheckout,
} from "./checkouts";
import { lineOf, nameOf, phoneOf, postalOf } from "./guest";
import { hostedLink, prepareHostedPayment } from "./hosted";
import { ships } from "./lock";
import {
  type Buyer,
  type Checkout,
  CommerceError,
  type Order,
  payingNow,
  welcomeOfferFor,
} from "./model";
import { checkoutPrice, parseLines, price } from "./pricing";

// Who calls: the adapter's whole contribution. `site` is the store's own agent acting for the
// shopper signed in on the site (set in-process only).
export type Caller =
  | { via: "mcp"; auth?: Auth; site?: string }
  | { via: "browser"; customer?: Customer };

const accountOf = (caller: Caller): string | undefined =>
  caller.via === "mcp" ? (caller.auth?.grant.customerId ?? caller.site) : caller.customer?.id;

type Extra = {
  fields?: FieldProblem[];
  choices?: ModeChoice[];
  actions?: { choice: ModeChoice; tool: string; arguments?: Record<string, string> }[];
  checkout?: Checkout;
};

export class StepRefusal extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    message: string,
    readonly extra: Extra = {},
  ) {
    super(message);
  }
}
const refuse = (status: number, code: ErrorCode, message: string, extra: Extra = {}) =>
  new StepRefusal(status, code, message, extra);

// The same checkout, the same answer: a keyed digest of everything a step or a payment can
// change, so it says nothing of the contact it covers.
export function revisionOf(checkout: Checkout): string {
  const digest = credentialFingerprint({
    lines: checkout.lines.map((l) => [l.variantId, l.quantity]),
    intent: checkout.intent ?? null,
    customer: checkout.customerId ?? null,
    buyer: checkout.buyer ?? null,
    shipTo: checkout.shipTo ?? null,
    place: checkout.shipToPlace ?? null,
    delivery: checkout.delivery ?? null,
    offer: checkout.welcomeOffer?.seasonId ?? null,
    phase: checkout.phase,
    attempts: checkout.attempts,
    hold: checkout.paying?.reference ?? null,
    order: checkout.orderId ?? null,
    // Only once there is one, so a checkout saved before the counter keeps its revision.
    ...(checkout.edits ? { edits: checkout.edits } : {}),
  });
  return `rev_${digest.slice(0, 16)}`;
}

const CONTACT = ["first_name", "last_name", "email", "phone"] as const;
type ContactField = (typeof CONTACT)[number];
const stored = (field: ContactField): keyof Buyer => (field === "phone" ? "phone_number" : field);

function missingOf(checkout: Checkout): string[] {
  const missing: string[] = [];
  if (!checkout.lines.length) missing.push("items");
  // An account's contact is the account's own; a guest gives all four.
  if (!checkout.customerId)
    for (const field of CONTACT)
      if (!checkout.buyer?.[stored(field)]) missing.push(`contact.${field}`);
  if (!checkout.delivery) missing.push("delivery_option");
  else if (ships(checkout.delivery) && !checkout.shipTo && !placeChosen(checkout))
    missing.push("destination");
  return missing;
}

// The saved place an account chose for a delivery that ships. A typed address comes first.
const placeChosen = (checkout: Checkout) =>
  checkout.customerId && !checkout.shipTo
    ? ADDRESSES.find((p) => p.id === checkout.shipToPlace)
    : undefined;

// The store keeps no address book per account: an account's saved places are the demo's own, the
// ones its checkout page offers every shopper (lib/delivery.ts). A guest types an address.
const savedPlaces = (checkout: Checkout) => (checkout.customerId ? ADDRESSES : []);

function addressesAnswer(checkout: Checkout): AddressesAnswer {
  const chosen = placeChosen(checkout);
  return {
    checkout_id: checkout.id,
    revision: revisionOf(checkout),
    ...(chosen ? { selected: chosen.id } : {}),
    addresses: savedPlaces(checkout).map((p) => ({
      id: p.id,
      label: p.name,
      postal_code: p.postalCode,
      city: p.city,
      country: "FR",
      default: p.id === DEFAULT_DELIVERY.placeId,
    })),
  };
}

// Where the first-order offer stands (ADR-020): its rule is the store's, read here, never set.
function offerOf(checkout: Checkout): View["welcome_offer"] {
  const percent = welcomeOfferFor().ratePercent;
  if (checkout.welcomeOffer)
    return {
      status: "applied",
      percent: checkout.welcomeOffer.ratePercent,
      gift: checkout.welcomeOffer.giftTitle,
    };
  if (!checkout.customerId) return { status: "account_only", percent };
  return {
    status:
      !checkout.orderId && isFirstOrderEligible(checkout.customerId) ? "available" : "not_eligible",
    percent,
  };
}

function optionLabel(delivery: Delivery): string {
  const method = METHODS.find((m) => m.id === delivery.method)!;
  return delivery.method === "pickup"
    ? `${method.label}: ${placeText(placeOf(delivery))}`
    : `${method.label} delivery`;
}
const optionId = (delivery: Delivery) =>
  delivery.method === "pickup" ? `pickup:${delivery.placeId}` : delivery.method;
const estimateOf = (delivery: Delivery) => METHODS.find((m) => m.id === delivery.method)!.timing;

/** What the store offers for this checkout, each priced by the store for the bag as it stands. */
export function optionsOf(checkout: Checkout): DeliveryOption[] {
  const home = (["standard", "express"] as const).map((method) =>
    withMethod(checkout.delivery ?? DEFAULT_DELIVERY, method),
  );
  const pickup = PICKUP_POINTS.map((p): Delivery => ({ method: "pickup", placeId: p.id }));
  return [...home, ...pickup].map((delivery) => ({
    id: optionId(delivery),
    label: optionLabel(delivery),
    requires_address: ships(delivery),
    amount: price(checkout.lines, delivery, checkout.welcomeOffer).fulfillment,
    estimate: estimateOf(delivery),
  }));
}

function optionsAnswer(checkout: Checkout): OptionsAnswer {
  return {
    checkout_id: checkout.id,
    revision: revisionOf(checkout),
    currency: CURRENCY,
    valid_until: checkout.expiresAt,
    ...(checkout.delivery ? { selected: optionId(checkout.delivery) } : {}),
    options: optionsOf(checkout),
  };
}

function maskedContact(checkout: Checkout): View["contact"] {
  const buyer = buyerOf(checkout);
  const contact: View["contact"] = {};
  if (buyer?.first_name) contact.first_name = maskName(buyer.first_name);
  if (buyer?.last_name) contact.last_name = maskName(buyer.last_name);
  if (buyer?.email) contact.email = maskEmail(buyer.email);
  if (buyer?.phone_number) contact.phone = maskPhone(buyer.phone_number);
  return contact;
}

const NEXT: Record<Step, NextAction["type"]> = {
  contact: "collect_contact",
  delivery: "choose_delivery",
  destination: "collect_destination",
  review: "confirm_total",
  payment: "wait_for_payment",
  done: "none",
};

/** The one answer of every step, in either channel. */
export function viewOf(checkout: Checkout, caller: Caller, at = Date.now()): View {
  const priced = checkoutPrice(checkout);
  const missing = missingOf(checkout);
  const order = checkout.orderId ? get<Order>("orders", checkout.orderId) : undefined;
  const held = payingNow(checkout, at);
  const link = held ? hostedLink(checkout, at) : undefined;
  const status: Status =
    checkout.phase === "canceled"
      ? "canceled"
      : order?.status === "authorised"
        ? "payment_confirmed"
        : checkout.phase !== "open" || (held && !link)
          ? "payment_pending"
          : link
            ? "action_required"
            : Date.parse(checkout.expiresAt) < at
              ? "expired"
              : "unpaid";
  const step: Step =
    status === "payment_confirmed" || status === "canceled" || status === "expired"
      ? "done"
      : status !== "unpaid"
        ? "payment"
        : missing.some((m) => m.startsWith("contact."))
          ? "contact"
          : missing.includes("delivery_option")
            ? "delivery"
            : missing.includes("destination")
              ? "destination"
              : "review";
  const next: NextAction = link
    ? { type: "open_payment_page", url: link.url, expires_at: link.expiresAt }
    : held
      ? { type: "wait_for_payment", expires_at: held.until }
      : { type: NEXT[step] };
  const delivery = checkout.delivery;
  const place = ships(delivery) ? placeChosen(checkout) : undefined;
  return {
    checkout_id: checkout.id,
    revision: revisionOf(checkout),
    status,
    step,
    mode: checkout.intent ?? (checkout.customerId ? "account" : "guest"),
    signed_in: Boolean(accountOf(caller)),
    missing: status === "unpaid" ? missing : [],
    contact: maskedContact(checkout),
    // The town only: the street and the recipient stay with the store.
    ...(checkout.shipTo && ships(delivery)
      ? {
          destination: {
            postal_code: checkout.shipTo.postalCode,
            city: checkout.shipTo.city,
            country: checkout.shipTo.country,
          },
        }
      : place
        ? {
            destination: {
              postal_code: place.postalCode,
              city: place.city,
              country: "FR",
              address_id: place.id,
              label: place.name,
            },
          }
        : {}),
    ...(checkout.customerId && status === "unpaid"
      ? { saved_addresses: savedPlaces(checkout).length }
      : {}),
    welcome_offer: offerOf(checkout),
    ...(delivery
      ? {
          delivery: {
            option_id: optionId(delivery),
            label: optionLabel(delivery),
            amount: priced.fulfillment,
            estimate: estimateOf(delivery),
          },
        }
      : {}),
    items: priced.items.map(({ line, variant, amount }) => ({
      variant_id: variant.id,
      title: variant.title,
      quantity: line.quantity,
      unit_amount: variant.price,
      amount,
    })),
    totals: {
      currency: CURRENCY,
      subtotal: priced.subtotal,
      discount: priced.discount,
      delivery: priced.fulfillment,
      total: priced.total,
    },
    next_action: next,
    ...(order?.status === "authorised" ? { order: { id: order.id, status: "authorised" } } : {}),
    expires_at: checkout.expiresAt,
  };
}

// An account's checkout answers that account's proof and nothing else, the status included: its
// id alone opens nothing. A guest's draft is reached by its id, an unguessable handle.
function load(caller: Caller, id: unknown): Checkout {
  if (typeof id !== "string" || !id)
    throw refuse(400, "invalid_request", "checkout_id is required");
  let checkout: Checkout;
  try {
    checkout = loadCheckout(id, caller.via === "mcp" ? caller.auth : "browser");
  } catch {
    throw refuse(404, "not_found", "Checkout not found");
  }
  const account = accountOf(caller);
  if (checkout.customerId && checkout.customerId !== account)
    throw account
      ? refuse(404, "not_found", "Checkout not found")
      : refuse(401, "sign_in_required", "This checkout belongs to an account: sign in to go on");
  return checkout;
}

// Open, in time, and held by no payment: what a step may still change.
function editable(checkout: Checkout, at = Date.now()): void {
  if (checkout.phase === "complete_in_progress" || payingNow(checkout, at))
    throw refuse(409, "payment_pending", "A payment for this checkout is under way", { checkout });
  if (checkout.phase !== "open")
    throw refuse(409, "checkout_not_editable", `This checkout is ${checkout.phase}`, { checkout });
  if (Date.parse(checkout.expiresAt) < at)
    throw refuse(409, "checkout_expired", "This checkout expired: begin a new one", { checkout });
}

function sameRevision(checkout: Checkout, revision: unknown): void {
  if (revision !== revisionOf(checkout))
    throw refuse(
      409,
      "stale_revision",
      "This checkout changed since that revision: read it again, then decide",
      { checkout },
    );
}

function only(input: Record<string, unknown>, keys: readonly string[]): void {
  const unknown = Object.keys(input).find((k) => !keys.includes(k));
  if (unknown !== undefined)
    throw refuse(400, "invalid_request", `Unknown field; this step takes ${keys.join(", ")}`);
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function modeOf(input: unknown): Mode | undefined {
  if (input === undefined) return undefined;
  if (input === "guest" || input === "account") return input;
  throw refuse(400, "invalid_request", "mode is guest or account");
}

// The lines a new checkout starts from: a cart of the caller's, or lines sent with the call.
function linesFrom(caller: Caller, input: Record<string, unknown>) {
  if (typeof input.cart_id === "string") {
    try {
      return loadCart(input.cart_id, caller.via === "mcp" ? caller.auth : undefined).lines;
    } catch {
      throw refuse(404, "not_found", "Cart not found");
    }
  }
  return input.line_items === undefined ? [] : parseLines(input.line_items);
}

const asItems = (lines: { variantId: string; quantity: number }[]) =>
  lines.map((l) => ({ item: { id: l.variantId }, quantity: l.quantity }));

function begin(caller: Caller, input: Record<string, unknown>): Checkout {
  only(input, ["mode", "checkout_id", "cart_id", "line_items"]);
  const asked = modeOf(input.mode);
  const account = accountOf(caller);
  const existing = input.checkout_id === undefined ? undefined : load(caller, input.checkout_id);
  // Asked once: the shopper's word, else what the checkout already holds, else a proven sign-in.
  // Never an email or a phone.
  const intent: Mode | undefined = existing?.customerId
    ? "account"
    : (asked ?? existing?.intent ?? (account ? "account" : undefined));
  if (!intent)
    throw refuse(
      409,
      "checkout_mode_required",
      "Ask the shopper once: sign in, create an account, or continue as a guest. Then make the call for their choice.",
      {
        choices: ["sign_in", "sign_up", "guest"],
        actions: [
          { choice: "sign_in", tool: "start_sign_in" },
          { choice: "sign_up", tool: "start_sign_up" },
          { choice: "guest", tool: "begin_checkout", arguments: { mode: "guest" } },
        ],
      },
    );
  // No checkout is shown with it: a guest's draft or a finished order is not part of a call that
  // asks for an account's checkout.
  if (intent === "account" && !account)
    throw refuse(
      401,
      "sign_in_required",
      "Sign in to check out with an account: call start_sign_in, then begin_checkout again. A guest checkout needs none: mode guest.",
    );
  const customer = intent === "account" ? customerById(account) : undefined;
  if (intent === "account" && !customer) throw refuse(404, "not_found", "Account not found");
  const lines = linesFrom(caller, input);
  if (existing) {
    const open =
      existing.phase === "open" &&
      !payingNow(existing) &&
      Date.parse(existing.expiresAt) >= Date.now();
    if (!open) return existing;
    // A guest's draft the shopper now wants on their account becomes that account's.
    const owned = customer && !existing.customerId ? claimCheckout(existing, customer) : existing;
    const moved =
      lines.length > 0 &&
      !same(
        lines.map((l) => [l.variantId, l.quantity]),
        owned.lines.map((l) => [l.variantId, l.quantity]),
      );
    // Lines sent again are the bag as it is now: the order may take every one of them.
    const resent = lines.length > 0 && owned.bagUnits !== undefined;
    if (!moved && owned.intent === intent && !resent) return owned;
    return saveCheckout({
      ...owned,
      intent,
      lines: moved ? parseLines(asItems(lines), owned.lines) : owned.lines,
      bagUnits: lines.length > 0 ? undefined : owned.bagUnits,
      lastMessage: undefined,
    });
  }
  if (!lines.length)
    throw refuse(400, "empty_checkout", "The bag is empty: add a piece before the checkout");
  const created =
    caller.via === "mcp"
      ? createCheckout({ line_items: asItems(lines) }, customer ? caller.auth : undefined)
      : createCheckout({ line_items: asItems(lines) }, undefined, { customer });
  // The cart it came from is kept: its order takes its lines out of that cart (ADR-033).
  const cartId =
    caller.via === "mcp" && typeof input.cart_id === "string" ? input.cart_id : undefined;
  return saveCheckout({ ...created, intent, ...(cartId ? { cartId } : {}) });
}

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function contact(caller: Caller, input: Record<string, unknown>): Checkout {
  only(input, ["checkout_id", "revision", ...CONTACT]);
  const checkout = load(caller, input.checkout_id);
  const sent = CONTACT.filter((field) => input[field] !== undefined);
  if (!sent.length)
    throw refuse(400, "invalid_request", `Send at least one of ${CONTACT.join(", ")}`);
  const account = checkout.customerId ? customerById(checkout.customerId) : undefined;
  const problems: FieldProblem[] = [];
  // On a checkout no account holds, an email starts the contact again: a name and a phone typed
  // under another one are someone else's and do not stay under it (F6), as setAccountEmail. The
  // same email starts it again too, so the answer never tells a right guess from a wrong one (F33).
  const next: Buyer = !account && input.email !== undefined ? {} : { ...checkout.buyer };
  for (const field of sent) {
    const value = input[field];
    const typed = typeof value === "string" ? value.trim() : "";
    const bad = (problem: FieldProblem["problem"]) => problems.push({ field, problem });
    if (typeof value !== "string") bad("invalid");
    else if (!typed) bad("required");
    else if (field === "email") {
      if (typed.length > 254) bad("too_long");
      else if (!EMAIL.test(typed)) bad("invalid");
      // An account's email is the account's: it is not changed from a conversation.
      else if (account && typed.toLowerCase() !== account.email.trim().toLowerCase()) bad("fixed");
      else if (!account) next.email = typed;
    } else if (field === "phone") {
      const phone = phoneOf(typed);
      if (phone) next.phone_number = phone;
      else bad(typed.length > 32 ? "too_long" : "invalid");
    } else {
      const name = nameOf(typed);
      if (name) next[field] = name;
      else bad(typed.length > 60 ? "too_long" : "invalid");
    }
  }
  // The field and the problem, never the value: it must not come back through a refusal.
  if (problems.length)
    throw refuse(400, "invalid_contact", "Some contact fields were refused", {
      fields: problems,
      checkout,
    });
  // Checked first, and saved even when nothing changes: any holder of the id reads the current
  // revision, so a right guess of a name, email or phone must answer as a wrong one does, with a
  // new revision (F33). A retry after a lost answer reads the checkout again.
  editable(checkout);
  sameRevision(checkout, input.revision);
  return saveCheckout({
    ...checkout,
    buyer: next,
    edits: (checkout.edits ?? 0) + 1,
    lastMessage: undefined,
  });
}

const ADDRESS = ["name", "street", "postal_code", "city", "country"] as const;

// A saved place, by its id: an account's checkout only, and one of the places the store lists.
function savedDestination(checkout: Checkout, input: Record<string, unknown>): Checkout {
  const place = savedPlaces(checkout).find((p) => p.id === input.address_id);
  if (!place)
    throw refuse(
      400,
      "invalid_destination",
      "That saved address is not one of this checkout's: call list_saved_addresses, or send the address",
      { fields: [{ field: "address_id", problem: "invalid" }], checkout },
    );
  const delivery =
    checkout.delivery && ships(checkout.delivery)
      ? { ...checkout.delivery, placeId: place.id }
      : checkout.delivery;
  if (placeChosen(checkout)?.id === place.id && same(delivery, checkout.delivery)) return checkout;
  editable(checkout);
  sameRevision(checkout, input.revision);
  return saveCheckout({
    ...checkout,
    delivery,
    shipTo: undefined,
    shipToEmail: undefined,
    shipToPlace: place.id,
    lastMessage: undefined,
  });
}

function destination(caller: Caller, input: Record<string, unknown>): Checkout {
  only(input, ["checkout_id", "revision", "address", "address_id"]);
  const checkout = load(caller, input.checkout_id);
  if ((input.address === undefined) === (input.address_id === undefined))
    throw refuse(400, "invalid_request", "Send address or address_id, one of the two");
  if (input.address_id !== undefined) return savedDestination(checkout, input);
  const sent = isRecord(input.address) ? input.address : undefined;
  if (!sent || Object.keys(sent).some((k) => !(ADDRESS as readonly string[]).includes(k)))
    throw refuse(400, "invalid_request", `address takes ${ADDRESS.join(", ")}`);
  const country = typeof sent.country === "string" ? sent.country.trim().toUpperCase() : "";
  const address = {
    name: lineOf(sent.name, 60),
    street: lineOf(sent.street, 100),
    postalCode: postalOf(sent.postal_code, country),
    city: lineOf(sent.city, 60),
    country: /^[A-Z]{2}$/.test(country) ? country : undefined,
  };
  const problems: FieldProblem[] = ADDRESS.filter(
    (field) => !address[field === "postal_code" ? "postalCode" : field],
  ).map((field) => ({
    field: `address.${field}`,
    problem: sent[field] === undefined || sent[field] === "" ? "required" : "invalid",
  }));
  if (problems.length)
    throw refuse(400, "invalid_destination", "Some address fields were refused", {
      fields: problems,
      checkout,
    });
  if (!deliversTo(country))
    throw refuse(400, "unsupported_country", "Atelier Velune delivers in Europe only", {
      fields: [{ field: "address.country", problem: "invalid" }],
      checkout,
    });
  const shipTo = address as ShipTo;
  // Like a contact: checked first and always saved, so the answer never confirms a guessed street.
  editable(checkout);
  sameRevision(checkout, input.revision);
  return saveCheckout({
    ...checkout,
    edits: (checkout.edits ?? 0) + 1,
    shipTo,
    shipToEmail: emailKey(checkout.buyer?.email),
    shipToPlace: undefined,
    lastMessage: undefined,
  });
}

function select(caller: Caller, input: Record<string, unknown>): Checkout {
  only(input, ["checkout_id", "revision", "option_id"]);
  const checkout = load(caller, input.checkout_id);
  const id = typeof input.option_id === "string" ? input.option_id : "";
  // Revalidated against what the store offers now, never taken from the caller as it is.
  const current = checkout.delivery ?? DEFAULT_DELIVERY;
  const point = id.startsWith("pickup:") ? id.slice("pickup:".length) : undefined;
  const chosen = placeChosen(checkout);
  const delivery: Delivery | undefined =
    id === "standard" || id === "express"
      ? { ...withMethod(current, id), ...(chosen ? { placeId: chosen.id } : {}) }
      : PICKUP_POINTS.some((p) => p.id === point)
        ? { method: "pickup", placeId: point as string }
        : undefined;
  if (!delivery || !optionsOf(checkout).some((o) => o.id === id))
    throw refuse(
      409,
      "delivery_option_unavailable",
      "That delivery option is not offered: call list_delivery_options and choose one of its ids",
      { checkout },
    );
  if (checkout.delivery && same(delivery, checkout.delivery)) return checkout;
  editable(checkout);
  sameRevision(checkout, input.revision);
  return saveCheckout({ ...checkout, delivery, lastMessage: undefined });
}

// The first-order offer, on the shopper's word (ADR-020, ADR-033): the store's rule decides, and
// it is checked again before the payment page (confirmWelcomeOffer).
function applyOffer(caller: Caller, input: Record<string, unknown>): Checkout {
  only(input, ["checkout_id", "revision"]);
  const checkout = load(caller, input.checkout_id);
  if (checkout.welcomeOffer) return checkout;
  if (!checkout.customerId)
    throw refuse(
      409,
      "welcome_offer_unavailable",
      "The welcome offer is for an account's first order: it is not included in a guest checkout",
      { checkout },
    );
  editable(checkout);
  if (!isFirstOrderEligible(checkout.customerId))
    throw refuse(
      409,
      "welcome_offer_unavailable",
      "The welcome offer is for a first order, and this account already has one: it is not included",
      { checkout },
    );
  sameRevision(checkout, input.revision);
  return saveCheckout({ ...checkout, welcomeOffer: welcomeOfferFor(), lastMessage: undefined });
}

async function prepare(caller: Caller, input: Record<string, unknown>): Promise<Checkout> {
  only(input, ["checkout_id", "revision", "confirmed_total"]);
  const checkout = load(caller, input.checkout_id);
  // Asked again while its page still waits: the same page, never a second one.
  if (hostedLink(checkout)) return checkout;
  editable(checkout);
  sameRevision(checkout, input.revision);
  const missing = missingOf(checkout);
  if (missing.includes("items"))
    throw refuse(409, "empty_checkout", "The bag is empty", { checkout });
  if (missing.some((m) => m.startsWith("contact.")))
    throw refuse(409, "missing_contact", "The contact is not whole yet", {
      fields: missing
        .filter((m) => m.startsWith("contact."))
        .map((m) => ({ field: m.slice("contact.".length), problem: "required" })),
      checkout,
    });
  if (missing.includes("delivery_option"))
    throw refuse(409, "delivery_option_unavailable", "No delivery option is chosen yet", {
      checkout,
    });
  if (missing.includes("destination"))
    throw refuse(409, "invalid_destination", "That delivery needs an address", {
      fields: [{ field: "address", problem: "required" }],
      checkout,
    });
  if (!paymentsConfigured())
    throw refuse(503, "payments_unavailable", "Payments are not configured on this store", {
      checkout,
    });
  // The shopper confirmed a total: any other one goes back to them first.
  if (input.confirmed_total !== checkoutPrice(checkout).total)
    throw refuse(
      409,
      "total_changed",
      "The total is not the one confirmed: tell the shopper the new total, then prepare again",
      { checkout },
    );
  try {
    return await prepareHostedPayment(checkout);
  } catch (error) {
    // The offer was taken back (the account ordered since): the caller reached this checkout,
    // so the new total goes back with the refusal, before any page is made.
    if (error instanceof CommerceError && error.msg.code === "welcome_offer_ineligible")
      throw refuse(
        409,
        "total_changed",
        "The welcome offer no longer applies: this account has an order now. Tell the shopper the new total, then prepare again",
        { checkout },
      );
    throw error;
  }
}

/**
 * What an order took, for the browser that holds the bag its checkout was made from (ADR-033):
 * the order's own lines, never the checkout's as they stand now. The same proof as a step: an
 * account's checkout answers that account's session, and anyone else learns nothing of it.
 */
export function outcomeOf(
  caller: Caller,
  id: string,
  at = Date.now(),
):
  | { state: "paid"; lines: { variantId: string; quantity: number }[] }
  | { state: "open" | "gone" | "unknown" } {
  let checkout: Checkout;
  try {
    checkout = load(caller, id);
  } catch (error) {
    return { state: error instanceof StepRefusal && error.status === 401 ? "unknown" : "gone" };
  }
  const order = checkout.orderId ? get<Order>("orders", checkout.orderId) : undefined;
  if (order?.status === "authorised")
    return {
      state: "paid",
      lines: order.lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity })),
    };
  const ended =
    checkout.phase === "canceled" ||
    (checkout.phase === "open" && !payingNow(checkout, at) && Date.parse(checkout.expiresAt) < at);
  return { state: ended ? "gone" : "open" };
}

const STEPS: Record<
  string,
  (caller: Caller, input: Record<string, unknown>) => Checkout | Promise<Checkout>
> = {
  begin_checkout: begin,
  set_checkout_contact: contact,
  set_checkout_destination: destination,
  list_delivery_options: (caller, input) => {
    only(input, ["checkout_id"]);
    return load(caller, input.checkout_id);
  },
  list_saved_addresses: (caller, input) => {
    only(input, ["checkout_id"]);
    return load(caller, input.checkout_id);
  },
  select_delivery_option: select,
  apply_welcome_offer: applyOffer,
  prepare_payment: prepare,
  get_checkout_status: (caller, input) => {
    only(input, ["checkout_id"]);
    return load(caller, input.checkout_id);
  },
};

export const isStep = (name: string): boolean => Object.hasOwn(STEPS, name);

// The store's own refusals, in this contract's words.
const CODES: Record<string, ErrorCode> = {
  payment_in_progress: "payment_pending",
  checkout_expired: "checkout_expired",
  checkout_not_editable: "checkout_not_editable",
  checkout_not_payable: "checkout_not_editable",
  missing_buyer_details: "missing_contact",
  missing_buyer_email: "missing_contact",
  not_found: "not_found",
  payments_unavailable: "payments_unavailable",
  welcome_offer_ineligible: "total_changed",
};

/** Runs one step for a caller and answers as either channel sends it. */
export async function runStep(
  caller: Caller,
  name: string,
  input: Record<string, unknown>,
): Promise<{ status: number; body: StepAnswer }> {
  const current = (checkout: Checkout | undefined) => {
    const fresh = checkout ? (get<Checkout>("checkouts", checkout.id) ?? checkout) : undefined;
    return fresh ? { checkout: viewOf(fresh, caller) } : {};
  };
  let status = 200;
  let body: StepAnswer;
  let ref: string | null = typeof input.checkout_id === "string" ? input.checkout_id : null;
  try {
    const run = STEPS[name];
    if (!run) throw refuse(400, "invalid_request", "Unknown step");
    const checkout = await run(caller, input);
    ref = checkout.id;
    body =
      name === "list_delivery_options"
        ? optionsAnswer(checkout)
        : name === "list_saved_addresses"
          ? addressesAnswer(checkout)
          : { checkout: viewOf(checkout, caller) };
  } catch (error) {
    if (error instanceof StepRefusal) {
      status = error.status;
      const { fields, choices, actions, checkout } = error.extra;
      body = {
        error: {
          code: error.code,
          message: error.message,
          ...(fields ? { fields } : {}),
          ...(choices ? { choices } : {}),
          ...(actions ? { actions } : {}),
        },
        ...current(checkout),
      };
    } else if (error instanceof CommerceError) {
      status = error.status;
      const known = ref ? get<Checkout>("checkouts", ref) : undefined;
      // Only a checkout this caller already reached is shown back.
      const reached = known && !known.customerId ? known : undefined;
      body = {
        error: {
          code: CODES[error.msg.code] ?? "invalid_request",
          message: error.msg.content,
        },
        ...current(reached),
      };
    } else throw error;
  }
  // The field names a call set, never their values: a trace holds no contact and no address.
  trace({
    channel: caller.via === "mcp" ? "agent" : "web",
    actor: caller.via === "mcp" ? "agent" : "shopper",
    method: "STEP",
    path: name,
    status,
    ref,
    detail: {
      fields: Object.keys(input).filter((k) => k !== "checkout_id" && k !== "revision"),
      ...("error" in body
        ? { refused: body.error.code }
        : "checkout" in body
          ? { step: body.checkout.step }
          : "options" in body
            ? { options: body.options.length }
            : { addresses: body.addresses.length }),
    },
  });
  return { status, body };
}
