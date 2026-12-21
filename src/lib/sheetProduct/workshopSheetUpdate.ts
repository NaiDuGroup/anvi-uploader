import { Prisma, type PrismaClient } from "@prisma/client";
import { formatOrderLineItemRef } from "@/app/admin/_lib/orderLines";
import { parseBusinessCardLineData } from "@/lib/businessCard/parseBusinessCardLineData";
import type { BusinessCardLineData } from "@/lib/businessCard/types";
import { lockOrders } from "@/lib/orderLineStatusUpdate";
import { procurementMetaToJson, procurementMetaToList } from "@/lib/orderProcurement";
import { postcardWorkshopCut } from "@/lib/postcard/postcard";
import { sheetLinePaperSheets, sheetLineTonerClicks } from "@/lib/stickerSheet/stickerSheet";
import { ORDER_HOLDING_KINDS } from "@/lib/stock/unified/kinds";
import { returnToStock } from "@/lib/stock/unified/ledger";
import { roundQty } from "@/lib/stock/unified/ledgerMath";
import { takeMaterialLineStock } from "@/lib/stock/unified/materialOrderStock";
import { SHEET_PAPER_CATEGORY_CODE } from "@/lib/stock/unified/materials";
import { consumePrinterUse, PrinterCode, PrinterSlotRole, returnPrinterConsumablesForOrder } from "@/lib/stock/unified/printers";
import type { SheetFormat } from "./sheetPrice";
import { effectiveSheetLine, workshopSheetFacts, workshopSheetFormat } from "./workshopSheet";

export type WorkshopSheetErrorCode = "order_not_found" | "line_not_in_order" | "line_no_sheet_choice" | "line_finished";

export class WorkshopSheetError extends Error {
  readonly httpStatus: number;
  constructor(readonly code: WorkshopSheetErrorCode) {
    super(code);
    this.name = "WorkshopSheetError";
    this.httpStatus = code === "line_no_sheet_choice" || code === "line_finished" ? 409 : 404;
  }
}

/**
 * Workshop board: «Лист: A4+ | A3+» of one business card / flyer / postcard
 * line, saved in `OrderLine.workshopSheet`. The price and every sold amount
 * stay; the paper and the toner written off when the order was made follow the
 * new sheet in the same transaction. A finished line has used its paper already
 * (409): bring its status back first. Order row locked first, then the line (as
 * `setPostcardWorkshopCut`). Idempotent: the same sheet again writes nothing.
 */
export async function setWorkshopSheet(
  db: Pick<PrismaClient, "$transaction">,
  params: { orderId: string; lineId: string; sheet: SheetFormat; userId: string },
): Promise<{ orderId: string; lineId: string; sheet: SheetFormat; changed: boolean }> {
  const { orderId, lineId, sheet, userId } = params;
  return db.$transaction(async (tx) => {
    const order = (await lockOrders(tx, [orderId])).get(orderId);
    if (!order || order.deletedAt) throw new WorkshopSheetError("order_not_found");
    const idx = order.orderLines.findIndex((l) => l.id === lineId);
    if (idx === -1) throw new WorkshopSheetError("line_not_in_order");
    await tx.$queryRaw`SELECT id FROM order_lines WHERE id = ${lineId} FOR UPDATE`;
    const line = await tx.orderLine.findUniqueOrThrow({
      where: { id: lineId },
      select: { productType: true, productionStatus: true, sheetPaperId: true, businessCardLineData: true, workshopCut: true, workshopSheet: true },
    });
    const data = parseBusinessCardLineData(line.businessCardLineData);
    const facts = data && workshopSheetFacts(line.productType, data, line.workshopSheet, postcardWorkshopCut(data, line.workshopCut));
    if (!data || !facts?.other) throw new WorkshopSheetError("line_no_sheet_choice");
    const before = workshopSheetFormat(line.productType, data, line.workshopSheet);
    if (before === sheet) return { orderId, lineId, sheet, changed: false };
    if (line.productionStatus === "DONE") throw new WorkshopSheetError("line_finished");

    await tx.orderLine.update({ where: { id: lineId }, data: { workshopSheet: sheet } });
    await moveSheetLineStock(tx, {
      orderId,
      orderNumber: order.orderNumber,
      orderLineId: lineId,
      sheetPaperId: line.sheetPaperId,
      before: effectiveSheetLine(line.productType, data, line.workshopSheet),
      after: effectiveSheetLine(line.productType, data, sheet),
      userId,
    });
    await tx.orderLog.create({
      data: {
        orderId,
        userId,
        action: "line_workshop_sheet",
        field: "workshopSheet",
        oldValue: before,
        newValue: sheet,
        metadata: {
          orderLineId: lineId,
          lineCode: formatOrderLineItemRef(order.orderNumber, idx + 1, order.orderLines.length),
        },
      },
    });
    return { orderId, lineId, sheet, changed: true };
  });
}

/** What a line holds of the given stock (sales − returns), per variant. */
async function heldByLine(tx: Prisma.TransactionClient, orderLineId: string, categoryCode: string): Promise<Map<string, number>> {
  const rows = await tx.stockMovement.groupBy({
    by: ["variantId"],
    where: { orderLineId, kind: { in: [...ORDER_HOLDING_KINDS] }, variant: { item: { category: { code: categoryCode } } } },
    _sum: { delta: true },
  });
  return new Map(rows.map((r) => [r.variantId, roundQty(-Number(r._sum.delta?.toString() ?? "0"))] as const).filter(([, q]) => q > 0));
}

/**
 * Paper and toner are written off when the order is made, so another sheet
 * moves the difference. Paper that is short is not taken: the order waits for
 * the missing sheets (`sheet_paper` procurement entry), as at order creation.
 * A line that took nothing (a test order) keeps taking nothing.
 */
async function moveSheetLineStock(
  tx: Prisma.TransactionClient,
  p: {
    orderId: string;
    orderNumber: number;
    orderLineId: string;
    sheetPaperId: string | null;
    before: BusinessCardLineData;
    after: BusinessCardLineData;
    userId: string;
  },
): Promise<void> {
  const ref = { orderId: p.orderId, orderNumber: p.orderNumber, orderLineId: p.orderLineId, createdById: p.userId };
  const need = sheetLinePaperSheets(p.before);
  const nextNeed = sheetLinePaperSheets(p.after);

  if (p.sheetPaperId && need !== nextNeed) {
    const held = await heldByLine(tx, p.orderLineId, SHEET_PAPER_CATEGORY_CODE);
    const [variantId, has] = [...held][0] ?? [null, 0];
    const order = await tx.order.findUniqueOrThrow({ where: { id: p.orderId }, select: { procurementMeta: true } });
    const waiting = procurementMetaToList(order.procurementMeta);
    // The entry of this line: what it lacks of its paper.
    const missing = roundQty(need - has);
    const own = waiting.findIndex((m) => m.kind === "sheet_paper" && m.sheetPaperId === p.sheetPaperId && m.requestedSheets === missing);
    if (has > 0 || own !== -1) {
      const target = own !== -1 ? nextNeed : Math.max(0, roundQty(has + nextNeed - need));
      const list = waiting.filter((_, i) => i !== own);
      if (target < has) {
        await returnToStock(tx, { ...ref, variantId: variantId!, quantity: roundQty(has - target) });
      } else if (target > has) {
        const short = await takeMaterialLineStock(tx, { ...ref, kind: "sheet", materialId: p.sheetPaperId, quantity: roundQty(target - has) });
        if (short) list.push(short);
      }
      if (own !== -1 || list.length !== waiting.length) {
        await tx.order.update({
          where: { id: p.orderId },
          data: {
            needsProcurement: list.length > 0,
            procurementMeta: list.length === 0 ? Prisma.JsonNull : procurementMetaToJson(list.length === 1 ? list[0]! : list),
          },
        });
      }
    }
  }

  if (sheetLineTonerClicks(p.before) !== sheetLineTonerClicks(p.after)) {
    // Split over the cartridges by their yields: put back and taken anew.
    const returned = await returnPrinterConsumablesForOrder(tx, { ...ref, orderLineIds: [p.orderLineId] });
    if (returned.length > 0) {
      await consumePrinterUse(tx, { ...ref, printerCode: PrinterCode.Ricoh, role: PrinterSlotRole.Toner, amount: sheetLineTonerClicks(p.after) });
    }
  }
}
