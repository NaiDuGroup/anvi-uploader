/**
 * «Резка по контуру»: the cut-frame plan of some order lines, recomputed on
 * the server from the database (same pure planner as the board modal).
 */
import type { PrismaClient } from "@prisma/client";
import { storedLfContourCutInput } from "./lfContourCut";
import type { LfContourCutInput } from "./lfContourCutTypes";
import {
  cutFrameTilesFromLines,
  planCutFrames,
  type CutFrameLineInput,
  type CutFramePlan,
} from "./lfCutFrames";
import { parseLargeFormatLineData } from "./parseLargeFormatLineData";

export interface CutFrameServerLine {
  id: string;
  orderNumber: number;
  widthMm: number;
  heightMm: number;
  cut: LfContourCutInput;
  files: Map<string, { id: string; fileName: string; fileUrl: string }>;
}

export type LoadCutFramePlanResult =
  | { ok: true; plan: CutFramePlan; lines: Map<string, CutFrameServerLine> }
  | { ok: false; status: number; error: string };

export async function loadCutFramePlan(
  db: Pick<PrismaClient, "orderLine">,
  orderLineIds: readonly string[],
  frameLengthMm: number,
): Promise<LoadCutFramePlanResult> {
  const rows = await db.orderLine.findMany({
    where: { id: { in: [...new Set(orderLineIds)] } },
    select: {
      id: true,
      sortOrder: true,
      productType: true,
      productionStatus: true,
      largeFormatLineData: true,
      order: { select: { orderNumber: true } },
      files: { select: { id: true, fileName: true, fileUrl: true, copies: true } },
    },
  });
  if (rows.length !== new Set(orderLineIds).size) return { ok: false, status: 404, error: "line_not_found" };

  const lines = new Map<string, CutFrameServerLine>();
  const inputs: CutFrameLineInput[] = [];
  for (const r of rows) {
    if (r.productType !== "large_format_print") return { ok: false, status: 409, error: "line_not_large_format" };
    if (r.productionStatus === "NEEDS_LAYOUT") return { ok: false, status: 409, error: "line_needs_layout" };
    const data = parseLargeFormatLineData(r.largeFormatLineData);
    const cut = storedLfContourCutInput(data?.contourCut);
    if (!data || !cut) return { ok: false, status: 409, error: "line_not_contour_cut" };
    const widthMm = data.printWidthCm * 10;
    const heightMm = data.printHeightCm * 10;
    lines.set(r.id, {
      id: r.id,
      orderNumber: r.order.orderNumber,
      widthMm,
      heightMm,
      cut,
      files: new Map(r.files.map((f) => [f.id, { id: f.id, fileName: f.fileName, fileUrl: f.fileUrl }])),
    });
    inputs.push({
      orderLineId: r.id,
      orderNumber: r.order.orderNumber,
      lineIndex: r.sortOrder,
      widthMm,
      heightMm,
      quantity: data.quantity,
      files: r.files.map((f) => ({ id: f.id, fileName: f.fileName, copies: f.copies })),
    });
  }
  const plan = planCutFrames(cutFrameTilesFromLines(inputs), { frameLengthMm });
  return { ok: true, plan, lines };
}
