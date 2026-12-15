/**
 * Board previews of cut-by-shape pieces: a small thumbnail of the artwork
 * in the ordered orientation (transparency kept) and the cut line as an SVG
 * path (piece-local mm, simplified for the screen) — the same trace the
 * CUT pdf uses. Cached per (stored file, size, offset) under
 * `layouts/cut-previews/` (30-day lifecycle with the other layouts).
 * Server-only (sharp).
 */
import { createHash } from "node:crypto";
import sharp from "sharp";
import { pathToSvgD, polygonPath } from "@/lib/largeFormat/contourGeometry";
import { readOrderFileBuffer } from "@/lib/largeFormat/readOrderFileBuffer";
import { detectAssetKind } from "@/lib/largeFormat/rollLayoutPdfCore";
import { readStoredLayoutFile, storeLayoutFile } from "@/lib/largeFormat/storeRollLayoutPdf";
import { pdfFirstPageToPng } from "@/lib/sheetProduct/pdfArtworkToPng";
import { isSwapped, traceCutFile } from "./artwork";
import { simplifyClosed, type TraceFallbackReason } from "./trace";

const PREVIEW_CACHE_VERSION = 1;
export const CUT_PREVIEW_THUMB_PX = 320;
/** Screen simplification of the traced line (mm). */
export const CUT_PREVIEW_SIMPLIFY_MM = 0.4;
const SHARP_OPTS = { limitInputPixels: false, failOn: "none" as const };

export interface CutFilePreview {
  fileId: string;
  fileName: string;
  /** WebP data URL in the ordered orientation; null when the file cannot be rendered. */
  thumb: string | null;
  /** Traced cut line (piece-local mm SVG `d`); null = the analytic shape is cut. */
  cutD: string | null;
  /** A trace was asked for but the analytic shape is cut. */
  fallbackReason: TraceFallbackReason | "unreadable" | null;
}

function cacheKey(fileUrl: string, widthMm: number, heightMm: number, offsetMm: number | null): string {
  const payload = JSON.stringify([PREVIEW_CACHE_VERSION, fileUrl, widthMm, heightMm, offsetMm]);
  return `layouts/cut-previews/${createHash("sha256").update(payload).digest("hex").slice(0, 40)}.json`;
}

async function thumbDataUrl(buffer: Buffer, fileName: string, widthMm: number, heightMm: number): Promise<string | null> {
  try {
    const kind = detectAssetKind(buffer, fileName);
    if (!kind) return null;
    const src = kind === "pdf" ? await pdfFirstPageToPng(buffer, CUT_PREVIEW_THUMB_PX * 2) : buffer;
    const upright = await sharp(src, SHARP_OPTS).rotate().toBuffer({ resolveWithObject: true });
    let img = sharp(upright.data, SHARP_OPTS);
    if (isSwapped(upright.info.width, upright.info.height, widthMm, heightMm)) img = img.rotate(90);
    const webp = await img
      .resize(CUT_PREVIEW_THUMB_PX, CUT_PREVIEW_THUMB_PX, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 70, alphaQuality: 80 })
      .toBuffer();
    return `data:image/webp;base64,${webp.toString("base64")}`;
  } catch {
    return null;
  }
}

/** Preview of one stored file at its ordered size; `trace` null = analytic shape (thumbnail only). */
export async function cutFilePreview(
  file: { id: string; fileName: string; fileUrl: string },
  sizeMm: { widthMm: number; heightMm: number },
  trace: { offsetMm: number } | null,
): Promise<CutFilePreview> {
  const key = cacheKey(file.fileUrl, sizeMm.widthMm, sizeMm.heightMm, trace?.offsetMm ?? null);
  const cached = await readStoredLayoutFile(key).catch(() => null);
  if (cached) {
    try {
      const c = JSON.parse(cached.toString("utf8")) as Omit<CutFilePreview, "fileId" | "fileName">;
      return { fileId: file.id, fileName: file.fileName, thumb: c.thumb, cutD: c.cutD, fallbackReason: c.fallbackReason };
    } catch {
      /* rebuild */
    }
  }
  const buffer = await readOrderFileBuffer(file.fileUrl).catch(() => null);
  if (!buffer || buffer.byteLength === 0) {
    return { fileId: file.id, fileName: file.fileName, thumb: null, cutD: null, fallbackReason: trace ? "unreadable" : null };
  }
  let cutD: string | null = null;
  let fallbackReason: CutFilePreview["fallbackReason"] = null;
  if (trace) {
    const t = await traceCutFile(buffer, file.fileName, sizeMm, trace.offsetMm).catch(() => null);
    if (t?.ok) {
      cutD = t.contours.cut.map((l) => pathToSvgD(polygonPath(simplifyClosed(l, CUT_PREVIEW_SIMPLIFY_MM)))).join("");
    } else {
      fallbackReason = t ? t.reason : "unreadable";
    }
  }
  const thumb = await thumbDataUrl(buffer, file.fileName, sizeMm.widthMm, sizeMm.heightMm);
  const out = { thumb, cutD, fallbackReason };
  await storeLayoutFile(Buffer.from(JSON.stringify(out)), "cut-preview.json", "application/json", { key }).catch((error) =>
    console.error("[cut-preview] cache write failed", error),
  );
  return { fileId: file.id, fileName: file.fileName, ...out };
}
