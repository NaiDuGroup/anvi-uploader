import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { invalid, labErrorResponse, labUser } from "@/lib/photoLab/labApi";
import {
  expireStaleShipments,
  notifyReady,
  receiveShipment,
  resendShipmentEmail,
  retryShipment,
  runShipment,
  setShipmentReadyAt,
} from "@/lib/photoLab/shipments";
import { runAfter } from "@/lib/runAfter";

/** The archive is built after the answer, in the same run (`BUILD_BUDGET_MS`). */
export const maxDuration = 300;

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("retry") }),
  z.object({ action: z.literal("resend_email") }),
  z.object({ action: z.literal("receive") }),
  z.object({ action: z.literal("ready_at"), readyAt: z.string().datetime() }),
]);

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await labUser("lab");
  if ("response" in auth) return auth.response;
  const { id } = await params;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid();
  const body = parsed.data;
  try {
    if (body.action === "retry") {
      await expireStaleShipments();
      await retryShipment(id, auth.user.id);
      runAfter(() => runShipment(id));
    } else if (body.action === "resend_email") {
      await resendShipmentEmail(id);
    } else if (body.action === "ready_at") {
      await setShipmentReadyAt(id, new Date(body.readyAt));
    } else {
      const result = await receiveShipment(id, auth.user.id);
      runAfter(() => notifyReady(result.readyOrders));
      return NextResponse.json({ ok: true, ...result });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    return labErrorResponse(error, body.action);
  }
}
