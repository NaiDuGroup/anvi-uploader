import "server-only";
import { PaynetError, normalizePaynetNotification, verifyPaynetNotificationHash, type PaynetConfig } from "./paynet";
import { markPaynetOrderFailed, syncPaynetOrderByPaynetOrder } from "./paynetSettle";

/** Payment ids + events that left their order paid (per server instance): a repeat is acknowledged without new API calls. */
const DONE_TTL_MS = 60 * 60_000;
const done = new Map<string, number>();

function seen(key: string): boolean {
  const t = done.get(key);
  return t != null && t > Date.now() - DONE_TTL_MS;
}

function remember(key: string): void {
  if (done.size > 2000) done.clear();
  done.set(key, Date.now());
}

/** For tests. */
export function clearPaynetNotificationMemory(): void {
  done.clear();
}

/** Settles the order of a verified notification; runs after the 200 answer. Never throws. */
export async function processPaynetNotification(paynetOrder: number, event: string, eventId: string, key: string): Promise<void> {
  try {
    // Always ask Paynet itself: a PAID is settled from its answer, and a FAIL
    // that raced a later successful retry still ends up paid.
    const { result, orderId, latest, paymentRef } = await syncPaynetOrderByPaynetOrder(paynetOrder);
    let failed = false;
    // FAIL: only for the attempt the order waits for now, and never over a paid / at-the-bank order.
    if (event === "FAIL" && orderId && latest && result === "pending") failed = await markPaynetOrderFailed(orderId, paymentRef);
    // Skip repeats only once the order is settled: until then a repeat is processed again.
    if (result === "paid" || result === "already_paid") remember(key);
    console.info(`[paynet-notification] ${event} order ${paynetOrder} event ${eventId.slice(0, 32)} → ${result}${failed ? " (failed)" : ""}`);
  } catch (error) {
    // Paynet already has its 200: the order page check (?check=1) and the reconcile cron settle it later.
    const traceId = error instanceof PaynetError ? error.traceId : null;
    console.error(`[paynet-notification] order ${paynetOrder} processing failed${traceId ? ` (traceId ${traceId})` : ""}:`, error);
  }
}

export interface PaynetNotificationOutcome {
  status: number;
  body: Record<string, unknown>;
  /** Work to run after the answer (settling), when any. */
  task?: () => Promise<void>;
}

/**
 * Paynet → us: one payment notification. Paynet counts only an exact HTTP
 * 200 (anything else is retried for ~25 min) and waits ~30 s, so:
 * - wrong / missing `Hash` → 401; a body that is not a notification → 400;
 * - every validly signed notification → 200 at once — also a foreign
 *   merchant, an unreadable order number or a repeat (logged; retrying
 *   would not help); the settling (`task`) runs after the answer.
 */
export function handlePaynetNotification(raw: unknown, hashHeader: string | null, cfg: PaynetConfig): PaynetNotificationOutcome {
  const n = normalizePaynetNotification(raw);
  if (!n) return { status: 400, body: { error: "invalid_input" } };
  if (!verifyPaynetNotificationHash(n, hashHeader, cfg.notificationSecret)) {
    console.warn(`[paynet-notification] bad Hash (event ${n.eventId.slice(0, 32)}, order ${n.payment.externalId.slice(0, 32)})`);
    return { status: 401, body: { error: "invalid_hash" } };
  }

  // Signed by Paynet from here on: always 200.
  if (n.payment.merchant !== cfg.merchantCode) {
    console.warn(`[paynet-notification] foreign merchant ${n.payment.merchant.slice(0, 32)} (order ${n.payment.externalId.slice(0, 32)}) — ignored`);
    return { status: 200, body: { ok: true, ignored: "unknown_merchant" } };
  }
  const paynetOrder = Number(n.payment.externalId);
  if (!/^\d{1,15}$/.test(n.payment.externalId) || !Number.isSafeInteger(paynetOrder)) {
    console.warn(`[paynet-notification] unreadable ExternalID ${n.payment.externalId.slice(0, 32)} — ignored`);
    return { status: 200, body: { ok: true, ignored: "invalid_order" } };
  }
  const event = n.eventType.trim().toUpperCase();
  const key = `${n.payment.id}:${event}`;
  if (seen(key)) {
    console.info(`[paynet-notification] repeat ${event} order ${paynetOrder} payment ${n.payment.id.slice(0, 32)} — already handled`);
    return { status: 200, body: { ok: true, duplicate: true } };
  }
  return { status: 200, body: { ok: true }, task: () => processPaynetNotification(paynetOrder, event, n.eventId, key) };
}
