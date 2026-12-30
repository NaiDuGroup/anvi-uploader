import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { invalid, labErrorResponse, labUser } from "@/lib/photoLab/labApi";
import { LINE_PLACES } from "@/lib/photoLab/linePlace";
import { changeLinePlaceInTx, finishStudioLineInTx } from "@/lib/photoLab/orderPlaces";
import { notifyReady } from "@/lib/photoLab/shipments";
import { HEAVY_TX_OPTIONS, prisma } from "@/lib/prisma";
import { runAfter } from "@/lib/runAfter";

const schema = z.union([
  z.object({ place: z.enum(LINE_PLACES), finish: z.enum(["glossy", "matte"]).optional() }),
  /** A line the studio makes itself: made / not made. */
  z.object({ studioDone: z.boolean() }),
]);

/** Where one line is made, and «Сделано» of a studio line. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string; lineId: string }> }) {
  const auth = await labUser("staff");
  if ("response" in auth) return auth.response;
  const { id: orderId, lineId } = await params;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid();
  const body = parsed.data;
  const userId = auth.user.id;
  try {
    const result = await prisma.$transaction(
      (tx) =>
        "place" in body
          ? changeLinePlaceInTx(tx, { orderId, lineId, place: body.place, finish: body.finish, userId })
          : finishStudioLineInTx(tx, { orderId, lineId, done: body.studioDone, userId }),
      HEAVY_TX_OPTIONS,
    );
    if (result.newStatus === "READY_IN_STUDIO" && result.oldStatus !== result.newStatus) {
      runAfter(() => notifyReady([{ id: orderId, orderNumber: 0 }]));
    }
    return NextResponse.json({ ok: true, status: result.newStatus });
  } catch (error) {
    return labErrorResponse(error, "line place");
  }
}
