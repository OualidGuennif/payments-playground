// Spec: knowledge/components/platform-package.md
// One shopperReference per visitor session (ADR-026).
const encoder = new TextEncoder();

/**
 * The shopperReference of a visitor session: a keyed digest of the session's id, so two sessions
 * never share one, nobody can ask for a reference by naming it, and neither Adyen nor the
 * inspector sees the id itself.
 */
export async function shopperReferenceFor(
  signingSecret: string,
  sessionId: string,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(signingSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, encoder.encode(`shopper-reference:${sessionId}`)),
  );
  // 128 bits of the digest: unguessable, and short enough to read in a request body.
  const hex = [...digest.subarray(0, 16)].map((byte) => byte.toString(16).padStart(2, "0"));
  return `shopper-${hex.join("")}`;
}
