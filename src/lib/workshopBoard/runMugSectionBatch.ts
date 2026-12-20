"use strict";

/**
 * "Assemble & send to workshop" button on the mug section of
 * `/admin/workshop-board`: A4 mug sheets through the shared
 * `runSheetSectionBatch` (fetch → compose → warnings to confirm → one PDF →
 * line statuses → history). A file turned a quarter (its top may be on either
 * side) and a letterboxed file are named to the operator before the download.
 */

import {
  composeMugSheetPng,
  type MugSheetTileTurn,
  type MugSheetTileWarning,
} from "@/lib/mug/composeMugSheetPng";
import { buildMugSheetsPdf, buildMugSheetsPdfFileName } from "@/lib/mug/buildMugSheetsPdf";
import { freshMugTiles, packMugTilesIntoSheets, type MugBatchTileFromSection } from "./mugBatchFromSection";
import { fetchBoardSection } from "./fetchBoardSection";
import { subcategorySection } from "./types";
import {
  runSheetSectionBatch,
  type MugBatchProgress,
  type MugBatchRunResult,
  type SheetBatchProduct,
  type SheetTileWarning,
} from "./runSheetSectionBatch";

export type { MugBatchProgress, MugBatchRunResult, MugBatchStage } from "./runSheetSectionBatch";

/**
 * What the operator must see about one composed sheet, named by its tiles:
 * every turned file (its top may be on either side) and every letterboxed one.
 */
export function mugSheetWarnings(
  sheet: readonly MugBatchTileFromSection[],
  composed: { turned: readonly MugSheetTileTurn[]; warnings: readonly MugSheetTileWarning[] },
): SheetTileWarning[] {
  const named = (index: number) => {
    const tile = sheet[index]!;
    return {
      orderNumber: tile.orderNumber,
      orderLineId: tile.orderLineId,
      fileId: tile.file.id,
      fileName: tile.file.fileName,
      ...(tile.printSize ? { printSize: tile.printSize } : {}),
    };
  };
  return [
    ...composed.turned.map((t) => ({ ...named(t.index), kind: "turned" as const, direction: t.direction })),
    ...composed.warnings.map((w) => ({ ...named(w.index), kind: "letterbox" as const, aspectRatio: w.aspectRatio })),
  ];
}

const MUG_SHEETS: SheetBatchProduct<MugBatchTileFromSection> = {
  historyKind: "mug",
  split: packMugTilesIntoSheets,
  startBook: () => {
    const pages: Uint8Array[] = [];
    /** Sheets already composed, by the files on them: copies of one design are not drawn again. */
    const composed = new Map<
      string,
      { png: Uint8Array; turned: MugSheetTileTurn[]; warnings: MugSheetTileWarning[] }
    >();
    return {
      add: async (files, sheet) => {
        const key = JSON.stringify(sheet.map((t) => [t.file.id, t.printSize ?? null]));
        let page = composed.get(key);
        if (!page) {
          // Each file at its own print size: a sheet may hold mugs of two sizes.
          const designSizes = sheet.map((t) => t.printSize);
          const { blob, warnings, turned } = await composeMugSheetPng(files, { designSizes });
          page = { png: new Uint8Array(await blob.arrayBuffer()), turned, warnings };
          composed.set(key, page);
        }
        pages.push(page.png);
        return { aspectWarnings: page.warnings.length, warnings: mugSheetWarnings(sheet, page) };
      },
      build: () => buildMugSheetsPdf(pages),
    };
  },
  pdfFileName: buildMugSheetsPdfFileName,
};

export function runMugSectionBatch(args: {
  readonly tiles: readonly MugBatchTileFromSection[];
  readonly onProgress: (p: MugBatchProgress) => void;
  /** Turned or letterboxed files: shown before the download, the operator goes on or stops. */
  readonly confirmWarnings?: (warnings: readonly SheetTileWarning[]) => Promise<boolean>;
}): Promise<MugBatchRunResult> {
  return runSheetSectionBatch({
    ...args,
    product: MUG_SHEETS,
    rereadTiles: async () => {
      // Mugs are the «Кружки» subcategory of «Сублимация» (2026-12-17).
      const subl = await fetchBoardSection("sublimation_print");
      const section = subl ? subcategorySection(subl, "mug", "mug", "mug") : null;
      return section ? freshMugTiles(section) : [];
    },
  });
}
