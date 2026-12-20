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
import { readStoredLayoutFile, storeLayoutFile } from "@/lib/largeFormat/storeRollLayoutPdf";
import { pdfFirstPageToPng } from "@/lib/sheetProduct/pdfArtworkToPng";
import { SWAP_TURN_DEG, detectCutArtworkKind, isAspectMismatch, isSwapped, traceCutFile } from "./artwork";
import { cutPixelBudget } from "./pixelBudget";
import { simplifyClosed, type TraceFallbackReason } from "./trace";

const PREVIEW_CACHE_VERSION = 4;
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
  /** Traced: parts thinner than 1 mm cut with a white border. */
  thinPartsWidened: boolean;
  /** Traced: an opaque near-white background was keyed out. */
  backgroundRemoved: boolean;
  /** The file's proportions differ from the ordered size (> 3 %): stretched. */
  aspectMismatch: boolean;
}

type CachedPreview = Omit<CutFilePreview, "fileId" | "fileName">;

function cacheKey(fileUrl: string, widthMm: number, heightMm: number, offsetMm: number | null, mergeGapMm?: number): string {
  const payload = JSON.stringify([PREVIEW_CACHE_VERSION, fileUrl, widthMm, heightMm, offsetMm, ...(mergeGapMm != null ? [mergeGapMm] : [])]);
  return `layouts/cut-previews/${createHash("sha256").update(payload).digest("hex").slice(0, 40)}.json`;
}

async function thumbDataUrl(
  buffer: Buffer,
  fileName: string,
  widthMm: number,
  heightMm: number,
): Promise<{ thumb: string | null; aspectMismatch: boolean }> {
  try {
    const kind = detectCutArtworkKind(buffer, fileName);
    if (!kind) return { thumb: null, aspectMismatch: false };
    const meta = kind === "pdf" ? null : await sharp(buffer, SHARP_OPTS).metadata();
    const cost = meta ? Math.max(1, (meta.width ?? 0) * (meta.height ?? 0)) : CUT_PREVIEW_THUMB_PX * CUT_PREVIEW_THUMB_PX * 16;
    return await cutPixelBudget.run(cost, async () => {
      const src =
        kind === "pdf"
          ? await pdfFirstPageToPng(buffer, CUT_PREVIEW_THUMB_PX * 2)
          : kind === "svg"
            ? await sharp(buffer, { ...SHARP_OPTS, density: 150 }).png().toBuffer()
            : buffer;
      const upright = await sharp(src, SHARP_OPTS).rotate().toBuffer({ resolveWithObject: true });
      const aspectMismatch = isAspectMismatch(upright.info.width, upright.info.height, widthMm, heightMm);
      let img = sharp(upright.data, SHARP_OPTS);
      // Turned into the ordered orientation as the PRINT pdf turns it.
      if (isSwapped(upright.info.width, upright.info.height, widthMm, heightMm)) img = img.rotate(SWAP_TURN_DEG);
      const webp = await img
        .resize(CUT_PREVIEW_THUMB_PX, CUT_PREVIEW_THUMB_PX, { fit: "inside", withoutEnlargement: true })
        .webp({ quality: 70, alphaQuality: 80 })
        .toBuffer();
      return { thumb: `data:image/webp;base64,${webp.toString("base64")}`, aspectMismatch };
    });
  } catch {
    return { thumb: null, aspectMismatch: false };
  }
}

/** Preview of one stored file at its ordered size; `trace` null = analytic shape (thumbnail only). */
export async function cutFilePreview(
  file: { id: string; fileName: string; fileUrl: string },
  sizeMm: { widthMm: number; heightMm: number },
  trace: { offsetMm: number; mergeGapMm?: number } | null,
): Promise<CutFilePreview> {
  const key = cacheKey(file.fileUrl, sizeMm.widthMm, sizeMm.heightMm, trace?.offsetMm ?? null, trace?.mergeGapMm);
  const cached = await readStoredLayoutFile(key).catch(() => null);
  if (cached) {
    try {
      const c = JSON.parse(cached.toString("utf8")) as CachedPreview;
      return { fileId: file.id, fileName: file.fileName, ...c };
    } catch {
      /* rebuild */
    }
  }
  const empty = { thinPartsWidened: false, backgroundRemoved: false, aspectMismatch: false };
  const buffer = await readOrderFileBuffer(file.fileUrl).catch(() => null);
  if (!buffer || buffer.byteLength === 0) {
    return { fileId: file.id, fileName: file.fileName, thumb: null, cutD: null, fallbackReason: trace ? "unreadable" : null, ...empty };
  }
  let cutD: string | null = null;
  let fallbackReason: CutFilePreview["fallbackReason"] = null;
  let thinPartsWidened = false;
  let backgroundRemoved = false;
  if (trace) {
    const t = await traceCutFile(buffer, file.fileName, sizeMm, trace.offsetMm, { mergeGapMm: trace.mergeGapMm }).catch(() => null);
    if (t?.ok) {
      cutD = t.contours.cut.map((l) => pathToSvgD(polygonPath(simplifyClosed(l, CUT_PREVIEW_SIMPLIFY_MM)))).join("");
      thinPartsWidened = t.contours.thinPartsWidened;
      backgroundRemoved = t.contours.backgroundRemoved;
    } else {
      fallbackReason = t ? t.reason : "unreadable";
    }
  }
  const { thumb, aspectMismatch } = await thumbDataUrl(buffer, file.fileName, sizeMm.widthMm, sizeMm.heightMm);
  const out: CachedPreview = { thumb, cutD, fallbackReason, thinPartsWidened, backgroundRemoved, aspectMismatch };
  await storeLayoutFile(Buffer.from(JSON.stringify(out)), "cut-preview.json", "application/json", { key }).catch((error) =>
    console.error("[cut-preview] cache write failed", error),
  );
  return { fileId: file.id, fileName: file.fileName, ...out };
}
