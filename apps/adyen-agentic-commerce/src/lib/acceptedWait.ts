// Spec: knowledge/components/agentic-storefront.md
// What a page does with a read of its checkout after Adyen Web said a payment went through. The
// order is the webhook's (ADR-034), so the page reads until the store holds one, and stops when
// none can come: the checkout is canceled or closed to this visitor, the store let go of the
// payment with no order (a refusal its webhook told it, or a hold that ran out), or the hold's
// own time has passed.
type Read = { status?: string; order?: { id: string } } | null | undefined;

/** The store's 15-minute hold on a payment under way, and a minute for a last webhook. */
export const ACCEPTED_WAIT_MS = 16 * 60_000;

export const UNCONFIRMED =
  "The store has no confirmation of this payment. Look at your orders before you pay again.";

export type AfterAccepted =
  | { step: "order"; orderId: string }
  | { step: "reopened" }
  | { step: "stop" }
  | { step: "wait"; inMs: number };

/** A payment is under way only while the page still waits for its order: every other step frees
 * whoever held this checkout's wallets in place for it. */
export const stillPaying = (next: AfterAccepted): boolean => next.step === "wait";

export function afterAccepted(
  read: Read,
  httpError: number | undefined,
  waitedMs: number,
): AfterAccepted {
  if (read?.order?.id) return { step: "order", orderId: read.order.id };
  if (httpError === 401 || httpError === 403 || httpError === 404) return { step: "stop" };
  if (read?.status === "canceled") return { step: "stop" };
  if (read?.status && read.status !== "complete_in_progress" && read.status !== "completed")
    return { step: "reopened" };
  if (waitedMs >= ACCEPTED_WAIT_MS) return { step: "stop" };
  return { step: "wait", inMs: waitedMs < 60_000 ? 1_500 : 5_000 };
}
