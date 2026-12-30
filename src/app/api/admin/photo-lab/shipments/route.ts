import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { invalid, labErrorResponse, labUser } from "@/lib/photoLab/labApi";
import { createShipment, expireStaleShipments, runShipment } from "@/lib/photoLab/shipments";
import { runAfter } from "@/lib/runAfter";

/** The archive is built after the answer, in the same run (`BUILD_BUDGET_MS`). */
export const maxDuration = 300;

const schema = z.object({
  /** Made when the admin opened the queue: a repeated press finds its shipment. */
  requestKey: z.string().uuid(),
  lines: z.array(z.object({ id: z.string().min(1).max(64), fingerprint: z.string().min(1).max(64) })).min(1).max(2000),
});

/** «Отправить»: claims the lines, answers at once; the archive and the e-mail follow after the response. */
export async function POST(request: NextRequest) {
  const auth = await labUser("lab");
  if ("response" in auth) return auth.response;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid();
  try {
    await expireStaleShipments();
    const result = await createShipment({ ...parsed.data, userId: auth.user.id });
    if (result.created) runAfter(() => runShipment(result.id));
    return NextResponse.json(result, { status: result.created ? 201 : 200 });
  } catch (error) {
    return labErrorResponse(error, "create shipment");
  }
}
