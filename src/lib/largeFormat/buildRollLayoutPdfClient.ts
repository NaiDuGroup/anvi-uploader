import type { GroupTilePackPlacement } from "./groupTilePack";
import type { LfEyeletMarks } from "./lfEyeletMarks";
import {
  buildRollLayoutPdfBuffer,
  buildSheetLayoutPdfBuffer,
  type RollLayoutPdfAssetInput,
} from "./rollLayoutPdfCore";

/** A piece of the studio's own artwork («Для остатков») on the layout. */
export interface LayoutFillerTile {
  tileId: string;
  designId: string;
  title: string;
  fileName: string;
}

/** The file of a filler design is not in the storage (or cannot be read). */
export class FillerFileLoadError extends Error {
  constructor(readonly title: string) {
    super(`Could not download filler: ${title}`);
    this.name = "FillerFileLoadError";
  }
}

export interface BuildRollLayoutPdfClientInput {
  printableWidthCm: number;
  totalAlongCm: number;
  placements: readonly GroupTilePackPlacement[];
  tiles: ReadonlyArray<{ tileId: string; fileId: string }>;
  fileNamesById: ReadonlyMap<string, string>;
  /** White margin (cm) per tile id (e.g. BANNER MATT → 4 cm). */
  borderCmByTileId?: ReadonlyMap<string, number>;
  /** Banner eyelets to mark, per tile id. */
  eyeletMarksByTileId?: ReadonlyMap<string, LfEyeletMarks>;
  fillers?: readonly LayoutFillerTile[];
}

/**
 * Downloads print files on demand for a layout PDF. A file is dropped from the
 * cache once its last copy is fetched, so several multi-hundred-MB banners are
 * not all held at once.
 */
function browserAssetLoader(
  placements: readonly GroupTilePackPlacement[],
  tiles: ReadonlyArray<{ tileId: string; fileId: string }>,
  fileNamesById: ReadonlyMap<string, string>,
): {
  getAsset: (tileId: string) => Promise<RollLayoutPdfAssetInput>;
  releaseAssets: () => void;
} {
  const tileToFileId = new Map(tiles.map((t) => [t.tileId, t.fileId]));
  const fileCache = new Map<string, Uint8Array>();
  const usesLeft = new Map<string, number>();
  for (const p of placements) {
    const fileId = tileToFileId.get(p.tileId);
    if (fileId) usesLeft.set(fileId, (usesLeft.get(fileId) ?? 0) + 1);
  }
  return {
    getAsset: async (tileId) => {
      const fileId = tileToFileId.get(tileId);
      if (!fileId) {
        throw new Error(`No file mapped for tile ${tileId}`);
      }
      const fileName = fileNamesById.get(fileId);
      if (!fileName) {
        throw new Error(`Unknown file id ${fileId}`);
      }
      let buffer = fileCache.get(fileId);
      if (!buffer) {
        const res = await fetch(`/api/download/${fileId}`);
        if (!res.ok) {
          throw new Error(`Could not download ${fileName} (HTTP ${res.status})`);
        }
        buffer = new Uint8Array(await res.arrayBuffer());
        fileCache.set(fileId, buffer);
      }
      const left = (usesLeft.get(fileId) ?? 1) - 1;
      usesLeft.set(fileId, left);
      if (left <= 0) fileCache.delete(fileId);
      return { tileId, fileName, buffer };
    },
    releaseAssets: () => fileCache.clear(),
  };
}

/**
 * Assemble the roll PDF in the browser — avoids Vercel memory/response limits
 * for multi-hundred-MB wide-format banners.
 */
export async function buildRollLayoutPdfInBrowser(
  input: BuildRollLayoutPdfClientInput,
): Promise<Uint8Array> {
  const client = browserAssetLoader(input.placements, input.tiles, input.fileNamesById);
  const fillerByTile = new Map((input.fillers ?? []).map((f) => [f.tileId, f]));
  const fillerFiles = new Map<string, Uint8Array>();
  return buildRollLayoutPdfBuffer({
    printableWidthCm: input.printableWidthCm,
    totalAlongCm: input.totalAlongCm,
    placements: input.placements,
    borderCmByTileId: input.borderCmByTileId,
    eyeletMarksByTileId: input.eyeletMarksByTileId,
    getAsset: async (tileId) => {
      const filler = fillerByTile.get(tileId);
      if (!filler) return client.getAsset(tileId);
      let buffer = fillerFiles.get(filler.designId);
      if (!buffer) {
        const res = await fetch(`/api/admin/library/fillers/${filler.designId}/file?download=1`).catch(() => null);
        if (!res?.ok) throw new FillerFileLoadError(filler.title);
        buffer = new Uint8Array(await res.arrayBuffer());
        fillerFiles.set(filler.designId, buffer);
      }
      return { tileId, fileName: filler.fileName, buffer };
    },
    releaseAssets: () => {
      client.releaseAssets();
      fillerFiles.clear();
    },
  });
}

export interface BuildSheetLayoutPdfClientInput {
  sheetWidthCm: number;
  sheetHeightCm: number;
  /** Pieces per sheet (sheet coordinates); one PDF page each. */
  sheets: ReadonlyArray<readonly GroupTilePackPlacement[]>;
  tiles: ReadonlyArray<{ tileId: string; fileId: string }>;
  fileNamesById: ReadonlyMap<string, string>;
  borderCmByTileId?: ReadonlyMap<string, number>;
}

/** Sheet layout PDF (one page per sheet, page = sheet size) assembled in the browser. */
export async function buildSheetLayoutPdfInBrowser(
  input: BuildSheetLayoutPdfClientInput,
): Promise<Uint8Array> {
  return buildSheetLayoutPdfBuffer({
    sheetWidthCm: input.sheetWidthCm,
    sheetHeightCm: input.sheetHeightCm,
    sheets: input.sheets,
    borderCmByTileId: input.borderCmByTileId,
    ...browserAssetLoader(input.sheets.flat(), input.tiles, input.fileNamesById),
  });
}
