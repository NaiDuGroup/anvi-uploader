import type { PrismaClient } from "@prisma/client";
import { formatOrderLineItemRef } from "@/app/admin/_lib/orderLines";
import { lockOrders } from "@/lib/orderLineStatusUpdate";
import { parseBusinessCardLineData } from "@/lib/businessCard/parseBusinessCardLineData";
import { postcardWorkshopCut, type PostcardWorkshopCut } from "./postcard";

export type WorkshopCutErrorCode = "order_not_found" | "line_not_in_order" | "line_not_cut_postcard" | "postcard_pack_guillotine_only";

export class WorkshopCutError extends Error {
  readonly httpStatus: number;
  constructor(readonly code: WorkshopCutErrorCode) {
    super(code);
    this.name = "WorkshopCutError";
    this.httpStatus = code === "line_not_cut_postcard" || code === "postcard_pack_guillotine_only" ? 409 : 404;
  }
}

/**
 * Workshop board: «Рез: Гильотина | Purcell» of one postcard line, saved in
 * `OrderLine.workshopCut`. Production only — the price, the stored sheet count
 * and the stock are not touched. Allowed in any line status (the workshop
 * decides at the cutter). The order row is locked first, like the other line
 * writes, then the line. Idempotent: the same cut again writes nothing and
 * logs nothing. Whole-sheet lines are not cut (409); a «Пакет файлов» goes to
 * the guillotine only (409).
 */
export async function setPostcardWorkshopCut(
  db: Pick<PrismaClient, "$transaction">,
  params: { orderId: string; lineId: string; cut: PostcardWorkshopCut; userId: string },
): Promise<{ orderId: string; lineId: string; cut: PostcardWorkshopCut; changed: boolean }> {
  const { orderId, lineId, cut, userId } = params;
  return db.$transaction(async (tx) => {
    const order = (await lockOrders(tx, [orderId])).get(orderId);
    if (!order || order.deletedAt) throw new WorkshopCutError("order_not_found");
    const idx = order.orderLines.findIndex((l) => l.id === lineId);
    if (idx === -1) throw new WorkshopCutError("line_not_in_order");
    await tx.$queryRaw`SELECT id FROM order_lines WHERE id = ${lineId} FOR UPDATE`;
    const line = await tx.orderLine.findUniqueOrThrow({
      where: { id: lineId },
      select: { productType: true, businessCardLineData: true, workshopCut: true },
    });
    const data = line.productType === "postcard" ? parseBusinessCardLineData(line.businessCardLineData) : null;
    const before = postcardWorkshopCut(data, line.workshopCut);
    if (before === null) throw new WorkshopCutError("line_not_cut_postcard");
    if (data?.postcard?.pack && cut === "purcell") throw new WorkshopCutError("postcard_pack_guillotine_only");
    // Same effective cut: store it explicitly only if nothing was stored, no history line.
    if (before === cut) {
      if (line.workshopCut !== cut) await tx.orderLine.update({ where: { id: lineId }, data: { workshopCut: cut } });
      return { orderId, lineId, cut, changed: false };
    }

    await tx.orderLine.update({ where: { id: lineId }, data: { workshopCut: cut } });
    await tx.orderLog.create({
      data: {
        orderId,
        userId,
        action: "line_workshop_cut",
        field: "workshopCut",
        oldValue: before,
        newValue: cut,
        metadata: {
          orderLineId: lineId,
          lineCode: formatOrderLineItemRef(order.orderNumber, idx + 1, order.orderLines.length),
        },
      },
    });
    return { orderId, lineId, cut, changed: true };
  });
}
