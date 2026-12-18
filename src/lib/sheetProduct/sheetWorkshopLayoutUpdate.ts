import type { PrismaClient } from "@prisma/client";
import { formatOrderLineItemRef } from "@/app/admin/_lib/orderLines";
import { lockOrders } from "@/lib/orderLineStatusUpdate";
import { parseBusinessCardLineData } from "@/lib/businessCard/parseBusinessCardLineData";
import { sheetWorkshopLayout, type SheetWorkshopLayout } from "./buttCut";

export type WorkshopLayoutErrorCode = "order_not_found" | "line_not_in_order" | "line_not_guillotine_sheet";

export class WorkshopLayoutError extends Error {
  readonly httpStatus: number;
  constructor(readonly code: WorkshopLayoutErrorCode) {
    super(code);
    this.name = "WorkshopLayoutError";
    this.httpStatus = code === "line_not_guillotine_sheet" ? 409 : 404;
  }
}

/**
 * Workshop board: «Раскладка: С припусками | Стык в стык» of one business
 * card / flyer / postcard line cut on the guillotine, saved in
 * `OrderLine.workshopLayout`. Production only — price, sheets and stock are
 * not touched. Any line status. Order row locked first, then the line (as
 * `setPostcardWorkshopCut`). Idempotent: the same layout again writes nothing
 * and logs nothing. Lines the choice does not apply to (Purcell, whole sheet,
 * sticker sheets) get 409.
 */
export async function setSheetWorkshopLayout(
  db: Pick<PrismaClient, "$transaction">,
  params: { orderId: string; lineId: string; layout: SheetWorkshopLayout; userId: string },
): Promise<{ orderId: string; lineId: string; layout: SheetWorkshopLayout; changed: boolean }> {
  const { orderId, lineId, layout, userId } = params;
  return db.$transaction(async (tx) => {
    const order = (await lockOrders(tx, [orderId])).get(orderId);
    if (!order || order.deletedAt) throw new WorkshopLayoutError("order_not_found");
    const idx = order.orderLines.findIndex((l) => l.id === lineId);
    if (idx === -1) throw new WorkshopLayoutError("line_not_in_order");
    await tx.$queryRaw`SELECT id FROM order_lines WHERE id = ${lineId} FOR UPDATE`;
    const line = await tx.orderLine.findUniqueOrThrow({
      where: { id: lineId },
      select: { productType: true, businessCardLineData: true, workshopCut: true, workshopLayout: true },
    });
    const data = parseBusinessCardLineData(line.businessCardLineData);
    const before = sheetWorkshopLayout(line.productType, data, line.workshopLayout, line.workshopCut);
    if (before === null) throw new WorkshopLayoutError("line_not_guillotine_sheet");
    if (before === layout) {
      return { orderId, lineId, layout, changed: false };
    }

    await tx.orderLine.update({ where: { id: lineId }, data: { workshopLayout: layout } });
    await tx.orderLog.create({
      data: {
        orderId,
        userId,
        action: "line_workshop_layout",
        field: "workshopLayout",
        oldValue: before,
        newValue: layout,
        metadata: {
          orderLineId: lineId,
          lineCode: formatOrderLineItemRef(order.orderNumber, idx + 1, order.orderLines.length),
        },
      },
    });
    return { orderId, lineId, layout, changed: true };
  });
}
