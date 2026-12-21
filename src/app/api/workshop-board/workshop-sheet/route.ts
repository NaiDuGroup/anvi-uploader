import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { SHEET_FORMATS } from "@/lib/sheetProduct/sheetPrice";
import { setWorkshopSheet, WorkshopSheetError } from "@/lib/sheetProduct/workshopSheetUpdate";

export const runtime = "nodejs";

const bodySchema = z.object({
  orderId: z.string().min(1).max(64),
  lineId: z.string().min(1).max(64),
  sheet: z.enum(SHEET_FORMATS),
});

/**
 * Board / «Общий макет»: «Лист: A4+ | A3+» of one business card / flyer / postcard line
 * ({@link setWorkshopSheet}). The layout routes and the write-off read it from the line.
 * Workshop and super admin only (who has the board).
 */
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
    return NextResponse.json(await setWorkshopSheet(prisma, { ...parsed.data, userId: user.id }));
  } catch (err) {
    if (err instanceof WorkshopSheetError) {
      return NextResponse.json({ error: err.code }, { status: err.httpStatus });
    }
    throw err;
  }
}
