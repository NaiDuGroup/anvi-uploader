import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { invalid, labErrorResponse, labUser } from "@/lib/photoLab/labApi";
import { markSentByHand, notifyReady, receiveLabLines, requeueLabLine } from "@/lib/photoLab/shipments";
import { runAfter } from "@/lib/runAfter";

const schema = z.object({
  /** `sent_by_hand`: the photos are at the lab already, without a shipment from this page. */
  action: z.enum(["receive", "requeue", "sent_by_hand"]),
  lineIds: z.array(z.string().min(1).max(64)).min(1).max(500),
});

export async function POST(request: NextRequest) {
  const auth = await labUser("lab");
  if ("response" in auth) return auth.response;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid();
  const { action, lineIds } = parsed.data;
  try {
    if (action === "receive") {
      const result = await receiveLabLines(lineIds, auth.user.id);
      runAfter(() => notifyReady(result.readyOrders));
      return NextResponse.json({ ok: true, ...result });
    }
    if (action === "sent_by_hand") return NextResponse.json({ ok: true, changed: await markSentByHand(lineIds, auth.user.id) });
    for (const id of lineIds) await requeueLabLine(id, auth.user.id);
    return NextResponse.json({ ok: true, changed: lineIds.length });
  } catch (error) {
    return labErrorResponse(error, action);
  }
}
