import { Prisma } from "@prisma/client";
import {
  procurementMetaToJson,
  procurementMetaToList,
  type OrderProcurementMetaItem,
} from "@/lib/orderProcurement";
import { ORDER_HOLDING_KINDS } from "@/lib/stock/unified/kinds";
import { consume } from "@/lib/stock/unified/ledger";
import { parseSublimationLineData } from "@/lib/sublimation/parseSublimationLineData";
import { SUBLIMATION_PRODUCT_TYPE } from "@/lib/sublimation/sublimationConstants";
import { stockItemLinesWaitingAndHeld } from "@/lib/stockItem/stockItemOrderStock";
import { FINISHED_ORDER_STATUSES } from "@/lib/validations";

type Tx = Prisma.TransactionClient;

/** Pieces of a variant one line takes: the item itself or its component. */
function lineNeed(lineData: unknown, variantId: string): number {
  const data = parseSublimationLineData(lineData);
  const item = data?.item;
  if (!data || !item) return 0;
  if (item.variantId === variantId) return data.quantity;
  return item.component?.variantId === variantId ? data.quantity * item.component.quantity : 0;
}

async function heldByOrder(tx: Tx, orderId: string, variantId: string): Promise<number> {
  const { _sum } = await tx.stockMovement.aggregate({
    where: { orderId, variantId, kind: { in: [...ORDER_HOLDING_KINDS] } },
    _sum: { delta: true },
  });
  return -Number(_sum.delta?.toString() ?? "0");
}

/**
 * After a receipt of a cover or an insert: lines of assembled items (pillows)
 * that waited for this variant take it now, oldest order first, stopping at
 * the first line that still cannot be covered.
 *
 * Works entry by entry: only procurement entries that name their line
 * (`orderLineId`) are settled, and never for more than the order is really
 * missing of the variant (its lines' need minus what the ledger says it holds):
 * an entry left behind by mistake is dropped without taking stock again. The
 * caller holds the order rows locked (`variantProcurementBacklog.ts`). Other sublimation lines (no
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
      orderLines: { where: { productType: SUBLIMATION_PRODUCT_TYPE }, select: { id: true, sublimationLineData: true } },
    },
  });

  for (const order of orders) {
    const lineIds = new Set<string>(order.orderLines.map((l) => l.id));
    const list: OrderProcurementMetaItem[] = procurementMetaToList(order.procurementMeta);
    if (!list.some((m) => m.kind === "stock_variant" && m.variantId === params.variantId && m.orderLineId)) continue;
    // Pieces held by «Товар со склада» lines are not the prints'.
    const goods = await stockItemLinesWaitingAndHeld(tx, order, params.variantId);
    let missing: number =
      order.orderLines.reduce((sum, l) => sum + lineNeed(l.sublimationLineData, params.variantId), 0) -
      ((await heldByOrder(tx, order.id, params.variantId)) - goods.held);
    const rest: OrderProcurementMetaItem[] = [];
    let settled = 0;
    let short = false;
    for (const entry of list) {
      const waits: boolean =
        entry.kind === "stock_variant" &&
        entry.variantId === params.variantId &&
        entry.orderLineId != null &&
        lineIds.has(entry.orderLineId);
      if (!waits || short || entry.kind !== "stock_variant") {
        rest.push(entry);
        continue;
      }
      const quantity: number = Math.min(entry.requestedQty, missing);
      if (!(quantity > 0)) {
        settled += 1;
        continue;
      }
      const res = await consume(tx, {
        variantId: params.variantId,
        quantity,
        orderId: order.id,
        orderNumber: order.orderNumber,
        orderLineId: entry.orderLineId ?? null,
        createdById: params.createdById,
      });
      if (res.consumed) {
        missing -= quantity;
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
