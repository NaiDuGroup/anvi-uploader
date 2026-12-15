import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getOrCreateAccountingSettings } from "@/lib/accounting/accountingSettings";
import { parseProductionCostsJson } from "@/lib/accounting/types";
import { loadCutFramePlan } from "@/lib/largeFormat/cutFramePlanServer";
import { buildCutFramePdfBytes, ensureCutFramePrint, mapLimit } from "@/lib/largeFormat/cutFramePrintServer";
import type { CutFrameServerLine } from "@/lib/largeFormat/cutFramePlanServer";
import { lfContourCutGeometry, lfContourCutSettings } from "@/lib/largeFormat/lfContourCut";
import { cutFilePreview } from "@/lib/cutContour/previewServer";
import { cutFrameNumberLabel } from "@/lib/largeFormat/lfCutFrames";
import { storeLayoutFile, storedLayoutFileUrl } from "@/lib/largeFormat/storeRollLayoutPdf";
import { layoutRouteErrorBody } from "@/lib/largeFormat/layoutRouteErrors";

export const runtime = "nodejs";
/** Up to ~75 stickers at 300 ppi per frame, read from R2 and re-encoded. */
export const maxDuration = 300;

const bodySchema = z.object({
  orderLineIds: z.array(z.string().min(1)).min(1).max(200),
  /** Frame length along the cutter (mm); default = production setting (1000). */
  frameLengthMm: z.number().int().min(200).max(5000).optional(),
  frameIndex: z.number().int().min(0).optional(),
  /**
   * «plan» = frames as JSON (board preview, roll layout tiles); «contours» =
   * per file of the plan: thumbnail + traced cut line for the board preview;
   * «print» / «cut» = that frame's PDF (PRINT cached for the roll layout).
   */
  kind: z.enum(["plan", "contours", "print", "cut"]),
});

/**
 * «Раскладка резки» (ORACAL MATT / GLOSS stickers, Purcell + CameraCut): the
 * cut-frame plan of the given lines, or the PRINT / CUT PDF of one frame.
 * The plan is always recomputed here from the stored lines and files.
 */
export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (user.role !== "workshop" && user.role !== "superadmin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request", details: parsed.error.flatten() }, { status: 400 });
  }
  const body = parsed.data;

  const acct = await getOrCreateAccountingSettings();
  const settings = lfContourCutSettings(parseProductionCostsJson(acct.productionCosts));
  const frameLengthMm = body.frameLengthMm ?? settings.lfContourCutFrameLengthMm;

  const loaded = await loadCutFramePlan(prisma, body.orderLineIds, frameLengthMm);
  if (!loaded.ok) {
    return NextResponse.json(
      { error: loaded.error, ...(loaded.message ? { message: loaded.message } : {}) },
      { status: loaded.status },
    );
  }
  const { plan, lines } = loaded;

  if (body.kind === "plan") {
    return NextResponse.json({
      frameWidthMm: plan.frameWidthMm,
      frameLengthMm: plan.frameLengthMm,
      keepOutMm: plan.keepOutMm,
      unplacedCount: plan.unplacedTileIds.length,
      lines: [...lines.values()].map((l) => ({
        id: l.id,
        orderNumber: l.orderNumber,
        widthMm: l.widthMm,
        heightMm: l.heightMm,
        cut: l.cut,
      })),
      frames: plan.frames.map((f) => ({
        index: f.index,
        label: cutFrameNumberLabel(plan, f.index),
        lengthMm: f.lengthMm,
        groups: f.groups,
        placements: f.placements.map((p) => ({
          orderLineId: p.orderLineId,
          fileId: p.fileId,
          xMm: round2(p.xMm),
          yMm: round2(p.yMm),
          widthMm: round2(p.widthMm),
          heightMm: round2(p.heightMm),
          rotated: p.rotated,
        })),
      })),
    });
  }

  if (body.kind === "contours") {
    // Every file of the plan once: its thumbnail and, for «по контуру картинки», the traced line.
    const lineOfFile = new Map<string, CutFrameServerLine>();
    for (const f of plan.frames) for (const p of f.placements) if (!lineOfFile.has(p.fileId)) lineOfFile.set(p.fileId, lines.get(p.orderLineId)!);
    const files = await mapLimit([...lineOfFile], 6, async ([fileId, line]) => {
      const file = line.files.get(fileId);
      if (!file) return null;
      const trace = line.cut.shape === "traced" ? { offsetMm: lfContourCutGeometry(line.cut).insetMm } : null;
      return cutFilePreview(file, { widthMm: line.widthMm, heightMm: line.heightMm }, trace);
    });
    return NextResponse.json({ files: files.filter((f) => f !== null) });
  }

  try {
    const frameIndex = body.frameIndex ?? 0;
    if (!plan.frames[frameIndex]) {
      return NextResponse.json({ error: "frame_not_found", frameCount: plan.frames.length }, { status: 404 });
    }
    const frameLabel = cutFrameNumberLabel(plan, frameIndex);
    if (body.kind === "print") {
      // Cached: a second download — and the roll layout — reuse it.
      const p = await ensureCutFramePrint(plan, lines, frameIndex);
      return NextResponse.json({
        ...(await storedLayoutFileUrl(p.key, p.fileName)),
        frameCount: plan.frames.length,
        cached: p.cached,
        tracedFallbackFiles: p.tracedFallbackFiles,
        thinPartsWidenedFiles: p.thinPartsWidenedFiles,
        backgroundRemovedFiles: p.backgroundRemovedFiles,
        aspectMismatchFiles: p.aspectMismatchFiles,
      });
    }
    const built = await buildCutFramePdfBytes(plan, lines, frameIndex, "cut");
    const stored = await storeLayoutFile(built.bytes, `${frameLabel}-CUT.pdf`, "application/pdf");
    return NextResponse.json({
      ...stored,
      frameCount: plan.frames.length,
      tracedFallbackFiles: built.tracedFallbackFiles,
      thinPartsWidenedFiles: built.thinPartsWidenedFiles,
      backgroundRemovedFiles: built.backgroundRemovedFiles,
      aspectMismatchFiles: built.aspectMismatchFiles,
    });
  } catch (error) {
    const known = layoutRouteErrorBody(error);
    if (known) return NextResponse.json(known.body, { status: known.status });
    console.error("POST /api/workshop-board/cut-frame-pdf:", error);
    const message = error instanceof Error ? error.message : "Failed to build cut frame PDF";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
