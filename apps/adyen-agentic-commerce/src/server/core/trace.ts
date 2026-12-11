// Spec: knowledge/components/adyen-agentic-commerce.md
import { database } from "./db";

export type TraceEntry = {
  id: number;
  at: string;
  channel: string;
  actor: string;
  method: string;
  path: string;
  status: number;
  ref: string | null;
  detail: unknown;
};

const SECRET_KEYS =
  /^(authorization|access_token|refresh_token|code|code_verifier|client_assertion|token|storedPaymentMethodId|stored_payment_method_id|poppy-session|apiKey|sessionData|hmacSignature|additionalData|credential|cardNumber|cryptogram|tokenAuthenticationVerificationValue|mpiData|password|passwordHash)$/i;

// Every trace row passes through here so a secret can never reach the Back Office or the logs.
export function redact(value: unknown, depth = 0): unknown {
  if (depth > 8) return "[depth]";
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redact(v, depth + 1));
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    // A UCP message's code ("payment_refused") is public; any other "code" may be an OAuth code.
    const message = typeof record.content === "string" && typeof record.severity === "string";
    const out: Record<string, unknown> = {};
    // A caller's params may carry any number of keys: the first 50 tell the story (F1).
    for (const [key, v] of Object.entries(record).slice(0, 50)) {
      const secret = SECRET_KEYS.test(key) && !(message && key === "code");
      out[key] = secret ? "[redacted]" : redact(v, depth + 1);
    }
    return out;
  }
  if (typeof value === "string" && value.length > 400) return `${value.slice(0, 400)}…`;
  return value;
}

// Anyone may write a row (an MCP call, a forged webhook), so a row and the table are bounded: the
// data disk also holds the orders (F1, F5). The Back Office reads the newest rows.
export const TRACE_FIELD_MAX = 200;
export const TRACE_DETAIL_MAX = 4096;
export const TRACE_ROWS_MAX = 10_000;
const field = (value: string) =>
  value.length > TRACE_FIELD_MAX ? `${value.slice(0, TRACE_FIELD_MAX)}…` : value;

export function trace(entry: Omit<TraceEntry, "id" | "at">): void {
  const detail = JSON.stringify(redact(entry.detail)) ?? "null";
  const { lastInsertRowid } = database()
    .query(
      `insert into trace (at, channel, actor, method, path, status, ref, detail)
       values ($at, $channel, $actor, $method, $path, $status, $ref, $detail)`,
    )
    .run({
      at: new Date().toISOString(),
      channel: field(entry.channel),
      actor: field(entry.actor),
      method: field(entry.method),
      path: field(entry.path),
      status: entry.status,
      ref: entry.ref == null ? null : field(entry.ref),
      detail:
        detail.length > TRACE_DETAIL_MAX
          ? JSON.stringify({ truncated: true, bytes: detail.length })
          : detail,
    });
  database()
    .query("delete from trace where id <= $last")
    .run({ last: Number(lastInsertRowid) - TRACE_ROWS_MAX });
}

export function recentTrace(limit = 150, ref?: string): TraceEntry[] {
  const rows = ref
    ? database()
        .query<Record<string, unknown>, { n: number; r: string }>(
          "select * from trace where ref = $r order by id desc limit $n",
        )
        .all({ n: limit, r: ref })
    : database()
        .query<Record<string, unknown>, { n: number }>(
          "select * from trace order by id desc limit $n",
        )
        .all({ n: limit });
  return rows.map((row) => ({ ...(row as TraceEntry), detail: JSON.parse(String(row.detail)) }));
}
