import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { MERGE_LOG_ACTIONS } from "./orderMergeLog";
import { MERGEABLE_ORDER_STATUSES } from "./orderMergeRules";

/**
 * An absorbed order (`Order.mergedIntoId`) is an empty, soft-deleted row: its
 * number, id and public link lead to the order that took its lines.
 */

/** Live order an absorbed one was merged into; null when `where` is no absorbed order, or the kept one is gone. */
export async function mergedIntoOrder(
  where: { id: string } | { publicToken: string },
): Promise<{ id: string; orderNumber: number; publicToken: string; clientId: string | null } | null> {
  const row = await prisma.order.findUnique({
    where,
    select: {
      mergedInto: { select: { id: true, orderNumber: true, publicToken: true, clientId: true, deletedAt: true } },
    },
  });
  const kept = row?.mergedInto;
  if (!kept || kept.deletedAt) return null;
  return { id: kept.id, orderNumber: kept.orderNumber, publicToken: kept.publicToken, clientId: kept.clientId };
}

/**
 * Newest history rows of an order together with those its absorbed orders got
 * while they were apart (`fromOrder` = their number). «Объединил с заказом …»
 * of an absorbed order is left out: the kept order has its own entry.
 */
export async function orderLogsWithMerged(orderId: string, take: number) {
  const absorbed = await prisma.order.findMany({
    where: { mergedIntoId: orderId },
    select: { id: true, orderNumber: true },
  });
  const numberOf = new Map(absorbed.map((o) => [o.id, o.orderNumber]));
  const logs = await prisma.orderLog.findMany({
    where:
      absorbed.length === 0
        ? { orderId }
        : { OR: [{ orderId }, { orderId: { in: [...numberOf.keys()] }, action: { not: MERGE_LOG_ACTIONS.absorbed } }] },
    orderBy: { createdAt: "desc" },
    take,
  });
  return logs.map((log) => ({ ...log, fromOrder: numberOf.get(log.orderId) ?? null }));
}

/** Other open orders one could be merged with (the row's own id is not in the list). */
export interface SamePhoneOrder {
  id: string;
  orderNumber: number;
}

/**
 * «Ещё 3 заказа с этого номера»: open, unpaid, not started studio orders with the
 * same last 8 digits, per order of `ids`. Not for dealers: they always have many
 * orders side by side. Only orders of the same stage (all in the studio, or all
 * sent to the workshop), as the merge asks. Invoiced ones are left out too.
 */
export async function samePhoneOrders(ids: readonly string[]): Promise<Map<string, SamePhoneOrder[]>> {
  const out = new Map<string, SamePhoneOrder[]>();
  if (ids.length === 0) return out;
  const statuses = Prisma.join([...MERGEABLE_ORDER_STATUSES]);
  const rows = await prisma.$queryRaw<{ id: string; other_id: string; other_number: number }[]>`
    WITH open_orders AS MATERIALIZED (
      SELECT o.id, o.order_number, o.client_id, (o.status = 'SENT_TO_WORKSHOP') AS sent,
             right(regexp_replace(o.phone, '[^0-9]', '', 'g'), 8) AS phone_key
      FROM orders o
      LEFT JOIN clients c ON c.id = o.client_id
      WHERE o.deleted_at IS NULL
        AND o.status <> 'DELIVERED'
        AND o.status IN (${statuses})
        AND o.source <> 'shop'
        AND NOT o.is_paid
        AND c.is_dealer IS NOT TRUE
        AND NOT EXISTS (
          SELECT 1 FROM invoice_line_items li JOIN invoices i ON i.id = li.invoice_id
          WHERE li.order_id = o.id AND i.status <> 'CANCELLED'
        )
    )
    SELECT a.id, b.id AS other_id, b.order_number AS other_number
    FROM open_orders a
    JOIN open_orders b
      ON b.phone_key = a.phone_key AND b.sent = a.sent AND b.id <> a.id
      AND (a.client_id IS NULL OR b.client_id IS NULL OR a.client_id = b.client_id)
    WHERE a.id = ANY(${[...ids]}) AND length(a.phone_key) = 8
    ORDER BY b.order_number`;
  for (const r of rows) out.set(r.id, [...(out.get(r.id) ?? []), { id: r.other_id, orderNumber: r.other_number }]);
  return out;
}
