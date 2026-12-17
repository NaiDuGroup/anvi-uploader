"use strict";

/**
 * "Assemble & send to workshop" button on the mug section of
 * `/admin/workshop-board`: A4 mug sheets through the shared
 * `runSheetSectionBatch` (fetch → compose → one PDF → line statuses → history).
 */

import { composeMugSheetPng } from "@/lib/mug/composeMugSheetPng";
import { buildMugSheetsPdf, buildMugSheetsPdfFileName } from "@/lib/mug/buildMugSheetsPdf";
import { freshMugTiles, splitMugTilesIntoSheetsBySize, type MugBatchTileFromSection } from "./mugBatchFromSection";
import { fetchBoardSection } from "./fetchBoardSection";
import { subcategorySection } from "./types";
import {
  runSheetSectionBatch,
  type MugBatchProgress,
  type MugBatchRunResult,
  type SheetBatchProduct,
} from "./runSheetSectionBatch";

export type { MugBatchProgress, MugBatchRunResult, MugBatchStage } from "./runSheetSectionBatch";

const MUG_SHEETS: SheetBatchProduct<MugBatchTileFromSection> = {
  historyKind: "mug",
  split: splitMugTilesIntoSheetsBySize,
  startBook: () => {
    const pages: Uint8Array[] = [];
    /** Sheets already composed, by the files on them: copies of one design are not drawn again. */
    const composed = new Map<string, { png: Uint8Array; aspectWarnings: number }>();
    return {
      add: async (files, sheet) => {
        const key = JSON.stringify([sheet[0]?.printSize ?? null, sheet.map((t) => t.file.id)]);
        let page = composed.get(key);
        if (!page) {
          const { blob, warnings } = await composeMugSheetPng(files, { designSize: sheet[0]?.printSize });
          page = { png: new Uint8Array(await blob.arrayBuffer()), aspectWarnings: warnings.length };
          composed.set(key, page);
        }
        pages.push(page.png);
        return { aspectWarnings: page.aspectWarnings };
      },
      build: () => buildMugSheetsPdf(pages),
    };
  },
  pdfFileName: buildMugSheetsPdfFileName,
};

export function runMugSectionBatch(args: {
  readonly tiles: readonly MugBatchTileFromSection[];
  readonly onProgress: (p: MugBatchProgress) => void;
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
