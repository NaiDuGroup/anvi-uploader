import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { LF_CANVAS_EDGES } from "@/lib/largeFormat/canvasEdge";
import { CanvasEdgeError, setLineCanvasEdge } from "@/lib/largeFormat/lfCanvasEdgeUpdate";

export const runtime = "nodejs";

const bodySchema = z.object({
  orderId: z.string().min(1).max(64),
  lineId: z.string().min(1).max(64),
  edge: z.enum(LF_CANVAS_EDGES),
});

/** Layout window: «Край холста» (mirror / white) of one canvas line, saved on the order ({@link setLineCanvasEdge}). */
export async function PATCH(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (user.role !== "workshop" && user.role !== "superadmin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request", details: parsed.error.flatten() }, { status: 400 });
  }

  try {
    return NextResponse.json(await setLineCanvasEdge(prisma, { ...parsed.data, userId: user.id }));
  } catch (err) {
    if (err instanceof CanvasEdgeError) {
      return NextResponse.json({ error: err.code }, { status: err.httpStatus });
    }
    throw err;
  }
}
