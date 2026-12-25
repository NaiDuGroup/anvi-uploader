/**
 * «Платежи на подтверждение»: puts the server's answer to a confirm / ignore /
 * undo into the loaded queue page at once. The queue refetch computes match
 * suggestions for every row and can take seconds in production (one database
 * connection per function), so without this the confirmed row stood there with
 * its buttons while the «Сегодня» counter had already dropped.
 *
 *  - the payment left the queue (MATCHED, IGNORED…) → the row goes away;
 *  - it stays (partly allocated: SUGGESTED with a remainder) → the row shows
 *    the server's state (allocations + «Отменить»); its old suggestions are
 *    dropped because they described the state before the action. A full
 *    refetch follows and brings fresh suggestions.
 * Pure: no React / SWR.
 */
import type { SerializedBankTransaction } from "./serialize";
import { QUEUE_STATUSES } from "./queueWhere";

export interface QueuePageLike<Row extends { transaction: SerializedBankTransaction; suggestions: unknown[] }> {
  rows: Row[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

const IN_QUEUE: ReadonlySet<string> = new Set(QUEUE_STATUSES);

export function patchQueuePage<Row extends { transaction: SerializedBankTransaction; suggestions: unknown[] }>(
  page: QueuePageLike<Row> | undefined,
  tx: SerializedBankTransaction | null | undefined,
  opts: {
    /** Payer drill-down (`?payer=`) lists every status: the row stays and shows its new state. */
    everyStatus?: boolean;
    /** Known after the action (e.g. «разнести остаток» found nothing open): drives the leftover badge. */
    hasOpenReceivables?: boolean;
  } = {},
): QueuePageLike<Row> | undefined {
  if (!page || !tx) return page;
  const index = page.rows.findIndex((r) => r.transaction.id === tx.id);
  if (index < 0) return page;
  if (!opts.everyStatus && !IN_QUEUE.has(tx.matchStatus)) {
    const total = Math.max(0, page.total - 1);
    return {
      ...page,
      rows: page.rows.filter((_, i) => i !== index),
      total,
      totalPages: Math.max(1, Math.ceil(total / Math.max(1, page.pageSize))),
    };
  }
  const rows = page.rows.slice();
  rows[index] = {
    ...rows[index],
    transaction: tx,
    suggestions: [],
    ...(opts.hasOpenReceivables === undefined ? {} : { hasOpenReceivables: opts.hasOpenReceivables }),
  };
  return { ...page, rows };
}
