import type { Prisma } from "@prisma/client";
import type { OrderProcurementMetaItem } from "@/lib/orderProcurement";
import { sublimationNormFor } from "@/lib/printMethods/sublimationSettings";
import { consume } from "@/lib/stock/unified/ledger";
import { PrinterCode, PrinterSlotRole } from "@/lib/stock/unified/printerMath";
import { consumePrinterUse, returnPrinterConsumablesForOrder } from "@/lib/stock/unified/printers";
import { sublimationLineSource } from "@/lib/sublimation/parseSublimationLineData";
import { loadSublimationSettings } from "@/lib/sublimation/resolveSublimationLine";
import { MUGS_CATEGORY_CODE, SUBLIMATION_PRODUCT_TYPE } from "@/lib/sublimation/sublimationConstants";
import { computeSublimationConsumption, isZeroSublimationConsumption } from "@/lib/sublimation/sublimationLineCalc";
import type { SublimationConsumption, SublimationLineData } from "@/lib/sublimation/types";
import { returnPrintLineItemsForOrder } from "@/lib/uv/uvOrderStock";

type Tx = Prisma.TransactionClient;

export interface SublimationOrderStockParams {
  orderId: string;
  orderNumber: number | null;
  createdById: string | null;
}

type Audit = SublimationOrderStockParams & { orderLineId: string | null };

/** Epson L1800 uses of one line: paper (sheets), tape (m), ink (ml over the six ink slots by share). */
export function sublimationPrinterUses(
  consumption: SublimationConsumption,
): { role: PrinterSlotRole.Paper | PrinterSlotRole.Tape | PrinterSlotRole.Ink; amount: number }[] {
  return [
    { role: PrinterSlotRole.Paper, amount: consumption.paperSheets },
    { role: PrinterSlotRole.Tape, amount: consumption.tapeM },
    { role: PrinterSlotRole.Ink, amount: consumption.inkMl },
  ].filter((u) => u.amount > 0) as {
    role: PrinterSlotRole.Paper | PrinterSlotRole.Tape | PrinterSlotRole.Ink;
    amount: number;
  }[];
}

/**
 * Write off the Epson L1800 paper, tape and ink of one printed line. Printer
 * consumables never block an order (balances may go below zero); zero norms
 * write nothing.
 */
export async function consumeSublimationPrint(tx: Tx, consumption: SublimationConsumption, audit: Audit): Promise<void> {
  for (const use of sublimationPrinterUses(consumption)) {
    await consumePrinterUse(tx, { printerCode: PrinterCode.Sublimation, ...use, ...audit });
  }
}

function itemLabel(item: NonNullable<SublimationLineData["item"]>): string {
  return [item.name, item.variantLabel].filter((p) => p).join(" / ");
}

/** «Наполнитель 40×40 см (к «Подушка, сатин»)»: what to buy and for which item. */
function componentLabel(item: NonNullable<SublimationLineData["item"]>): string {
  const c = item.component!;
  const name: string = [c.names.ru || c.names.ro, c.variantLabel].filter((p) => p).join(" / ");
  return `${name} (к «${[item.names.ru || item.name, item.variantLabel].filter((p) => p).join(" / ")}»)`;
}

/** Take one variant for the line; the procurement entry when it is short (nothing is taken then). */
async function takeVariant(
  tx: Tx,
  take: { variantId: string; quantity: number; label: string; waitsForReceipt: boolean },
  audit: Audit,
): Promise<OrderProcurementMetaItem | null> {
  const { variantId, quantity } = take;
  const exists = await tx.stockVariant.findUnique({ where: { id: variantId }, select: { id: true } });
  // A deleted variant cannot be taken: list it for procurement.
  const res = exists
    ? await consume(tx, { variantId, quantity, ...audit })
    : { consumed: false as const, variantId, requested: quantity, available: 0 };
  if (res.consumed) return null;
  return {
    kind: "stock_variant",
    variantId,
    label: take.label,
    requestedQty: res.requested,
    stockAtOrder: res.available,
    ...(take.waitsForReceipt && audit.orderLineId ? { orderLineId: audit.orderLineId } : {}),
  };
}

/**
 * Take the blank (unified ledger, never below zero) and the Epson consumables
 * for one line (frozen in the snapshot when the line was priced). A short blank
 * stays untouched and is reported for procurement; consumables never block.
 * A client's item takes no blank — only the Epson consumables. An item with a
 * component (pillow = cover + insert) takes both, each on its own: whichever
 * is short waits for its receipt (`sublimationProcurementBacklog.ts`).
 */
export async function deductSublimationLineStock(
  tx: Tx,
  data: SublimationLineData,
  params: SublimationOrderStockParams & { orderLineId: string },
): Promise<OrderProcurementMetaItem[]> {
  const issues: OrderProcurementMetaItem[] = [];
  const audit: Audit = {
    orderId: params.orderId,
    orderNumber: params.orderNumber,
    orderLineId: params.orderLineId,
    createdById: params.createdById,
  };
  const item = sublimationLineSource(data) === "stock" ? data.item : null;
  if (item && data.quantity > 0) {
    const component = item.component;
    const own = await takeVariant(
      tx,
      {
        variantId: item.variantId,
        quantity: data.quantity,
        label: itemLabel(item),
        waitsForReceipt: component != null,
      },
      audit,
    );
    if (own) issues.push(own);
    if (component) {
      const short = await takeVariant(
        tx,
        {
          variantId: component.variantId,
          quantity: data.quantity * component.quantity,
          label: componentLabel(item),
          waitsForReceipt: true,
        },
        audit,
      );
      if (short) issues.push(short);
    }
  }
  await consumeSublimationPrint(tx, data.consumption, audit);
  return issues;
}

/**
 * Put back the blanks (and their components) the order's sublimation lines took and every printer
 * consumable the order still holds — netted by order, so delete / edit /
 * restore never return twice (mug lines are settled by the mug path the same way).
 */
export async function returnSublimationStockForOrder(tx: Tx, params: SublimationOrderStockParams): Promise<void> {
  await returnPrintLineItemsForOrder(tx, params, SUBLIMATION_PRODUCT_TYPE);
  await returnPrinterConsumablesForOrder(tx, params);
}

/**
 * Epson L1800 use of a «Кружка» line: the `mugs` category norm × mugs × (1 +
 * waste), from the current norms. Returned (netted by order) with the other
 * printer consumables on delete / edit / restore.
 */
export async function consumeMugPrintStock(
  tx: Tx,
  params: Audit & { quantity: number },
): Promise<SublimationConsumption> {
  if (!(params.quantity > 0)) return { paperSheets: 0, tapeM: 0, inkMl: 0 };
  const settings = await loadSublimationSettings(tx);
  const consumption: SublimationConsumption = computeSublimationConsumption(
    sublimationNormFor(settings, MUGS_CATEGORY_CODE),
    params.quantity,
    settings.wastePct,
  );
  if (!isZeroSublimationConsumption(consumption)) {
    await consumeSublimationPrint(tx, consumption, {
      orderId: params.orderId,
      orderNumber: params.orderNumber,
      orderLineId: params.orderLineId,
      createdById: params.createdById,
    });
  }
  return consumption;
}
