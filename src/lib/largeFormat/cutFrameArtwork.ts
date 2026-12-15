/**
 * «Резка по контуру» (Oracal frames): artwork + cut contour of one sticker
 * file — the shared cut-by-shape module (`@/lib/cutContour/artwork`) with the
 * line's cut options. Shape «traced» follows the artwork's alpha (inset
 * inward); without transparency (JPEG, opaque PNG, PDF) the rectangle is cut.
 */
import { prepareCutArtwork as prepareShared, type PreparedCutArtwork } from "@/lib/cutContour/artwork";
import { analyticContourPath } from "./contourGeometry";
import { lfContourCutGeometry } from "./lfContourCut";
import type { LfContourCutInput } from "./lfContourCutTypes";

export { CUT_ARTWORK_JPEG_QUALITY, CUT_ARTWORK_PPI, type PreparedCutArtwork } from "@/lib/cutContour/artwork";

export async function prepareCutArtwork(
  buffer: Buffer,
  fileName: string,
  sizeMm: { widthMm: number; heightMm: number },
  cut: Pick<LfContourCutInput, "shape" | "radiusMm" | "insetMm">,
  opts: { needArtwork: boolean },
): Promise<PreparedCutArtwork> {
  return prepareShared(
    buffer,
    fileName,
    sizeMm,
    {
      analyticCut: analyticContourPath(sizeMm.widthMm, sizeMm.heightMm, cut, "cut"),
      analyticEdge: analyticContourPath(sizeMm.widthMm, sizeMm.heightMm, cut, "edge"),
      trace: cut.shape === "traced" ? { offsetMm: lfContourCutGeometry(cut).insetMm } : null,
    },
    opts,
  );
}
