import type { FileMetaJson } from "@/lib/files/fileMetaFormat";
import { shouldTurnArtworkInSlot, type ArtworkSlot } from "./artworkTurn";

/**
 * Roll layout preflight: the PDF stretches every file over its tile, so a file
 * whose proportions differ from the ordered size comes out distorted. A file
 * that merely lies the other way is turned (same rule as the PDF builder) and
 * is fine. The planner warns about the rest before anything is downloaded.
 */

/** Stretch (%) from which a tile is flagged: circles, faces and logos start to look off. */
export const LF_ARTWORK_STRETCH_WARN_PCT = 2;
/** From here the distortion is plain to see: the flag turns red. */
export const LF_ARTWORK_STRETCH_STRONG_PCT = 10;

export type LfStretchLevel = "none" | "warn" | "strong";

export function lfStretchLevel(stretchPct: number): LfStretchLevel {
  if (stretchPct >= LF_ARTWORK_STRETCH_STRONG_PCT) return "strong";
  if (stretchPct > LF_ARTWORK_STRETCH_WARN_PCT) return "warn";
  return "none";
}

/** Artwork proportions from its file facts: pixels for a raster, the page (trim box) for a PDF. */
export function artworkShape(
  meta: FileMetaJson | null | undefined,
): { width: number; height: number } | null {
  if (!meta || meta.metaStatus !== "ok") return null;
  const width = meta.pixelWidth ?? meta.widthMm;
  const height = meta.pixelHeight ?? meta.heightMm;
  return width && height && width > 0 && height > 0 ? { width, height } : null;
}

export interface LfArtworkFit {
  /** The file lies the other way than its tile and gets a quarter turn. */
  turned: boolean;
  /** How much the picture is stretched to fill the tile, % (0 = exact proportions). */
  stretchPct: number;
}

/**
 * How the roll PDF draws a file in its tile. `face` is the printed picture in
 * the placement's orientation: the tile minus its white border / canvas wrap.
 */
export function lfArtworkFit(
  shape: { width: number; height: number },
  face: ArtworkSlot,
): LfArtworkFit {
  const turned = shouldTurnArtworkInSlot(shape.width, shape.height, face);
  const imgAspect = turned ? shape.height / shape.width : shape.width / shape.height;
  const faceAspect = face.widthCm / face.heightCm;
  const stretchPct = (Math.exp(Math.abs(Math.log(imgAspect / faceAspect))) - 1) * 100;
  return { turned, stretchPct };
}

/** Margins a planner tile adds around the face on every side (see `prepareTiles`). */
export interface LayoutTileMargins {
  borderCm: number;
  galleryWrapCm: number;
}

export interface LayoutArtworkFits {
  /** Per tile with a checked file. */
  byTileId: Map<string, LfArtworkFit>;
  /** Files whose facts are still loading. */
  loadingFileIds: Set<string>;
  /** Files whose proportions cannot be read (unsupported format, missing from storage). */
  uncheckedFileIds: Set<string>;
}

/**
 * Fit of every placed tile's file. `metaByFileId` lacks a file while its facts
 * load; `null` means nothing is known about it.
 */
export function layoutArtworkFits(input: {
  placements: ReadonlyArray<ArtworkSlot & { tileId: string }>;
  tiles: ReadonlyMap<string, LayoutTileMargins>;
  fileIdByTileId: ReadonlyMap<string, string>;
  metaByFileId: ReadonlyMap<string, FileMetaJson | null>;
}): LayoutArtworkFits {
  const out: LayoutArtworkFits = {
    byTileId: new Map(),
    loadingFileIds: new Set(),
    uncheckedFileIds: new Set(),
  };
  for (const p of input.placements) {
    const fileId = input.fileIdByTileId.get(p.tileId);
    const tile = input.tiles.get(p.tileId);
    if (!fileId || !tile) continue;
    if (!input.metaByFileId.has(fileId)) {
      out.loadingFileIds.add(fileId);
      continue;
    }
    const shape = artworkShape(input.metaByFileId.get(fileId));
    if (!shape) {
      out.uncheckedFileIds.add(fileId);
      continue;
    }
    const marginCm = tile.borderCm + tile.galleryWrapCm;
    const face = {
      widthCm: p.widthCm - 2 * marginCm,
      heightCm: p.heightCm - 2 * marginCm,
      rotated: p.rotated,
    };
    if (!(face.widthCm > 0) || !(face.heightCm > 0)) continue;
    out.byTileId.set(p.tileId, lfArtworkFit(shape, face));
  }
  return out;
}
