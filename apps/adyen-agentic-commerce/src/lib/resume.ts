// Spec: knowledge/components/webmcp.md
// Where a sign-in returns, after `safeNext` kept it on this site: a checkout that can no longer be
// paid (unknown, cancelled or expired) would strand the shopper on a dead page, so the bag
// instead. An agent's start_sign_in may name such a checkout long after it opened.
import { loadCheckout } from "@/server/commerce/commerce";

const CHECKOUT = /^\/checkout\/([^/?#]+)/;

export function resumeAfterSignIn(next: string, now = Date.now()): string {
  const id = CHECKOUT.exec(next)?.[1];
  if (!id) return next;
  try {
    const checkout = loadCheckout(decodeURIComponent(id), "browser");
    const dead =
      checkout.phase === "canceled" ||
      (checkout.phase === "open" && Date.parse(checkout.expiresAt) < now);
    return dead ? "/cart" : next;
  } catch {
    return "/cart";
  }
}
