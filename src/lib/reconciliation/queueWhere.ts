import type { Prisma } from "@prisma/client";

/** Payment statuses waiting in «Платежи на подтверждение». */
export const QUEUE_STATUSES = ["UNMATCHED", "SUGGESTED"] as const;

/**
 * Incoming payments in the confirmation queue: unresolved credits, operational
 * counterparties (bank, taxes, own accounts…) left out. One source for the
 * queue list and the «Сегодня» counter.
 */
export function queueWhere(
  operationalIdnos: readonly string[],
  /** «Сегодня»: the current queue (since the accounting start) or the old one (before it). */
  period?: { since?: Date | null; before?: Date | null },
): Prisma.BankTransactionWhereInput {
  return {
    direction: "CREDIT",
    matchStatus: { in: [...QUEUE_STATUSES] },
    ...(period?.since || period?.before
      ? { bookingDate: { ...(period.since ? { gte: period.since } : {}), ...(period.before ? { lt: period.before } : {}) } }
      : {}),
    ...(operationalIdnos.length > 0
      ? { OR: [{ counterpartyIdno: null }, { counterpartyIdno: { notIn: [...operationalIdnos] } }] }
      : {}),
  };
}
