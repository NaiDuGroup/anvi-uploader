import type { Prisma, PrismaClient } from "@prisma/client";
import { formatOrderLineItemRef } from "@/app/admin/_lib/orderLines";
import { lockOrders } from "@/lib/orderLineStatusUpdate";
import { lfLineCanvasEdge, withLfCanvasEdge, type LfCanvasEdge } from "./canvasEdge";
import { parseLargeFormatLineData } from "./parseLargeFormatLineData";

export type CanvasEdgeErrorCode = "order_not_found" | "line_not_in_order" | "line_not_canvas";

export class CanvasEdgeError extends Error {
  readonly httpStatus: number;
  constructor(readonly code: CanvasEdgeErrorCode) {
    super(code);
    this.name = "CanvasEdgeError";
    this.httpStatus = code === "line_not_canvas" ? 409 : 404;
  }
}

/**
 * Workshop, layout window: switch «Край холста» of one order line. Allowed in
 * any line status (the workshop decides at the printer); size, price and stock
 * are not touched. The order row is locked first, like the other line writes,
 * then the line itself (a sheet pool confirmation locks only lines), so the
 * JSON is re-read and written without losing a parallel change. Idempotent:
 * the same edge again writes nothing and logs nothing.
 */
export async function setLineCanvasEdge(
  db: Pick<PrismaClient, "$transaction">,
  params: { orderId: string; lineId: string; edge: LfCanvasEdge; userId: string },
): Promise<{ orderId: string; lineId: string; edge: LfCanvasEdge; changed: boolean }> {
  const { orderId, lineId, edge, userId } = params;
  return db.$transaction(async (tx) => {
    const order = (await lockOrders(tx, [orderId])).get(orderId);
    if (!order || order.deletedAt) throw new CanvasEdgeError("order_not_found");
    const idx = order.orderLines.findIndex((l) => l.id === lineId);
    if (idx === -1) throw new CanvasEdgeError("line_not_in_order");
    await tx.$queryRaw`SELECT id FROM order_lines WHERE id = ${lineId} FOR UPDATE`;
    const line = await tx.orderLine.findUniqueOrThrow({
      where: { id: lineId },
      select: { productType: true, largeFormatLineData: true },
    });
    const data = line.productType === "large_format_print" ? parseLargeFormatLineData(line.largeFormatLineData) : null;
    const before = lfLineCanvasEdge(data);
    if (!data || before === null) throw new CanvasEdgeError("line_not_canvas");
    if (before === edge) return { orderId, lineId, edge, changed: false };

    await tx.orderLine.update({
      where: { id: lineId },
      data: { largeFormatLineData: withLfCanvasEdge(data, edge) as unknown as Prisma.InputJsonValue },
    });
    await tx.orderLog.create({
      data: {
        orderId,
        userId,
        action: "line_canvas_edge",
        field: "canvasEdge",
        oldValue: before,
        newValue: edge,
        metadata: {
          orderLineId: lineId,
          lineCode: formatOrderLineItemRef(order.orderNumber, idx + 1, order.orderLines.length),
        },
      },
    });
    return { orderId, lineId, edge, changed: true };
  });
}
