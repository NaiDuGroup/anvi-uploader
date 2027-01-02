import { Prisma } from "@prisma/client";
import { procurementMetaToJson, procurementMetaToList, type OrderProcurementMetaItem } from "@/lib/orderProcurement";
import { ORDER_HOLDING_KINDS } from "@/lib/stock/unified/kinds";
import { consume, returnToStock } from "@/lib/stock/unified/ledger";
import { FINISHED_ORDER_STATUSES } from "@/lib/validations";
import { parseStockItemLineData, STOCK_ITEM_PRODUCT_TYPE, stockItemDisplayName, type StockItemLineData } from "./stockItem";

/**
 * Stock of «Товар со склада» lines on the unified ledger.
 *
 * Every line takes its pieces on its own `orderLineId`, and a short line leaves a
 * `stock_variant` entry that names it: a line either holds all its pieces or has
 * such an entry. Mugs, notebooks, pens and UV items net what an order holds per
 * order AND VARIANT instead, so a printed line and a goods line of one variant
 * need care in both directions:
 *
 * - giving back: {@link returnStockItemStockForOrder} runs BEFORE the other
 *   returns and settles every variant of the order's goods lines completely, so
 *   the per-variant ones find nothing left;
 * - filling after a receipt: the per-variant allocators leave out the pieces
 *   and the entries of goods lines ({@link stockItemLinesWaitingAndHeld}).
 */
type Tx = Prisma.TransactionClient;

type Actor = { orderId: string; orderNumber: number | null; createdById: string | null };

/** Take one line's pieces; short → nothing is taken and the entry to wait with is returned. */
export async function consumeStockItemLineStock(
  tx: Tx,
  params: Actor & { variantId: string; orderLineId: string; data: StockItemLineData },
): Promise<OrderProcurementMetaItem | null> {
  const res = await consume(tx, {
    variantId: params.variantId,
    quantity: params.data.quantity,
    orderId: params.orderId,
    orderNumber: params.orderNumber,
    orderLineId: params.orderLineId,
    createdById: params.createdById,
  });
  if (res.consumed) return null;
  const name: string = stockItemDisplayName(params.data, "ru");
  return {
    kind: "stock_variant",
    variantId: params.variantId,
    label: params.data.sku ? `${name} (${params.data.sku})` : name,
    requestedQty: res.requested,
    stockAtOrder: res.available,
    orderLineId: params.orderLineId,
  };
}

/**
 * Put back everything the order holds of the variants its goods lines use
 * (delete, edit, restore pre-settle): each line's own pieces on that line,
 * printed lines of the same variant included, never more than the order holds
 * in total. Call it first, before the other per-product returns.
 */
export async function returnStockItemStockForOrder(tx: Tx, params: Actor): Promise<void> {
  const goods = await tx.orderLine.findMany({
    where: { orderId: params.orderId, productType: STOCK_ITEM_PRODUCT_TYPE, stockVariantId: { not: null } },
    select: { id: true, stockVariantId: true },
  });
  if (goods.length === 0) return;
  const goodsLineIds = new Set<string>(goods.map((l) => l.id));
  const rows = await tx.stockMovement.groupBy({
    by: ["variantId", "orderLineId"],
    where: {
      orderId: params.orderId,
      kind: { in: [...ORDER_HOLDING_KINDS] },
      variantId: { in: [...new Set(goods.map((l) => l.stockVariantId!))] },
    },
    _sum: { delta: true },
  });
  const held = rows.map((r) => ({
    variantId: r.variantId,
    orderLineId: r.orderLineId,
    quantity: -Number(r._sum.delta?.toString() ?? "0"),
  }));
  // Old returns may sit on another line of the variant: the order's total is the limit.
  const left = new Map<string, number>();
  for (const h of held) left.set(h.variantId, (left.get(h.variantId) ?? 0) + h.quantity);
  const isGoods = (h: { orderLineId: string | null }): number => (h.orderLineId != null && goodsLineIds.has(h.orderLineId) ? 1 : 0);
  // Other lines first: what is left uncovered must never be a line that returns by itself later.
  for (const h of [...held].sort((a, b) => isGoods(a) - isGoods(b))) {
    const quantity: number = Math.min(h.quantity, left.get(h.variantId) ?? 0);
    if (!(quantity > 1e-6)) continue;
    left.set(h.variantId, (left.get(h.variantId) ?? 0) - quantity);
    await returnToStock(tx, {
      variantId: h.variantId,
      quantity,
      orderId: params.orderId,
      orderNumber: params.orderNumber,
      orderLineId: h.orderLineId,
      createdById: params.createdById,
    });
  }
}

/**
 * For the allocators that net an order per variant: how many pieces of `variantId`
 * its goods lines already hold, and whether an entry belongs to one of them.
 */
export async function stockItemLinesWaitingAndHeld(
  tx: Tx,
  order: { id: string; procurementMeta: unknown },
  variantId: string,
): Promise<{ held: number; isEntry: (m: OrderProcurementMetaItem) => boolean }> {
  const lines = await tx.orderLine.findMany({
    where: { orderId: order.id, productType: STOCK_ITEM_PRODUCT_TYPE, stockVariantId: variantId },
    select: { id: true, stockItemData: true },
  });
  const ids = new Set<string>(lines.map((l) => l.id));
  const isEntry = (m: OrderProcurementMetaItem): boolean =>
    m.kind === "stock_variant" && m.orderLineId != null && ids.has(m.orderLineId);
  const waiting = new Set<string>(
    procurementMetaToList(order.procurementMeta).flatMap((m) =>
      isEntry(m) && m.kind === "stock_variant" ? [m.orderLineId!] : [],
    ),
  );
  const held: number = lines.reduce(
    (sum, l) => sum + (waiting.has(l.id) ? 0 : (parseStockItemLineData(l.stockItemData)?.quantity ?? 0)),
    0,
  );
  return { held, isEntry };
}

/**
 * After a receipt: goods lines that waited for the variant take their pieces,
 * oldest order first, entry by entry; the first line that still cannot be covered
 * stops the run. The caller holds the waiting orders locked
 * (`variantProcurementBacklog.ts`).
 */
export async function allocateStockItemProcurementBacklog(
  tx: Tx,
  params: { variantId: string; createdById: string | null },
): Promise<void> {
  const orders = await tx.order.findMany({
    where: {
      needsProcurement: true,
      deletedAt: null,
      status: { notIn: [...FINISHED_ORDER_STATUSES] },
      orderLines: { some: { productType: STOCK_ITEM_PRODUCT_TYPE, stockVariantId: params.variantId } },
    },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      orderNumber: true,
      procurementMeta: true,
      orderLines: {
        where: { productType: STOCK_ITEM_PRODUCT_TYPE, stockVariantId: params.variantId },
        select: { id: true, stockItemData: true },
      },
    },
  });
  for (const order of orders) {
    const quantityByLine = new Map<string, number>(
      order.orderLines.map((l) => [l.id, parseStockItemLineData(l.stockItemData)?.quantity ?? 0]),
    );
    const rest: OrderProcurementMetaItem[] = [];
    let settled = 0;
    let short = false;
    for (const entry of procurementMetaToList(order.procurementMeta)) {
      const lineId: string | undefined =
        entry.kind === "stock_variant" && entry.variantId === params.variantId ? (entry.orderLineId ?? undefined) : undefined;
      const quantity: number | undefined = lineId ? quantityByLine.get(lineId) : undefined;
      if (!lineId || quantity === undefined || short) {
        rest.push(entry);
        continue;
      }
      // One entry per line: a repeated one is dropped without taking twice.
      quantityByLine.set(lineId, 0);
      if (quantity > 0) {
        const res = await consume(tx, {
          variantId: params.variantId,
          quantity,
          orderId: order.id,
          orderNumber: order.orderNumber,
          orderLineId: lineId,
          createdById: params.createdById,
        });
        if (!res.consumed) {
          rest.push(entry);
          short = true;
          continue;
        }
      }
      settled += 1;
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
