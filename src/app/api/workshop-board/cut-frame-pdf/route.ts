import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getOrCreateAccountingSettings } from "@/lib/accounting/accountingSettings";
import { parseProductionCostsJson } from "@/lib/accounting/types";
import { analyticContourPath, type PathOp } from "@/lib/largeFormat/contourGeometry";
import { prepareCutArtwork, type PreparedCutArtwork } from "@/lib/largeFormat/cutFrameArtwork";
import { buildCutFrameCutPdf, buildCutFramePrintPdf } from "@/lib/largeFormat/cutFramePdf";
import { loadCutFramePlan, type CutFrameServerLine } from "@/lib/largeFormat/cutFramePlanServer";
import { lfContourCutSettings } from "@/lib/largeFormat/lfContourCut";
import { cutFrameNumberLabel, type CutFramePlacement } from "@/lib/largeFormat/lfCutFrames";
import { readOrderFileBuffer } from "@/lib/largeFormat/readOrderFileBuffer";
import { storeLayoutFile } from "@/lib/largeFormat/storeRollLayoutPdf";

export const runtime = "nodejs";
/** Up to ~75 stickers at 300 ppi per frame, read from R2 and re-encoded. */
export const maxDuration = 300;

/** Files of one frame read from storage at once. */
const FILE_READ_CONCURRENCY = 8;

const bodySchema = z.object({
  orderLineIds: z.array(z.string().min(1)).min(1).max(200),
  /** Frame length along the cutter (mm); default = production setting (1000). */
  frameLengthMm: z.number().int().min(200).max(5000).optional(),
  frameIndex: z.number().int().min(0).optional(),
  /** «plan» = frames as JSON (board preview); «print» / «cut» = that frame's PDF. */
  kind: z.enum(["plan", "print", "cut"]),
});

async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!);
    }
  });
  await Promise.all(workers);
  return out;
}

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
  if (!loaded.ok) return NextResponse.json({ error: loaded.error }, { status: loaded.status });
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
        groups: f.groups,
        placements: f.placements.map((p) => ({
          orderLineId: p.orderLineId,
          xMm: round2(p.xMm),
          yMm: round2(p.yMm),
          widthMm: round2(p.widthMm),
          heightMm: round2(p.heightMm),
          rotated: p.rotated,
        })),
      })),
    });
  }

  const frameIndex = body.frameIndex ?? 0;
  const frame = plan.frames[frameIndex];
  if (!frame) return NextResponse.json({ error: "frame_not_found", frameCount: plan.frames.length }, { status: 404 });

  const lineOf = (p: CutFramePlacement): CutFrameServerLine => lines.get(p.orderLineId)!;
  const artworkSizeMm = (p: CutFramePlacement) => {
    const l = lineOf(p);
    return { widthMm: l.widthMm, heightMm: l.heightMm };
  };
  // Pixels are needed for the print, and for the cut only when a line is «traced».
  const needPixels = body.kind === "print" || frame.placements.some((p) => lineOf(p).cut.shape === "traced");
  const lineOfFile = new Map<string, CutFrameServerLine>();
  for (const p of frame.placements) lineOfFile.set(p.fileId, lineOf(p));

  try {
    const prepared = new Map<string, PreparedCutArtwork>();
    if (needPixels) {
      const fileIds = frame.fileIds.filter((id) => body.kind === "print" || lineOfFile.get(id)!.cut.shape === "traced");
      await mapLimit(fileIds, FILE_READ_CONCURRENCY, async (fileId) => {
        const line = lineOfFile.get(fileId)!;
        const file = line.files.get(fileId);
        if (!file) throw new Error(`File not found: ${fileId}`);
        const buffer = await readOrderFileBuffer(file.fileUrl);
        if (!buffer || buffer.byteLength === 0) throw new Error(`Could not load file: ${file.fileName}`);
        prepared.set(
          fileId,
          await prepareCutArtwork(buffer, file.fileName, line, line.cut, { needArtwork: body.kind === "print" }),
        );
      });
    }
    const cutPath = (p: CutFramePlacement): PathOp[] =>
      prepared.get(p.fileId)?.cutPath ?? analyticContourPath(lineOf(p).widthMm, lineOf(p).heightMm, lineOf(p).cut, "cut");
    const outlinePath = (p: CutFramePlacement): PathOp[] | null =>
      lineOf(p).cut.outline
        ? (prepared.get(p.fileId)?.edgePath ?? analyticContourPath(lineOf(p).widthMm, lineOf(p).heightMm, lineOf(p).cut, "edge"))
        : null;
    const frameLabel = cutFrameNumberLabel(plan, frameIndex);
    const common = { plan, frameIndex, frameLabel, artworkSizeMm, cutPath, outlinePath };
    const bytes =
      body.kind === "print"
        ? await buildCutFramePrintPdf({
            ...common,
            getArtwork: async (fileId) => {
              const a = prepared.get(fileId);
              if (!a) throw new Error(`Artwork not prepared: ${fileId}`);
              return a.artwork;
            },
          })
        : await buildCutFrameCutPdf(common);
    const fileName = `${frameLabel}-${body.kind === "print" ? "PRINT" : "CUT"}.pdf`;
    const stored = await storeLayoutFile(bytes, fileName, "application/pdf");
    return NextResponse.json({
      ...stored,
      frameCount: plan.frames.length,
      tracedFallbackFiles: [...prepared.entries()].filter(([, a]) => a.tracedFallback).length,
    });
  } catch (error) {
    console.error("POST /api/workshop-board/cut-frame-pdf:", error);
    const message = error instanceof Error ? error.message : "Failed to build cut frame PDF";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
