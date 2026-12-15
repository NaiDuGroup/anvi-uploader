/**
 * «Резка по контуру»: PRINT / CUT pdf of one cut frame, built on the server
 * from the stored order files. PRINT files are cached under a key of
 * everything they are made of (layouts/cut-frames/<hash>.pdf, 30-day
 * lifecycle with the other layouts): a second download and the roll layout
 * («Собрать макет», frames as tiles) reuse them without re-rastering.
 */
import { createHash } from "node:crypto";
import { analyticContourPath, type PathOp } from "./contourGeometry";
import { prepareCutArtwork, type PreparedCutArtwork } from "./cutFrameArtwork";
import { buildCutFrameCutPdf, buildCutFramePrintPdf } from "./cutFramePdf";
import type { CutFrameServerLine } from "./cutFramePlanServer";
import { cutFrameNumberLabel, type CutFramePlacement, type CutFramePlan } from "./lfCutFrames";
import { readOrderFileBuffer } from "./readOrderFileBuffer";
import { LayoutFileLoadError } from "./layoutRouteErrors";
import { readStoredLayoutFile, storeLayoutFile, storedLayoutFileExists } from "./storeRollLayoutPdf";

/** Files of one frame read from storage at once. */
const FILE_READ_CONCURRENCY = 8;
/** Bump when the PRINT output changes for the same plan (invalidates cached frames). */
const PRINT_CACHE_VERSION = 1;

export async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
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

/** Cache key of a frame's PRINT pdf: everything the file is made of. */
export function cutFramePrintCacheKey(plan: CutFramePlan, lines: Map<string, CutFrameServerLine>, frameIndex: number): string {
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
export async function buildCutFramePdfBytes(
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
      if (!file) throw new LayoutFileLoadError(fileId, line.orderNumber);
      const buffer = await readOrderFileBuffer(file.fileUrl).catch((err: unknown) => {
        console.error("[cut-frame-pdf] file read failed", { orderNumber: line.orderNumber, fileName: file.fileName, error: err });
        return null;
      });
      if (!buffer || buffer.byteLength === 0) throw new LayoutFileLoadError(file.fileName, line.orderNumber);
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


/** Cached PRINT pdf of a frame, or null when it was never built (or expired). */
export async function readCachedCutFramePrint(
  plan: CutFramePlan,
  lines: Map<string, CutFrameServerLine>,
  frameIndex: number,
): Promise<Uint8Array | null> {
  return readStoredLayoutFile(cutFramePrintCacheKey(plan, lines, frameIndex));
}

/** PRINT pdf of a frame: from the cache, else built now and cached. */
export async function ensureCutFramePrint(
  plan: CutFramePlan,
  lines: Map<string, CutFrameServerLine>,
  frameIndex: number,
): Promise<{ key: string; fileName: string; cached: boolean; tracedFallbackFiles: number; bytes: Uint8Array | null }> {
  const key = cutFramePrintCacheKey(plan, lines, frameIndex);
  const fileName = `${cutFrameNumberLabel(plan, frameIndex)}-PRINT.pdf`;
  if (await storedLayoutFileExists(key)) return { key, fileName, cached: true, tracedFallbackFiles: 0, bytes: null };
  const built = await buildCutFramePdfBytes(plan, lines, frameIndex, "print");
  await storeLayoutFile(built.bytes, fileName, "application/pdf", { key });
  return { key, fileName, cached: false, tracedFallbackFiles: built.tracedFallbackFiles, bytes: built.bytes };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
