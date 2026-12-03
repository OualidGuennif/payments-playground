// Spec: knowledge/components/agentic-storefront.md
// Whether a sign-in belongs to the connect step, and for which agent: read from where the
// shopper goes next, a path this site made, and from the pending request it names.
import { pendingRequest } from "@/server/oauth/oauth";

export type ConnectStep = { agent?: string };

const CONSENT = /^\/consent\/([A-Za-z0-9_-]{1,80})$/;
const DEVICE = /^\/device(\?|$)/;

export function connectStep(next: string): ConnectStep | undefined {
  const consent = CONSENT.exec(next);
  // An unknown or expired request still gets the quiet page; its name is simply not known.
  if (consent) return { agent: pendingRequest(consent[1] as string)?.clientName };
  return DEVICE.test(next) ? {} : undefined;
}
