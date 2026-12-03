import "server-only";
import { prisma } from "@/lib/prisma";
import { runAfter } from "@/lib/runAfter";
import { notifyShopOrderByToken } from "@/lib/email/shopNotify";
import { alertShopOrderPaid } from "@/lib/notify/staffAlerts";
import { markShopOrderPaid } from "./orders";
import {
  formatPaynetRef,
  getPaynetOrder,
  isPaynetPaid,
  isPaynetPending,
  latestPaynetAttempt,
  parsePaynetOrderNumber,
  paynetConfig,
  scanPaynetAttempts,
  toBani,
  type PaynetConfig,
  type PaynetAttemptState,
} from "./paynet";

type Env = Readonly<Record<string, string | undefined>>;

/** A payment still at the bank (Paynet status 3) this long → staff note «check with Paynet» (cron); never a new payment. */
export const PAYNET_PENDING_STALE_HOURS = 24;

export function paynetPendingStaleHours(env: Env = process.env): number {
  const h = Number.parseFloat(env.PAYNET_PENDING_STALE_HOURS ?? "");
  return Number.isFinite(h) && h > 0 ? h : PAYNET_PENDING_STALE_HOURS;
}

/**
 * Settling storefront orders paid on Paynet. Every path (notification,
 * order page check, reconcile cron, «Plătește acum») ends here, and the
 * decision is always taken from Paynet's own answer to
 * `GET /api/order/merchant/{Order}`, never from a request body alone.
 */

export type PaynetSyncResult =
  | "paid" // settled now («Comanda achitată» e-mail + staff alert queued)
  | "already_paid"
  | "pending" // not paid (yet)
  | "bank_pending" // an attempt is at the bank (status 3): wait, no new payment; staff note written once per attempt
  | "mismatch" // paid on Paynet, but not the order total: NOT settled, staff note written
  | "not_found"; // not a pending Paynet storefront order / unknown Paynet order

function num(v: { toString(): string } | number | null | undefined): number {
  if (v == null) return 0;
  const n = typeof v === "number" ? v : Number(v.toString());
  return Number.isFinite(n) ? n : 0;
}

/** «Comanda achitată» e-mail + staff Telegram alert, after the response; only for the call that settled the order. */
export function queuePaidNotifications(publicToken: string): void {
  runAfter(() => notifyShopOrderByToken(publicToken, "paid"));
  runAfter(() => alertShopOrderPaid(publicToken));
}

type OrderRow = {
  id: string;
  orderNumber: number;
  publicToken: string;
  source: string;
  deletedAt: Date | null;
  paymentStatus: string;
  isPaid: boolean;
  paymentProvider: string | null;
  paymentRef: string | null;
  paymentMeta: unknown;
  price: { toString(): string } | null;
};

const ORDER_SELECT = {
  id: true,
  orderNumber: true,
  publicToken: true,
  source: true,
  deletedAt: true,
  paymentStatus: true,
  isPaid: true,
  paymentProvider: true,
  paymentRef: true,
  paymentMeta: true,
  price: true,
} as const;

export interface PaynetSyncDeps {
  get?: typeof getPaynetOrder;
  config?: PaynetConfig | null;
  /** Reconcile cron: a payment at the bank for longer than {@link paynetPendingStaleHours} → staff note. */
  staleCheck?: boolean;
  now?: () => Date;
}

/**
 * Settles one order from Paynet's answers for EVERY attempt 0…latest (latest
 * from `paymentMeta` / `paymentRef`, or `paynetOrder` of a notification when
 * newer): an older attempt may have been paid in a tab left open after a
 * newer one was started. Paid (status 4, or 6 = partly refunded) with exactly
 * the order total → `markShopOrderPaid` (idempotent; `paymentRef` = the paid
 * attempt) + notifications once; only other paid amounts (incl. a status 6
 * whose `paidAmount` went down) → not settled, one history note for staff
 * per Paynet payment. An attempt at the bank (3) → `bank_pending` + one staff
 * note per attempt. Declined / refunded (5) is never paid, whatever `paidDate`
 * says. A failed GET throws, unless another attempt already decided.
 */
async function syncRow(o: OrderRow, paynetOrder: number | null, deps: PaynetSyncDeps): Promise<PaynetSyncResult> {
  if (o.source !== "shop" || o.deletedAt || o.paymentProvider !== "paynet") return "not_found";
  if (o.paymentStatus === "paid" || o.isPaid) return "already_paid";
  const cfg = deps.config === undefined ? paynetConfig() : deps.config;
  if (!cfg) return "pending";
  let latest = latestPaynetAttempt(cfg, o.orderNumber, o.paymentMeta, o.paymentRef);
  if (paynetOrder != null) {
    const p = parsePaynetOrderNumber(paynetOrder, cfg.orderBase);
    if (!p || p.orderNumber !== o.orderNumber) return "not_found";
    latest = Math.max(latest ?? -1, p.attempt);
  }
  if (latest == null) return "not_found";

  const states = await scanPaynetAttempts(cfg, o.orderNumber, latest, deps.get ?? getPaynetOrder);
  const ours = states.filter(
    (s): s is PaynetAttemptState & { payment: NonNullable<PaynetAttemptState["payment"]> } =>
      !!s.payment && s.payment.order === s.order && (!s.payment.merchantCode || s.payment.merchantCode === cfg.merchantCode),
  );
  const due = toBani(num(o.price));
  const paidOnes = ours.filter((s) => isPaynetPaid(s.payment));
  const exact = paidOnes.find((s) => (s.payment.amount.paidAmount ?? 0) === due);
  if (exact) {
    const r = await markShopOrderPaid(o.publicToken, "paynet", formatPaynetRef(exact.order, exact.payment.paymentId));
    if (r === "paid") {
      queuePaidNotifications(o.publicToken);
      return "paid";
    }
    return r === "already_paid" ? "already_paid" : "not_found";
  }
  if (paidOnes.length) {
    for (const s of paidOnes) await notePaynetMismatch(o, formatPaynetRef(s.order, s.payment.paymentId), s.payment.amount.paidAmount ?? 0, due);
    return "mismatch";
  }
  const atBank = ours.filter((s) => isPaynetPending(s.payment));
  if (atBank.length) {
    for (const s of atBank) await notePaynetBankPending(o, formatPaynetRef(s.order, s.payment.paymentId), deps);
    return "bank_pending";
  }
  const failed = states.find((s) => s.error);
  if (failed) throw failed.error;
  return ours.length ? "pending" : "not_found";
}

/**
 * One «payment pending at the bank» history note per Paynet payment; from the
 * cron, once that note is older than {@link paynetPendingStaleHours}, one
 * more «needs a manual check with Paynet» note (no new payment is ever opened).
 */
export async function notePaynetBankPending(
  o: Pick<OrderRow, "id" | "orderNumber">,
  ref: string,
  opts: { staleCheck?: boolean; now?: () => Date } = {},
): Promise<void> {
  const first = await prisma.orderLog.findFirst({
    where: { orderId: o.id, action: "payment_bank_pending", newValue: ref },
    select: { id: true, createdAt: true },
  });
  if (!first) {
    console.info(`[paynet] order ${o.orderNumber}: ${ref} is pending at the bank (status 3)`);
    await prisma.orderLog.create({
      data: { orderId: o.id, userId: "client", action: "payment_bank_pending", field: "paymentStatus", newValue: ref, metadata: { paymentProvider: "paynet", paymentRef: ref } },
    });
    return;
  }
  if (!opts.staleCheck) return;
  const hours = paynetPendingStaleHours();
  const now = opts.now?.() ?? new Date();
  if (now.getTime() - new Date(first.createdAt).getTime() < hours * 3_600_000) return;
  const noted = await prisma.orderLog.findFirst({ where: { orderId: o.id, action: "payment_needs_check", newValue: ref }, select: { id: true } });
  if (noted) return;
  console.warn(`[paynet] order ${o.orderNumber}: ${ref} still at the bank after ${hours} h — needs a manual check with Paynet`);
  await prisma.orderLog.create({
    data: { orderId: o.id, userId: "client", action: "payment_needs_check", field: "paymentStatus", newValue: ref, metadata: { paymentProvider: "paynet", paymentRef: ref, hours } },
  });
}

/** One «online payment attempts used up» history note per order (the customer is told to contact the studio). */
export async function notePaynetAttemptsExhausted(o: Pick<OrderRow, "id" | "orderNumber">): Promise<void> {
  const seen = await prisma.orderLog.findFirst({ where: { orderId: o.id, action: "payment_attempts_exhausted" }, select: { id: true } });
  if (seen) return;
  console.error(`[paynet] order ${o.orderNumber}: all Paynet payment attempts are used`);
  await prisma.orderLog.create({
    data: { orderId: o.id, userId: "client", action: "payment_attempts_exhausted", field: "paymentStatus", metadata: { paymentProvider: "paynet" } },
  });
}

/** One `payment_mismatch` history entry per Paynet payment (the cron / order page may see it again). */
async function notePaynetMismatch(o: OrderRow, ref: string, paidBani: number, dueBani: number): Promise<void> {
  console.error(`[paynet] order ${o.orderNumber}: paid ${paidBani} bani on ${ref}, order total ${dueBani} bani — not settled`);
  const seen = await prisma.orderLog.findFirst({
    where: { orderId: o.id, action: "payment_mismatch", newValue: ref },
    select: { id: true },
  });
  if (seen) return;
  await prisma.orderLog.create({
    data: {
      orderId: o.id,
      userId: "client",
      action: "payment_mismatch",
      field: "isPaid",
      oldValue: String(dueBani / 100),
      newValue: ref,
      metadata: { paymentProvider: "paynet", paymentRef: ref, paidMdl: paidBani / 100, totalMdl: dueBani / 100 },
    },
  });
}

/** Settle by the order's public token (order page check). */
export async function syncPaynetOrderByToken(token: string, deps: PaynetSyncDeps = {}): Promise<PaynetSyncResult> {
  if (!token || token.length > 64) return "not_found";
  const o = await prisma.order.findUnique({ where: { publicToken: token }, select: ORDER_SELECT });
  return o ? syncRow(o, null, deps) : "not_found";
}

/** Settle by the order id (reconcile cron). */
export async function syncPaynetOrderById(id: string, deps: PaynetSyncDeps = {}): Promise<PaynetSyncResult> {
  // The cron: also the «still at the bank after N hours» staff note.
  deps = { staleCheck: true, ...deps };
  const o = await prisma.order.findUnique({ where: { id }, select: ORDER_SELECT });
  return o ? syncRow(o, null, deps) : "not_found";
}

/**
 * Settle by a Paynet order number (notification `ExternalID`): our order
 * number is `(Order − base) div 100`; every attempt up to that one is
 * checked, so a late payment of an earlier attempt is found too.
 */
export async function syncPaynetOrderByPaynetOrder(
  paynetOrder: number,
  deps: PaynetSyncDeps = {},
): Promise<{ result: PaynetSyncResult; publicToken: string | null; orderId: string | null; latest: boolean; paymentRef: string | null }> {
  const none = { result: "not_found" as const, publicToken: null, orderId: null, latest: false, paymentRef: null };
  const cfg = deps.config === undefined ? paynetConfig() : deps.config;
  const parsed = cfg ? parsePaynetOrderNumber(paynetOrder, cfg.orderBase) : null;
  if (!cfg || !parsed) return none;
  const o = await prisma.order.findUnique({ where: { orderNumber: parsed.orderNumber }, select: ORDER_SELECT });
  if (!o) return none;
  const result = await syncRow(o, paynetOrder, { ...deps, config: cfg });
  // `latest`: the attempt the order currently waits for (`paymentMeta` is written before
  // each POST) — a FAIL of an older attempt must not mark the order failed.
  const latest = latestPaynetAttempt(cfg, o.orderNumber, o.paymentMeta, o.paymentRef) === parsed.attempt;
  return { result, publicToken: o.publicToken, orderId: o.id, latest, paymentRef: o.paymentRef };
}

/**
 * Paynet said FAIL for the current attempt: `failed` unless paid, and only
 * while `paymentRef` is still the one read with it (a newer attempt started
 * meanwhile keeps `pending`). The customer can still pay again from the order page.
 */
export async function markPaynetOrderFailed(orderId: string, paymentRef: string | null): Promise<boolean> {
  const r = await prisma.order.updateMany({
    where: {
      id: orderId,
      source: "shop",
      paymentProvider: "paynet",
      isPaid: false,
      paymentStatus: { in: ["pending", "unpaid"] },
      paymentRef,
    },
    data: { paymentStatus: "failed" },
  });
  return r.count === 1;
}

/**
 * Pending Paynet storefront orders created since `since` (reconcile cron).
 * Includes the ones whose latest payment is at the bank (status 3, up to ~1
 * day): their `paymentRef` points at it, and they stay `pending` until Paynet
 * answers 4/6 (settled) or 5.
 */
export async function pendingPaynetOrderIds(since: Date, limit = 200): Promise<string[]> {
  const rows = await prisma.order.findMany({
    where: {
      source: "shop",
      deletedAt: null,
      paymentProvider: "paynet",
      isPaid: false,
      paymentStatus: { in: ["pending", "failed"] },
      paymentRef: { startsWith: "paynet:" },
      createdAt: { gte: since },
    },
    select: { id: true },
    orderBy: { createdAt: "desc" },
    take: limit,
  });
  return rows.map((r) => r.id);
}
