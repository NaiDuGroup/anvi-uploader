import { Prisma } from "@prisma/client";
import {
  procurementMetaToJson,
  procurementMetaToList,
  type OrderProcurementMetaItem,
} from "@/lib/orderProcurement";
import { consume } from "@/lib/stock/unified/ledger";
import { SUBLIMATION_PRODUCT_TYPE } from "@/lib/sublimation/sublimationConstants";
import { FINISHED_ORDER_STATUSES } from "@/lib/validations";

type Tx = Prisma.TransactionClient;

/**
 * After a receipt of a cover or an insert: lines of assembled items (pillows)
 * that waited for this variant take it now, oldest order first, stopping at
 * the first line that still cannot be covered.
 *
 * Works entry by entry: only procurement entries that name their line
 * (`orderLineId`) are settled, and an entry means nothing was taken for it, so
 * its quantity is exactly what is missing. Other sublimation lines (no
 * component) keep their old behaviour: their entries carry no line.
 */
export async function allocateSublimationProcurementBacklog(
  tx: Tx,
  params: { variantId: string; createdById: string | null },
): Promise<void> {
  const orders = await tx.order.findMany({
    where: {
      needsProcurement: true,
      deletedAt: null,
      status: { notIn: [...FINISHED_ORDER_STATUSES] },
      orderLines: { some: { productType: SUBLIMATION_PRODUCT_TYPE } },
    },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      orderNumber: true,
      procurementMeta: true,
      orderLines: { where: { productType: SUBLIMATION_PRODUCT_TYPE }, select: { id: true } },
    },
  });

  for (const order of orders) {
    const lineIds = new Set<string>(order.orderLines.map((l) => l.id));
    const rest: OrderProcurementMetaItem[] = [];
    let settled = 0;
    let short = false;
    for (const entry of procurementMetaToList(order.procurementMeta)) {
      const waits: boolean =
        entry.kind === "stock_variant" &&
        entry.variantId === params.variantId &&
        entry.orderLineId != null &&
        lineIds.has(entry.orderLineId);
      if (!waits || short || entry.kind !== "stock_variant") {
        rest.push(entry);
        continue;
      }
      const res = await consume(tx, {
        variantId: params.variantId,
        quantity: entry.requestedQty,
        orderId: order.id,
        orderNumber: order.orderNumber,
        orderLineId: entry.orderLineId ?? null,
        createdById: params.createdById,
      });
      if (res.consumed) {
        settled += 1;
      } else {
        rest.push(entry);
        short = true;
      }
    }
    if (settled > 0) {
      await tx.order.update({
        where: { id: order.id },
        data:
          rest.length === 0
            ? { needsProcurement: false, procurementMeta: Prisma.JsonNull }
            : { needsProcurement: true, procurementMeta: procurementMetaToJson(rest.length === 1 ? rest[0]! : rest) },
      });
    }
    if (short) break;
  }
}
