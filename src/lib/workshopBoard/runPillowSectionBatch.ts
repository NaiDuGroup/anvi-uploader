"use strict";

/**
 * «Подушки A3» on the sublimation section of `/admin/workshop-board`: the same
 * flow as the mug sheets (`runSheetSectionBatch`), on A3 portrait pages.
 */

import { buildSheetPagesPdf, sheetPagesPdfFileName } from "@/lib/mug/buildMugSheetsPdf";
import {
  PILLOW_SHEET_HEIGHT_CM,
  PILLOW_SHEET_WIDTH_CM,
  composePillowSheetPng,
} from "@/lib/pillow/composePillowSheetPng";
import type { PillowTile } from "@/lib/pillow/pillowBatch";
import {
  runSheetSectionBatch,
  type MugBatchProgress,
  type MugBatchRunResult,
  type SheetBatchProduct,
} from "./runSheetSectionBatch";

const PILLOW_SHEETS: SheetBatchProduct<PillowTile> = {
  historyKind: "pillow",
  compose: async (files, sheet) => {
    const { blob, warnings } = await composePillowSheetPng(files, sheet[0]!.printSize);
    return { blob, aspectWarnings: warnings.length };
  },
  buildPdf: (pages) =>
    buildSheetPagesPdf(pages, {
      title: "Pillow sheets",
      widthCm: PILLOW_SHEET_WIDTH_CM,
      heightCm: PILLOW_SHEET_HEIGHT_CM,
    }),
  pdfFileName: (orderNumbers, pageCount) => sheetPagesPdfFileName("pillow-sheets", orderNumbers, pageCount),
};

export function runPillowSectionBatch(args: {
  readonly tilesInSheets: readonly (readonly PillowTile[])[];
  readonly onProgress: (p: MugBatchProgress) => void;
}): Promise<MugBatchRunResult> {
  return runSheetSectionBatch({ ...args, product: PILLOW_SHEETS });
}
