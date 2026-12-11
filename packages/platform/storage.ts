// Spec: knowledge/components/platform-package.md
import { Database, type SQLQueryBindings } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { SCHEMA_SQL } from "./migrations.ts";
import { sanitize } from "./sanitize.ts";
import type {
  Amount,
  AppId,
  AttemptAggregate,
  AttemptState,
  JsonValue,
  ModificationEvent,
  ModificationKind,
  ModificationRequest,
  OrderAggregate,
  OrderState,
  PaymentSessionAggregate,
  SessionState,
  TimelineEntry,
} from "./types.ts";
import { isModificationEvent } from "./modifications.ts";

type Bindings = SQLQueryBindings[];

interface OrderRow {
  id: string;
  app_id: AppId;
  reference: string;
  flow: string;
  state: OrderState;
  amount_value: number;
  currency: string;
  paid_value: number;
  expires_at: string | null;
  payment_link_id: string | null;
  created_at: string;
  updated_at: string;
}

interface SessionRow {
  id: string;
  order_id: string;
  kind: string;
  adyen_session_id: string | null;
  state: SessionState;
  expires_at: string | null;
  created_at: string;
}

interface AttemptRow {
  id: string;
  order_id: string;
  state: AttemptState;
  payment_method: string | null;
  psp_reference: string | null;
  amount_value: number;
  currency: string;
  refusal_reason: string | null;
  created_at: string;
  updated_at: string;
}

function json(value: unknown): string {
  return JSON.stringify(sanitize(value));
}

function parseJson(value: string): JsonValue {
  try {
    return JSON.parse(value) as JsonValue;
  } catch {
    return { parseError: true };
  }
}

function mapAction(row: {
  id: string;
  action: string;
  state: string;
  idempotency_key: string;
  payload: string;
  created_at: string;
}): ModificationRequest {
  const payload = parseJson(row.payload) as Record<string, unknown>;
  const amount = (payload.amount ?? {}) as Record<string, unknown>;
  return {
    id: row.id,
    kind: row.action as ModificationKind,
    state:
      row.state === "rejected" ? "rejected" : row.state === "requested" ? "requested" : "received",
    value: typeof amount.value === "number" ? amount.value : undefined,
    currency: typeof amount.currency === "string" ? amount.currency : undefined,
    pspReference: typeof payload.pspReference === "string" ? payload.pspReference : undefined,
    reason: typeof payload.reason === "string" ? payload.reason : undefined,
    idempotencyKey: row.idempotency_key,
    createdAt: row.created_at,
  };
}

function mapOrder(row: OrderRow): OrderAggregate {
  return {
    id: row.id,
    reference: row.reference,
    appId: row.app_id,
    flow: row.flow,
    state: row.state,
    amount: { value: row.amount_value, currency: row.currency },
    paidValue: row.paid_value,
    ...(row.expires_at ? { expiresAt: row.expires_at } : {}),
    ...(row.payment_link_id ? { paymentLinkId: row.payment_link_id } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapAttempt(row: AttemptRow): AttemptAggregate {
  return {
    id: row.id,
    orderId: row.order_id,
    state: row.state,
    ...(row.payment_method ? { paymentMethod: row.payment_method } : {}),
    ...(row.psp_reference ? { pspReference: row.psp_reference } : {}),
    amount: { value: row.amount_value, currency: row.currency },
    ...(row.refusal_reason ? { refusalReason: row.refusal_reason } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// Back Office paginates 10 orders/page and shows at most 7 pages, so there is
// never a reason to retain more than that per app, purge the rest on write
// so the TEST database doesn't grow unbounded across repeated demo runs.
const MAX_RETAINED_ORDERS_PER_APP = 70;

// Webhook items one stored profile may have waiting for its browser key (ADR-024).
const MAX_AWAITING_WEBHOOKS_PER_PROFILE = 200;

// Rows any visitor's requests add, the newest kept per table: the 1 GB data disk also holds the
// orders (F13, F15). Far more than the retained orders' timelines need. Signed webhooks are
// Adyen's alone and the ledger reads them, so only unsigned ones are trimmed.
export const MAX_LOG_ROWS = 5000;
// Enough for a flow's calls and events; 70 orders × 50 rows keeps the exempt rows few and small.
export const MAX_LOG_ROWS_PER_ORDER = 50;
type LogTable = "api_calls" | "frontend_callbacks" | "audit_log";

export class Repository {
  readonly database: Database;

  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.database = new Database(path);
    this.database.exec(SCHEMA_SQL);
  }

  close(): void {
    this.database.close();
  }

  createOrder(input: {
    appId: AppId;
    flow: string;
    amount: Amount;
    reference?: string;
    expiresAt?: string;
    paymentLinkId?: string;
    metadata?: unknown;
  }): OrderAggregate {
    const id = crypto.randomUUID();
    const reference = input.reference ?? `${input.appId}-${Date.now()}-${id.slice(0, 8)}`;
    const now = new Date().toISOString();
    this.database
      .prepare(
        `INSERT INTO orders
       (id, app_id, reference, flow, state, amount_value, currency, paid_value,
        expires_at, payment_link_id, metadata, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'open', ?, ?, 0, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.appId,
        reference,
        input.flow,
        input.amount.value,
        input.amount.currency,
        input.expiresAt ?? null,
        input.paymentLinkId ?? null,
        json(input.metadata ?? {}),
        now,
        now,
      );
    this.purgeOldOrders(input.appId);
    return this.getOrder(id)!;
  }

  private purgeOldOrders(appId: AppId, keep = MAX_RETAINED_ORDERS_PER_APP): void {
    this.database
      .prepare(
        `DELETE FROM orders WHERE app_id = ? AND id NOT IN (
         SELECT id FROM orders WHERE app_id = ? ORDER BY updated_at DESC LIMIT ?
       )`,
      )
      .run(appId, appId, keep);
  }

  /**
   * A retained order's rows stay, its newest MAX_LOG_ROWS_PER_ORDER: a flood under other ids never
   * erases the timeline of an order its visitor still has. Every other row keeps the newest
   * MAX_LOG_ROWS of the table.
   */
  private trim(table: LogTable, correlationId: string): void {
    this.database
      .prepare(
        `DELETE FROM ${table}
         WHERE correlation_id NOT IN (SELECT id FROM orders)
           AND rowid <= (SELECT max(rowid) FROM ${table}) - ?`,
      )
      .run(MAX_LOG_ROWS);
    this.database
      .prepare(
        `DELETE FROM ${table} WHERE correlation_id = ? AND correlation_id IN (SELECT id FROM orders)
           AND rowid NOT IN (
           SELECT rowid FROM ${table} WHERE correlation_id = ? ORDER BY rowid DESC LIMIT ?
         )`,
      )
      .run(correlationId, correlationId, MAX_LOG_ROWS_PER_ORDER);
  }

  getOrder(id: string): OrderAggregate | undefined {
    const row = this.database
      .prepare<OrderRow, Bindings>("SELECT * FROM orders WHERE id = ?")
      .get(id);
    return row ? mapOrder(row) : undefined;
  }

  getOrderByReference(reference: string): OrderAggregate | undefined {
    const row = this.database
      .prepare<OrderRow, Bindings>("SELECT * FROM orders WHERE reference = ?")
      .get(reference);
    return row ? mapOrder(row) : undefined;
  }

  findOrderByPaymentLinkId(linkId: string): OrderAggregate | undefined {
    const row = this.database
      .prepare<OrderRow, Bindings>("SELECT * FROM orders WHERE payment_link_id = ?")
      .get(linkId);
    return row ? mapOrder(row) : undefined;
  }

  /** A modification webhook names its payment only through originalReference. */
  findOrderByPspReference(pspReference: string): OrderAggregate | undefined {
    const row = this.database
      .prepare<OrderRow, Bindings>(
        `SELECT orders.* FROM orders JOIN attempts ON attempts.order_id = orders.id
       WHERE attempts.psp_reference = ? LIMIT 1`,
      )
      .get(pspReference);
    return row ? mapOrder(row) : undefined;
  }

  listOrders(appId: AppId, limit = 100): OrderAggregate[] {
    return this.database
      .prepare<OrderRow, Bindings>(
        "SELECT * FROM orders WHERE app_id = ? ORDER BY updated_at DESC LIMIT ?",
      )
      .all(appId, limit)
      .map(mapOrder);
  }

  updateOrder(
    id: string,
    values: {
      state?: OrderState;
      paidValue?: number;
      paymentLinkId?: string;
      expiresAt?: string;
    },
  ): OrderAggregate {
    const order = this.getOrder(id);
    if (!order) throw new Error("Order not found.");
    this.database
      .prepare(
        `UPDATE orders SET state = ?, paid_value = ?, payment_link_id = ?,
       expires_at = ?, updated_at = ? WHERE id = ?`,
      )
      .run(
        values.state ?? order.state,
        values.paidValue ?? order.paidValue,
        values.paymentLinkId ?? order.paymentLinkId ?? null,
        values.expiresAt ?? order.expiresAt ?? null,
        new Date().toISOString(),
        id,
      );
    return this.getOrder(id)!;
  }

  createSession(input: {
    orderId: string;
    kind: string;
    adyenSessionId?: string;
    state?: string;
    expiresAt?: string;
  }): string {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.database
      .prepare(
        `INSERT INTO payment_sessions
       (id, order_id, kind, adyen_session_id, state, expires_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.orderId,
        input.kind,
        input.adyenSessionId ?? null,
        input.state ?? "created",
        input.expiresAt ?? null,
        now,
        now,
      );
    return id;
  }

  /** The order's newest session, the one in use; a renewal adds a newer one. */
  latestSession(orderId: string): PaymentSessionAggregate | undefined {
    const row = this.database
      .prepare<SessionRow, Bindings>(
        `SELECT * FROM payment_sessions WHERE order_id = ?
         ORDER BY created_at DESC, rowid DESC LIMIT 1`,
      )
      .get(orderId);
    if (!row) return undefined;
    return {
      id: row.id,
      orderId: row.order_id,
      kind: row.kind,
      ...(row.adyen_session_id ? { adyenSessionId: row.adyen_session_id } : {}),
      state: row.state,
      ...(row.expires_at ? { expiresAt: row.expires_at } : {}),
      createdAt: row.created_at,
    };
  }

  /**
   * Moves a session to `to` only while it is still `from`. Two renewals racing for the same
   * session both read it, but only one of them gets this change.
   */
  claimSession(id: string, from: SessionState, to: SessionState): boolean {
    const { changes } = this.database
      .prepare("UPDATE payment_sessions SET state = ?, updated_at = ? WHERE id = ? AND state = ?")
      .run(to, new Date().toISOString(), id, from);
    return changes === 1;
  }

  /**
   * The refusals Adyen itself reported for one session: HMAC-valid AUTHORISATION webhooks with
   * success false that name it in additionalData.checkoutSessionId, once per PSP reference.
   */
  sessionRefusals(orderId: string, adyenSessionId: string): number {
    // Only the session's own order counts: the HMAC does not cover additionalData, so an item a
    // visitor signed for their own order could name anyone's session (F41). An item is filed
    // under an order only once that order's profile key verified it.
    const row = this.database
      .prepare<{ refusals: number }, Bindings>(
        `SELECT COUNT(DISTINCT psp_reference) AS refusals FROM webhooks
         WHERE event_type = 'AUTHORISATION' AND hmac_valid = 1 AND correlation_id = ?
           AND lower(CAST(json_extract(payload, '$.success') AS TEXT)) IN ('false', '0')
           AND json_extract(payload, '$.additionalData.checkoutSessionId') = ?`,
      )
      .get(orderId, adyenSessionId);
    return row?.refusals ?? 0;
  }

  /** The metadata an order was created with (the profile it was made under, for one). */
  orderMetadata(id: string): Record<string, unknown> {
    const row = this.database
      .prepare<{ metadata: string }, Bindings>("SELECT metadata FROM orders WHERE id = ?")
      .get(id);
    if (!row) return {};
    const parsed: unknown = JSON.parse(row.metadata);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  }

  createAttempt(input: {
    orderId: string;
    amount: Amount;
    state?: AttemptState;
    paymentMethod?: string;
    pspReference?: string;
    refusalReason?: string;
    metadata?: unknown;
  }): AttemptAggregate {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.database
      .prepare(
        `INSERT INTO attempts
       (id, order_id, state, payment_method, psp_reference, amount_value, currency,
        refusal_reason, metadata, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.orderId,
        input.state ?? "created",
        input.paymentMethod ?? null,
        input.pspReference ?? null,
        input.amount.value,
        input.amount.currency,
        input.refusalReason ?? null,
        json(input.metadata ?? {}),
        now,
        now,
      );
    return mapAttempt(
      this.database.prepare<AttemptRow, Bindings>("SELECT * FROM attempts WHERE id = ?").get(id)!,
    );
  }

  updateAttempt(
    id: string,
    values: {
      state?: AttemptState;
      paymentMethod?: string;
      pspReference?: string;
      refusalReason?: string;
    },
  ): AttemptAggregate {
    const existing = this.database
      .prepare<AttemptRow, Bindings>("SELECT * FROM attempts WHERE id = ?")
      .get(id);
    if (!existing) throw new Error("Attempt not found.");
    this.database
      .prepare(
        `UPDATE attempts SET state = ?, payment_method = ?, psp_reference = ?,
       refusal_reason = ?, updated_at = ? WHERE id = ?`,
      )
      .run(
        values.state ?? existing.state,
        values.paymentMethod ?? existing.payment_method,
        values.pspReference ?? existing.psp_reference,
        values.refusalReason ?? existing.refusal_reason,
        new Date().toISOString(),
        id,
      );
    return mapAttempt(
      this.database.prepare<AttemptRow, Bindings>("SELECT * FROM attempts WHERE id = ?").get(id)!,
    );
  }

  listAttempts(orderId: string): AttemptAggregate[] {
    return this.database
      .prepare<AttemptRow, Bindings>(
        "SELECT * FROM attempts WHERE order_id = ? ORDER BY created_at",
      )
      .all(orderId)
      .map(mapAttempt);
  }

  recordPaymentPart(input: {
    orderId: string;
    attemptId?: string;
    pspReference?: string;
    amount: Amount;
    state: string;
  }): string {
    // The /payments response and the AUTHORISATION webhook both report the
    // same authorisation; one PSP reference is one part, whichever lands first.
    if (input.pspReference) {
      const existing = this.database
        .prepare<{ id: string }, Bindings>(
          `SELECT id FROM payment_parts
         WHERE order_id = ? AND psp_reference = ? AND state = ?`,
        )
        .get(input.orderId, input.pspReference, input.state);
      if (existing) return existing.id;
    }
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.database
      .prepare(
        `INSERT INTO payment_parts
       (id, order_id, attempt_id, psp_reference, amount_value, currency, state,
        created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.orderId,
        input.attemptId ?? null,
        input.pspReference ?? null,
        input.amount.value,
        input.amount.currency,
        input.state,
        now,
        now,
      );
    return id;
  }

  recordApiCall(input: {
    appId: AppId;
    correlationId: string;
    name: string;
    method: string;
    endpoint: string;
    status: number;
    durationMs: number;
    request: unknown;
    response: unknown;
    error?: string;
  }): string {
    const id = crypto.randomUUID();
    this.database
      .prepare(
        `INSERT INTO api_calls
       (id, app_id, correlation_id, name, method, endpoint, status, duration_ms,
        request_payload, response_payload, error, occurred_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.appId,
        input.correlationId,
        input.name,
        input.method,
        input.endpoint,
        input.status,
        input.durationMs,
        json(input.request),
        json(input.response),
        input.error ?? null,
        new Date().toISOString(),
      );
    this.trim("api_calls", input.correlationId);
    return id;
  }

  recordCallback(input: {
    appId: AppId;
    correlationId: string;
    name: string;
    payload: unknown;
    occurredAt?: string;
  }): string {
    const id = crypto.randomUUID();
    this.database
      .prepare(
        `INSERT INTO frontend_callbacks
       (id, app_id, correlation_id, name, payload, occurred_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.appId,
        input.correlationId,
        input.name,
        json(input.payload),
        input.occurredAt ?? new Date().toISOString(),
      );
    this.trim("frontend_callbacks", input.correlationId);
    return id;
  }

  recordWebhook(input: {
    appId: AppId;
    dedupeKey: string;
    correlationId: string;
    eventType: string;
    pspReference?: string;
    hmacValid: boolean;
    payload: unknown;
  }): { id: string; duplicate: boolean } {
    const id = crypto.randomUUID();
    // Anyone can post an unsigned copy of a notification before Adyen delivers it: an item that
    // failed its HMAC is kept under a key of its own, so it never takes the signed one's place and
    // the ledger, which reads signed rows only, still gets the real one (F36).
    const dedupeKey = input.hmacValid ? input.dedupeKey : `${input.dedupeKey}:unverified`;
    const { changes } = this.database
      .prepare(
        `INSERT OR IGNORE INTO webhooks
       (id, app_id, dedupe_key, correlation_id, event_type, psp_reference,
        hmac_valid, payload, received_at, processed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.appId,
        dedupeKey,
        input.correlationId,
        input.eventType,
        input.pspReference ?? null,
        input.hmacValid ? 1 : 0,
        json(input.payload),
        new Date().toISOString(),
        new Date().toISOString(),
      );
    if (!input.hmacValid)
      this.database
        .prepare(
          "DELETE FROM webhooks WHERE hmac_valid = 0 AND rowid <= (SELECT max(rowid) FROM webhooks) - ?",
        )
        .run(MAX_LOG_ROWS);
    return { id, duplicate: changes === 0 };
  }

  /**
   * Keeps a stored profile's webhook item until a request carrying that profile's browser key
   * verifies it (ADR-024). False when the profile already has its cap waiting: the delivery is
   * then refused and Adyen retries it later.
   */
  awaitProfileKey(input: {
    appId: AppId;
    profileId: string;
    orderId: string;
    dedupeKey: string;
    item: unknown;
  }): boolean {
    const waiting = this.database
      .prepare<{ count: number }, Bindings>(
        "SELECT COUNT(*) AS count FROM webhooks_awaiting_key WHERE profile_id = ?",
      )
      .get(input.profileId);
    if ((waiting?.count ?? 0) >= MAX_AWAITING_WEBHOOKS_PER_PROFILE) return false;
    this.database
      .prepare(
        `INSERT OR IGNORE INTO webhooks_awaiting_key
         (id, app_id, profile_id, order_id, dedupe_key, item, received_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        crypto.randomUUID(),
        input.appId,
        input.profileId,
        input.orderId,
        input.dedupeKey,
        JSON.stringify(input.item),
        new Date().toISOString(),
      );
    return true;
  }

  /** A profile's waiting webhook items, oldest first. */
  awaitingWebhooks(profileId: string): Array<{ id: string; item: unknown }> {
    return this.database
      .prepare<{ id: string; item: string }, Bindings>(
        "SELECT id, item FROM webhooks_awaiting_key WHERE profile_id = ? ORDER BY received_at",
      )
      .all(profileId)
      .map((row) => ({ id: row.id, item: parseJson(row.item) }));
  }

  /**
   * Takes a waiting item and runs `apply` in the same transaction: true only for the request
   * that took it, so it is applied once, and a throw in `apply` puts it back to wait.
   */
  settleAwaitingWebhook(id: string, apply: () => void): boolean {
    return this.database.transaction(() => {
      const taken =
        this.database.prepare("DELETE FROM webhooks_awaiting_key WHERE id = ?").run(id).changes ===
        1;
      if (taken) apply();
      return taken;
    })();
  }

  forgetAwaitingWebhooks(profileId: string): void {
    this.database.prepare("DELETE FROM webhooks_awaiting_key WHERE profile_id = ?").run(profileId);
  }

  recordAction(input: {
    appId: AppId;
    orderId?: string;
    correlationId: string;
    action: string;
    state: string;
    idempotencyKey: string;
    payload: unknown;
  }): { id: string; duplicate: boolean } {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const { changes } = this.database
      .prepare(
        `INSERT OR IGNORE INTO lifecycle_actions
       (id, app_id, order_id, correlation_id, action, state, idempotency_key,
        payload, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.appId,
        input.orderId ?? null,
        input.correlationId,
        input.action,
        input.state,
        input.idempotencyKey,
        json(input.payload),
        now,
        now,
      );
    return { id, duplicate: changes === 0 };
  }

  /** The captures, cancels and refunds this app sent for an order, oldest first. */
  listActions(orderId: string): ModificationRequest[] {
    return this.database
      .prepare<
        {
          id: string;
          action: string;
          state: string;
          idempotency_key: string;
          payload: string;
          created_at: string;
        },
        Bindings
      >("SELECT * FROM lifecycle_actions WHERE order_id = ? ORDER BY created_at")
      .all(orderId)
      .map((row) => mapAction(row));
  }

  findAction(idempotencyKey: string): ModificationRequest | undefined {
    const row = this.database
      .prepare<
        {
          id: string;
          action: string;
          state: string;
          idempotency_key: string;
          payload: string;
          created_at: string;
        },
        Bindings
      >("SELECT * FROM lifecycle_actions WHERE idempotency_key = ?")
      .get(idempotencyKey);
    return row ? mapAction(row) : undefined;
  }

  /** Records Adyen's answer: the modification's PSP reference, or why the call failed. */
  updateAction(
    id: string,
    input: { state: ModificationRequest["state"]; pspReference?: string; reason?: string },
  ): void {
    const row = this.database
      .prepare<{ payload: string }, Bindings>("SELECT payload FROM lifecycle_actions WHERE id = ?")
      .get(id);
    if (!row) return;
    const payload = {
      ...(parseJson(row.payload) as Record<string, unknown>),
      ...(input.pspReference ? { pspReference: input.pspReference } : {}),
      ...(input.reason ? { reason: input.reason } : {}),
    };
    this.database
      .prepare("UPDATE lifecycle_actions SET state = ?, payload = ?, updated_at = ? WHERE id = ?")
      .run(input.state, json(payload), new Date().toISOString(), id);
  }

  /** HMAC-valid CAPTURE, CANCELLATION, REFUND (and their failures) for an order. */
  modificationEvents(correlationId: string): ModificationEvent[] {
    return this.database
      .prepare<
        {
          event_type: string;
          payload: string;
          received_at: string;
        },
        Bindings
      >(
        "SELECT event_type, payload, received_at FROM webhooks WHERE correlation_id = ? AND hmac_valid = 1",
      )
      .all(correlationId)
      .filter((row) => isModificationEvent(row.event_type))
      .map((row) => {
        const payload = parseJson(row.payload) as Record<string, unknown>;
        const amount = (payload.amount ?? {}) as Record<string, unknown>;
        return {
          eventCode: row.event_type,
          success: String(payload.success).toLowerCase() === "true",
          value: typeof amount.value === "number" ? amount.value : undefined,
          pspReference: typeof payload.pspReference === "string" ? payload.pspReference : undefined,
          reason: typeof payload.reason === "string" && payload.reason ? payload.reason : undefined,
          receivedAt: row.received_at,
        };
      });
  }

  audit(input: {
    appId: AppId;
    correlationId: string;
    actor?: string;
    action: string;
    outcome: string;
    payload?: unknown;
  }): string {
    const id = crypto.randomUUID();
    this.database
      .prepare(
        `INSERT INTO audit_log
       (id, app_id, correlation_id, actor, action, outcome, payload, occurred_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.appId,
        input.correlationId,
        input.actor ?? "playground-user",
        input.action,
        input.outcome,
        json(input.payload ?? {}),
        new Date().toISOString(),
      );
    this.trim("audit_log", input.correlationId);
    return id;
  }

  /**
   * Records the visitor a correlation id was made for. Only an id this server has just minted is
   * claimed, and the first claim stays.
   */
  claimTimeline(correlationId: string, visitor: string): void {
    this.database
      .prepare(
        "INSERT OR IGNORE INTO timeline_owners (correlation_id, visitor, created_at) VALUES (?, ?, ?)",
      )
      .run(correlationId, visitor, new Date().toISOString());
    // A retained order's owner is never trimmed: a flood of new correlation ids would otherwise
    // take its timeline and its callbacks from the visitor who made it. The order sweep bounds those.
    this.database
      .prepare(
        `DELETE FROM timeline_owners
         WHERE correlation_id NOT IN (SELECT id FROM orders)
           AND rowid <= (SELECT max(rowid) FROM timeline_owners) - ?`,
      )
      .run(MAX_LOG_ROWS);
  }

  /** The visitor a correlation id was made for, when this server recorded one. */
  timelineOwner(correlationId: string): string | undefined {
    return this.database
      .prepare<{ visitor: string }, Bindings>(
        "SELECT visitor FROM timeline_owners WHERE correlation_id = ?",
      )
      .get(correlationId)?.visitor;
  }

  timeline(correlationId: string): TimelineEntry[] {
    const entries: TimelineEntry[] = [];
    const apiRows = this.database
      .prepare<
        {
          id: string;
          correlation_id: string;
          name: string;
          method: string;
          endpoint: string;
          status: number;
          occurred_at: string;
          duration_ms: number;
          request_payload: string;
          response_payload: string;
          error: string | null;
        },
        Bindings
      >("SELECT * FROM api_calls WHERE correlation_id = ?")
      .all(correlationId);
    for (const row of apiRows) {
      entries.push({
        id: row.id,
        correlationId: row.correlation_id,
        kind: "api_call",
        name: row.name,
        status: String(row.status),
        occurredAt: row.occurred_at,
        durationMs: row.duration_ms,
        method: row.method,
        endpoint: row.endpoint,
        payload: {
          request: parseJson(row.request_payload),
          response: parseJson(row.response_payload),
          ...(row.error ? { error: row.error } : {}),
        },
      });
    }

    const callbackRows = this.database
      .prepare<
        {
          id: string;
          correlation_id: string;
          name: string;
          payload: string;
          occurred_at: string;
        },
        Bindings
      >("SELECT * FROM frontend_callbacks WHERE correlation_id = ?")
      .all(correlationId);
    for (const row of callbackRows) {
      entries.push({
        id: row.id,
        correlationId: row.correlation_id,
        kind: "frontend_callback",
        name: row.name,
        status: "received",
        occurredAt: row.occurred_at,
        payload: parseJson(row.payload),
      });
    }

    const webhookRows = this.database
      .prepare<
        {
          id: string;
          correlation_id: string;
          event_type: string;
          hmac_valid: number;
          payload: string;
          received_at: string;
        },
        Bindings
      >("SELECT * FROM webhooks WHERE correlation_id = ?")
      .all(correlationId);
    for (const row of webhookRows) {
      entries.push({
        id: row.id,
        correlationId: row.correlation_id,
        kind: "webhook",
        name: row.event_type,
        status: row.hmac_valid ? "hmac-valid" : "hmac-invalid",
        hmacValid: Boolean(row.hmac_valid),
        occurredAt: row.received_at,
        payload: parseJson(row.payload),
      });
    }

    const actionRows = this.database
      .prepare<
        {
          id: string;
          correlation_id: string;
          action: string;
          state: string;
          payload: string;
          created_at: string;
        },
        Bindings
      >("SELECT * FROM lifecycle_actions WHERE correlation_id = ?")
      .all(correlationId);
    for (const row of actionRows) {
      entries.push({
        id: row.id,
        correlationId: row.correlation_id,
        kind: "action",
        name: row.action,
        status: row.state,
        occurredAt: row.created_at,
        payload: parseJson(row.payload),
      });
    }

    return entries.sort((left, right) => left.occurredAt.localeCompare(right.occurredAt));
  }
}
