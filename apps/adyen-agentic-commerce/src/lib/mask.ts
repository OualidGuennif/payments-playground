// Spec: knowledge/components/adyen-agentic-commerce.md
// Screens are shared in a demo, and a guest's checkout is read by whoever holds its link, so the
// Back Office and that view show an email as its first letter and domain only.
export function maskEmail(email: string | undefined | null): string {
  if (!email) return "unknown";
  const at = email.lastIndexOf("@");
  if (at < 1) return "•••";
  return `${email[0]}•••${email.slice(at)}`;
}

// The same shape the store accepts at sign-up and in buyer.email (any characters but space and @,
// a dot after the @), so a non-ASCII name or a numeric top-level domain is masked too. Wider than
// an email on purpose: a public page masks too much rather than too little.
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/g;

// Every email anywhere in a value, masked: a record or a trace detail may carry one in any field,
// so the Back Office masks its whole answer rather than the fields known today.
export function maskEmails<T>(value: T, depth = 0): T {
  if (typeof value === "string") return value.replace(EMAIL, (email) => maskEmail(email)) as T;
  if (!value || typeof value !== "object") return value;
  // Deeper than any record or redacted trace detail: drop it rather than pass it unread.
  if (depth > 12) return "[depth]" as T;
  if (Array.isArray(value)) return value.map((v) => maskEmails(v, depth + 1)) as T;
  const out: Record<string, unknown> = {};
  // Keys too: a trace detail keeps a caller's argument names, and one may be an email. A person's
  // name and phone are known by their field only, so those fields are masked wherever they sit.
  for (const [key, v] of Object.entries(value))
    out[maskEmails(key)] =
      typeof v === "string" && NAMES.has(key)
        ? maskName(v)
        : typeof v === "string" && PHONES.has(key)
          ? maskPhone(v)
          : key === "shipTo" && v && typeof v === "object" && !Array.isArray(v)
            ? maskShipTo(v as Record<string, unknown>, depth)
            : maskEmails(v, depth + 1);
  return out as T;
}

// A wallet's delivery address, on an order or its payment: the recipient as an initial and no
// street at all; the postal code and the city stay, as on the order's own page.
const maskShipTo = (shipTo: Record<string, unknown>, depth: number) => ({
  ...maskEmails(shipTo, depth + 1),
  name: typeof shipTo.name === "string" ? maskName(shipTo.name) : undefined,
  street: "•••",
});

const NAMES = new Set(["first_name", "last_name", "firstName", "lastName"]);
const PHONES = new Set(["phone_number", "phone", "telephoneNumber"]);

/** A name as its first letter only: enough to tell two orders apart on a shared screen. */
export const maskName = (name: string): string => {
  const first = [...name.trim()][0];
  return first ? `${first}•••` : "";
};

/** A phone as its last two digits only. */
export const maskPhone = (phone: string): string => {
  const digits = phone.replace(/\D/g, "");
  return digits ? `•••${digits.slice(-2)}` : "";
};
