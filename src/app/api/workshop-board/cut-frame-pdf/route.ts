import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getOrCreateAccountingSettings } from "@/lib/accounting/accountingSettings";
import { parseProductionCostsJson } from "@/lib/accounting/types";
import { analyticContourPath, type PathOp } from "@/lib/largeFormat/contourGeometry";
import { prepareCutArtwork, type PreparedCutArtwork } from "@/lib/largeFormat/cutFrameArtwork";
import { buildCutFrameCutPdf, buildCutFramePrintPdf, buildCutRollPdf } from "@/lib/largeFormat/cutFramePdf";
import { loadCutFramePlan, type CutFrameServerLine } from "@/lib/largeFormat/cutFramePlanServer";
import { lfContourCutSettings } from "@/lib/largeFormat/lfContourCut";
import {
  cutFrameNumberLabel,
  cutFrameRollParts,
  cutRollFileLabel,
  type CutFramePlacement,
  type CutFramePlan,
} from "@/lib/largeFormat/lfCutFrames";
import { readOrderFileBuffer } from "@/lib/largeFormat/readOrderFileBuffer";
import {
  readStoredLayoutFile,
  storeLayoutFile,
  storedLayoutFileExists,
  storedLayoutFileUrl,
} from "@/lib/largeFormat/storeRollLayoutPdf";

export const runtime = "nodejs";
/** Up to ~75 stickers at 300 ppi per frame, read from R2 and re-encoded. */
export const maxDuration = 300;

/** Files of one frame read from storage at once. */
const FILE_READ_CONCURRENCY = 8;
/** Bump when the PRINT output changes for the same plan (invalidates cached frames). */
const PRINT_CACHE_VERSION = 1;
/** A roll call builds at most this many missing frames itself; the board pre-builds them one call each. */
const ROLL_MAX_INLINE_FRAMES = 2;

const bodySchema = z.object({
  orderLineIds: z.array(z.string().min(1)).min(1).max(200),
  /** Frame length along the cutter (mm); default = production setting (1000). */
  frameLengthMm: z.number().int().min(200).max(5000).optional(),
  frameIndex: z.number().int().min(0).optional(),
  /** «roll»: which roll file (0-based, see `rolls` of the plan). */
  rollIndex: z.number().int().min(0).optional(),
  /**
   * «plan» = frames as JSON (board preview); «print» / «cut» = that frame's
   * PDF; «roll» = PRINT of several frames turned 90° on one page (≤ 5000 mm).
   */
  kind: z.enum(["plan", "print", "cut", "roll"]),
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
        lengthMm: f.lengthMm,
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
      rolls: cutFrameRollParts(plan).map((r) => ({ ...r, label: cutRollFileLabel(plan, r) })),
    });
  }

  try {
    if (body.kind === "roll") {
      const part = cutFrameRollParts(plan)[body.rollIndex ?? 0];
      if (!part) return NextResponse.json({ error: "frame_not_found" }, { status: 404 });
      const t0 = Date.now();
      const keys = part.frameIndexes.map((i) => printCacheKey(plan, lines, i));
      const cached = await Promise.all(keys.map((k) => readStoredLayoutFile(k)));
      const missing = part.frameIndexes.filter((_, k) => !cached[k]);
      if (missing.length > ROLL_MAX_INLINE_FRAMES) {
        return NextResponse.json({ error: "roll_frames_not_ready", missingFrameIndexes: missing }, { status: 409 });
      }
      let built = 0;
      const frames: Array<{ bytes: Uint8Array }> = [];
      for (let k = 0; k < part.frameIndexes.length; k++) {
        let bytes: Uint8Array | null = cached[k] ?? null;
        if (!bytes) {
          bytes = (await buildFramePdf(plan, lines, part.frameIndexes[k]!, "print")).bytes;
          await storeLayoutFile(bytes, `${cutFrameNumberLabel(plan, part.frameIndexes[k]!)}-PRINT.pdf`, "application/pdf", { key: keys[k] });
          built++;
        }
        frames.push({ bytes });
      }
      const rollBytes = await buildCutRollPdf(frames);
      cached.length = 0;
      frames.length = 0;
      const stored = await storeLayoutFile(rollBytes, `${cutRollFileLabel(plan, part)}.pdf`, "application/pdf");
      return NextResponse.json({
        ...stored,
        rollCount: cutFrameRollParts(plan).length,
        frameCount: part.frameIndexes.length,
        builtFrames: built,
        bytes: rollBytes.byteLength,
        ms: Date.now() - t0,
      });
    }

    const frameIndex = body.frameIndex ?? 0;
    if (!plan.frames[frameIndex]) {
      return NextResponse.json({ error: "frame_not_found", frameCount: plan.frames.length }, { status: 404 });
    }
    const frameLabel = cutFrameNumberLabel(plan, frameIndex);
    if (body.kind === "print") {
      // PRINT files are cached under a key of everything they are made of: a
      // second download — and the roll file — reuse them without re-rastering.
      const key = printCacheKey(plan, lines, frameIndex);
      const fileName = `${frameLabel}-PRINT.pdf`;
      if (await storedLayoutFileExists(key)) {
        return NextResponse.json({ ...(await storedLayoutFileUrl(key, fileName)), frameCount: plan.frames.length, cached: true });
      }
      const built = await buildFramePdf(plan, lines, frameIndex, "print");
      const stored = await storeLayoutFile(built.bytes, fileName, "application/pdf", { key });
      return NextResponse.json({
        ...stored,
        frameCount: plan.frames.length,
        cached: false,
        tracedFallbackFiles: built.tracedFallbackFiles,
      });
    }
    const built = await buildFramePdf(plan, lines, frameIndex, "cut");
    const stored = await storeLayoutFile(built.bytes, `${frameLabel}-CUT.pdf`, "application/pdf");
    return NextResponse.json({
      ...stored,
      frameCount: plan.frames.length,
      tracedFallbackFiles: built.tracedFallbackFiles,
    });
  } catch (error) {
    console.error("POST /api/workshop-board/cut-frame-pdf:", error);
    const message = error instanceof Error ? error.message : "Failed to build cut frame PDF";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

/** Cache key of a frame's PRINT pdf: everything the file is made of. */
function printCacheKey(plan: CutFramePlan, lines: Map<string, CutFrameServerLine>, frameIndex: number): string {
  const frame = plan.frames[frameIndex]!;
  const lineIds = [...new Set(frame.placements.map((p) => p.orderLineId))].sort();
  const payload = {
    v: PRINT_CACHE_VERSION,
    w: plan.frameWidthMm,
    len: frame.lengthMm,
    label: cutFrameNumberLabel(plan, frameIndex),
    placements: frame.placements.map((p) => [p.fileId, p.orderLineId, round2(p.xMm), round2(p.yMm), round2(p.widthMm), round2(p.heightMm), p.rotated]),
    groups: frame.groups.map((g) => [g.orderNumber, round2(g.xMm), round2(g.yMm), round2(g.widthMm), round2(g.heightMm)]),
    lines: lineIds.map((id) => {
      const l = lines.get(id)!;
      return [id, l.widthMm, l.heightMm, l.cut];
    }),
    files: frame.fileIds.map((fid) => {
      const p = frame.placements.find((x) => x.fileId === fid)!;
      return [fid, lines.get(p.orderLineId)?.files.get(fid)?.fileUrl ?? ""];
    }),
  };
  const hash = createHash("sha256").update(JSON.stringify(payload)).digest("hex").slice(0, 40);
  return `layouts/cut-frames/${hash}.pdf`;
}

/** PRINT or CUT pdf of one frame of the plan. */
async function buildFramePdf(
  plan: CutFramePlan,
  lines: Map<string, CutFrameServerLine>,
  frameIndex: number,
  kind: "print" | "cut",
): Promise<{ bytes: Uint8Array; tracedFallbackFiles: number }> {
  const frame = plan.frames[frameIndex]!;
  const lineOf = (p: CutFramePlacement): CutFrameServerLine => lines.get(p.orderLineId)!;
  const artworkSizeMm = (p: CutFramePlacement) => {
    const l = lineOf(p);
    return { widthMm: l.widthMm, heightMm: l.heightMm };
  };
  // Pixels are needed for the print, and for the cut only when a line is «traced».
  const needPixels = kind === "print" || frame.placements.some((p) => lineOf(p).cut.shape === "traced");
  const lineOfFile = new Map<string, CutFrameServerLine>();
  for (const p of frame.placements) lineOfFile.set(p.fileId, lineOf(p));

  const prepared = new Map<string, PreparedCutArtwork>();
  if (needPixels) {
    const fileIds = frame.fileIds.filter((id) => kind === "print" || lineOfFile.get(id)!.cut.shape === "traced");
    await mapLimit(fileIds, FILE_READ_CONCURRENCY, async (fileId) => {
      const line = lineOfFile.get(fileId)!;
      const file = line.files.get(fileId);
      if (!file) throw new Error(`File not found: ${fileId}`);
      const buffer = await readOrderFileBuffer(file.fileUrl);
      if (!buffer || buffer.byteLength === 0) throw new Error(`Could not load file: ${file.fileName}`);
      prepared.set(fileId, await prepareCutArtwork(buffer, file.fileName, line, line.cut, { needArtwork: kind === "print" }));
    });
  }
  const cutPath = (p: CutFramePlacement): PathOp[] =>
    prepared.get(p.fileId)?.cutPath ?? analyticContourPath(lineOf(p).widthMm, lineOf(p).heightMm, lineOf(p).cut, "cut");
  const outlinePath = (p: CutFramePlacement): PathOp[] | null =>
    lineOf(p).cut.outline
      ? (prepared.get(p.fileId)?.edgePath ?? analyticContourPath(lineOf(p).widthMm, lineOf(p).heightMm, lineOf(p).cut, "edge"))
      : null;
  const common = { plan, frameIndex, frameLabel: cutFrameNumberLabel(plan, frameIndex), artworkSizeMm, cutPath, outlinePath };
  const bytes =
    kind === "print"
      ? await buildCutFramePrintPdf({
          ...common,
          getArtwork: async (fileId) => {
            const a = prepared.get(fileId);
            if (!a) throw new Error(`Artwork not prepared: ${fileId}`);
            return a.artwork;
          },
        })
      : await buildCutFrameCutPdf(common);
  return { bytes, tracedFallbackFiles: [...prepared.values()].filter((a) => a.tracedFallback).length };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
