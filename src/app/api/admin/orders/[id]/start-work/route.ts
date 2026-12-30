import { NextRequest, NextResponse } from "next/server";
import { prepareOrderStatusWriteInTx } from "@/lib/orderLineStatusUpdate";
import { assertNotMergedAwayInTx } from "@/lib/orderMerge/orderMergeServer";
import { isWorkshopLine } from "@/lib/photoLab/linePlace";
import { labErrorResponse, labUser } from "@/lib/photoLab/labApi";
import { lockOrderForPlaces, startOrderWorkInTx } from "@/lib/photoLab/orderPlaces";
import { HEAVY_TX_OPTIONS, prisma } from "@/lib/prisma";

/** «Передать в работу»: workshop lines to the workshop, photos to the lab queue. */
export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await labUser("staff");
  if ("response" in auth) return auth.response;
  const { id } = await params;
  try {
    const result = await prisma.$transaction(async (tx) => {
      await assertNotMergedAwayInTx(tx, id, "write");
      const order = await lockOrderForPlaces(tx, id);
      // The same checks as the status menu.
      if ((order.status === "NEW" || order.status === "IN_PROGRESS") && order.orderLines.some(isWorkshopLine)) {
        await prepareOrderStatusWriteInTx(tx, id, "SENT_TO_WORKSHOP");
      }
      return startOrderWorkInTx(tx, { orderId: id, userId: auth.user.id });
    }, HEAVY_TX_OPTIONS);
    return NextResponse.json({ ok: true, status: result.newStatus });
  } catch (error) {
    return labErrorResponse(error, "start work");
  }
}
