/**
 * «Резка по контуру»: artwork of one sticker file for the cut-frame PRINT pdf
 * and, for shape «traced», its contour. Server-only (sharp).
 *
 * Rasters: EXIF-normalised, turned 90° when the file is stored the other way
 * round than the ordered size, alpha flattened onto white, at most 300 ppi of
 * the ordered size, JPEG q 92. PDF artwork: its first page, embedded as is.
 */
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import { analyticContourPath, polygonPath, type PathOp } from "./contourGeometry";
import { traceAlphaContours } from "./contourTrace";
import type { CutFrameArtwork } from "./cutFramePdf";
import { lfContourCutGeometry } from "./lfContourCut";
import type { LfContourCutInput } from "./lfContourCutTypes";
import { detectAssetKind } from "./rollLayoutPdfCore";

const SHARP_OPTS = { limitInputPixels: false, failOn: "none" as const };
export const CUT_ARTWORK_PPI = 300;
export const CUT_ARTWORK_JPEG_QUALITY = 92;

/** Stored the other way round: its aspect is closer to height × width than to width × height. */
function isSwapped(imgW: number, imgH: number, wMm: number, hMm: number): boolean {
  if (imgW <= 0 || imgH <= 0 || Math.abs(wMm - hMm) < 1e-6) return false;
  const a = imgW / imgH;
  return Math.abs(Math.log(a / (hMm / wMm))) < Math.abs(Math.log(a / (wMm / hMm)));
}

export interface PreparedCutArtwork {
  artwork: CutFrameArtwork;
  /** Piece-local paths (mm): the cut line and the sticker edge. */
  cutPath: PathOp[];
  edgePath: PathOp[];
  /** Traced shape fell back to the rectangle (no transparency / vector file). */
  tracedFallback: boolean;
}

/**
 * Prepare one file of a cut line: the artwork to embed and, for «traced»,
 * the contour from its alpha. Analytic shapes need no pixels for the path.
 */
export async function prepareCutArtwork(
  buffer: Buffer,
  fileName: string,
  sizeMm: { widthMm: number; heightMm: number },
  cut: Pick<LfContourCutInput, "shape" | "radiusMm" | "insetMm">,
  opts: { needArtwork: boolean },
): Promise<PreparedCutArtwork> {
  const { widthMm, heightMm } = sizeMm;
  const kind = detectAssetKind(buffer, fileName);
  const rectCut = analyticContourPath(widthMm, heightMm, cut, "cut");
  const rectEdge = analyticContourPath(widthMm, heightMm, cut, "edge");

  if (kind === "pdf") {
    let swapped = false;
    if (opts.needArtwork) {
      const src = await PDFDocument.load(buffer, { ignoreEncryption: true, updateMetadata: false });
      const pg = src.getPage(0);
      const { width, height } = pg.getSize();
      swapped = isSwapped(width, height, widthMm, heightMm);
    }
    return {
      artwork: { kind: "pdf", bytes: buffer, swapped },
      cutPath: rectCut,
      edgePath: rectEdge,
      tracedFallback: cut.shape === "traced",
    };
  }
  if (!kind) throw new Error(`Unsupported file type: ${fileName}`);

  // Normalised raster in the ordered orientation (alpha kept for the tracer).
  const meta = await sharp(buffer, SHARP_OPTS).metadata();
  // EXIF orientations 5–8 swap width and height.
  const exifSwap = (meta.orientation ?? 1) >= 5;
  const srcW = (exifSwap ? meta.height : meta.width) ?? 0;
  const srcH = (exifSwap ? meta.width : meta.height) ?? 0;
  const swapped = isSwapped(srcW, srcH, widthMm, heightMm);
  let base = sharp(buffer, SHARP_OPTS).rotate();
  if (swapped) base = sharp(await base.toBuffer(), SHARP_OPTS).rotate(90);
  const maxW = Math.max(1, Math.round((widthMm / 25.4) * CUT_ARTWORK_PPI));
  const maxH = Math.max(1, Math.round((heightMm / 25.4) * CUT_ARTWORK_PPI));
  const normalized = await base
    .toColourspace("srgb")
    .resize(maxW, maxH, { fit: "inside", withoutEnlargement: true })
    .png()
    .toBuffer();

  let cutPath = rectCut;
  let edgePath = rectEdge;
  let tracedFallback = false;
  if (cut.shape === "traced") {
    const traced = await traceAlphaContours(normalized, widthMm, heightMm, lfContourCutGeometry(cut).insetMm);
    if (traced) {
      cutPath = polygonPath(traced.cut);
      edgePath = polygonPath(traced.edge);
    } else {
      tracedFallback = true;
    }
  }

  let artwork: CutFrameArtwork = { kind: "jpeg", bytes: new Uint8Array() };
  if (opts.needArtwork) {
    const jpeg = await sharp(normalized, SHARP_OPTS)
      .flatten({ background: { r: 255, g: 255, b: 255 } })
      .jpeg({ quality: CUT_ARTWORK_JPEG_QUALITY, chromaSubsampling: "4:4:4" })
      .toBuffer();
    artwork = { kind: "jpeg", bytes: jpeg };
  }
  return { artwork, cutPath, edgePath, tracedFallback };
}
