// Spec: knowledge/components/adyen-agentic-commerce.md
/**
 * The Content-Security-Policy of every page and API answer (ADR-035). Adyen's recommended
 * configuration for Adyen Web names the script, style and font hosts and leaves frames, images,
 * connections and form posts open: the issuer's 3D Secure page, the wallets' sheets and the
 * redirects come from hosts nobody can list, which is what broke the first policy one host at a
 * time (ADR-005). Added to Adyen's list (ADR-035 says why for each): the app's own origin;
 * inline scripts and styles, since the pages are prerendered and carry no nonce; Apple's SDK and
 * its button's font, which Adyen Web loads for Apple Pay; the two sandbox Click to Pay SDKs the
 * card form loads; data: and blob: images; and three directives default-src does not cover.
 * `next dev` also evaluates code, which production never may.
 * The same text as `contentSecurityPolicy` in packages/platform/security.ts, which this app
 * builds without; that package's security.test.ts holds the two equal.
 */
export function contentSecurityPolicy(dev = process.env.NODE_ENV !== "production"): string {
  const scripts = [
    "'self'",
    "'unsafe-inline'",
    ...(dev ? ["'unsafe-eval'"] : []),
    "*.adyen.com",
    "pay.google.com",
    "*.payments-amazon.com",
    "*.paypal.com",
    "*.ratepay.com",
    "*.cash.app",
    "applepay.cdn-apple.com",
    "sandbox.src.mastercard.com",
    "sandbox-assets.secure.checkout.visa.com",
  ];
  return [
    "default-src 'self'",
    `script-src ${scripts.join(" ")}`,
    "style-src 'self' 'unsafe-inline' *.cash.app",
    "font-src 'self' cash-f.squarecdn.com applepay.cdn-apple.com",
    "frame-src *",
    "img-src * data: blob:",
    "connect-src *",
    "form-action *",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
}
