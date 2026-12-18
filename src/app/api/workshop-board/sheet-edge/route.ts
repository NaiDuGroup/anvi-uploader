import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { parseBusinessCardLineData } from "@/lib/businessCard/parseBusinessCardLineData";
import { isSheetProductType } from "@/lib/sheetProduct/sheetProductConfig";
import { sheetWorkshopLayoutApplies } from "@/lib/sheetProduct/buttCut";
import { rgbHex } from "@/lib/sheetProduct/edgeFlatColour";
import { SheetPrintError, sheetLineEdges } from "@/lib/sheetProduct/lineSheetPrint";

export const runtime = "nodejs";
export const maxDuration = 60;

const bodySchema = z.object({ orderLineId: z.string().uuid() });

/**
 * Board hint «Край однотонный / не однотонный» of a guillotine sheet line
 * (business cards, flyers, postcards): is every printed side's edge one flat
 * colour, so the line can go «Стык в стык». Verdicts are cached per file
 * (`edgeFlatServer.ts`); the card asks once it is on screen.
 */
export async function POST(request: NextRequest) {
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
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
  const line = await prisma.orderLine.findUnique({
    where: { id: parsed.data.orderLineId },
    select: {
      productType: true,
      businessCardLineData: true,
      workshopCut: true,
      files: { select: { id: true, fileName: true, fileUrl: true, paperType: true } },
    },
  });
  if (!line || !isSheetProductType(line.productType)) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  const data = parseBusinessCardLineData(line.businessCardLineData);
  if (!data || !sheetWorkshopLayoutApplies(line.productType, data, line.workshopCut)) {
    return NextResponse.json({ error: "not_guillotine_sheet" }, { status: 409 });
  }
  try {
    const edges = await sheetLineEdges({ productType: line.productType, data, files: line.files });
    const side = (e: typeof edges.front) => ({
      flat: e.flat,
      colour: e.colour ? rgbHex(e.colour) : null,
      reason: e.reason,
      ...(e.edge ? { edge: e.edge } : {}),
    });
    return NextResponse.json({
      flat: edges.flat,
      front: side(edges.front),
      back: edges.back ? side(edges.back) : null,
    });
  } catch (error) {
    if (error instanceof SheetPrintError) {
      return NextResponse.json({ error: error.code, message: error.messageRu }, { status: error.status });
    }
    console.error("POST /api/workshop-board/sheet-edge:", error);
    return NextResponse.json({ error: "edge_check_failed" }, { status: 500 });
  }
}
