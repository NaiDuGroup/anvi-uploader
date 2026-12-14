import { resolveGalleryWrapCm } from "./lfLayoutBorder";
import type { LargeFormatLineData } from "./types";

/**
 * «Край холста»: what fills the 4 cm a canvas piece folds over its stretcher —
 * a mirror of the picture (default) or plain white. The margin itself, and so
 * the roll use and the price, is the same for both. Pure and client-safe.
 */
export const LF_CANVAS_EDGES = ["mirror", "white"] as const;
export type LfCanvasEdge = (typeof LF_CANVAS_EDGES)[number];

/** Materials that have the choice: the ones with a wrap margin (canvas). */
export function isLfCanvasMaterial(materialName: string | null | undefined): boolean {
  return resolveGalleryWrapCm(materialName) > 0;
}

/** Edge of a stored line; null when the line is not canvas (a stray value is ignored). */
export function lfLineCanvasEdge(
  data: Pick<LargeFormatLineData, "materialSnapshot" | "canvasEdge"> | null | undefined,
): LfCanvasEdge | null {
  if (!data || !isLfCanvasMaterial(data.materialSnapshot?.name)) return null;
  return data.canvasEdge === "white" ? "white" : "mirror";
}

/** Line data with the chosen edge: stored only as «white» on canvas, otherwise the key is absent. */
export function withLfCanvasEdge(
  data: LargeFormatLineData,
  edge: LfCanvasEdge | null | undefined,
): LargeFormatLineData {
  if (edge === "white" && isLfCanvasMaterial(data.materialSnapshot.name)) {
    return data.canvasEdge === "white" ? data : { ...data, canvasEdge: "white" };
  }
  if (!("canvasEdge" in data)) return data;
  const { canvasEdge: _drop, ...rest } = data;
  void _drop;
  return rest;
}

/**
 * Margins of a canvas layout for the PDF builder, decided tile by tile so white
 * and mirrored pieces can share a roll. Empty for materials without a wrap.
 */
export function canvasEdgeTileMargins(
  tileIds: Iterable<string>,
  galleryWrapCm: number,
  edgeOf: (tileId: string) => LfCanvasEdge | null,
): { galleryWrapCmByTileId?: ReadonlyMap<string, number>; whiteEdgeCmByTileId?: ReadonlyMap<string, number> } {
  if (galleryWrapCm <= 0) return {};
  const mirror = new Map<string, number>();
  const white = new Map<string, number>();
  for (const id of tileIds) (edgeOf(id) === "white" ? white : mirror).set(id, galleryWrapCm);
  return { galleryWrapCmByTileId: mirror, whiteEdgeCmByTileId: white };
}
