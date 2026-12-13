"use strict";

/**
 * "Assemble & send to workshop" button on the mug section of
 * `/admin/workshop-board`: A4 mug sheets through the shared
 * `runSheetSectionBatch` (fetch → compose → one PDF → history → line statuses).
 */

import { composeMugSheetPng } from "@/lib/mug/composeMugSheetPng";
import { buildMugSheetsPdf, buildMugSheetsPdfFileName } from "@/lib/mug/buildMugSheetsPdf";
import type { MugBatchTileFromSection } from "./mugBatchFromSection";
import {
  runSheetSectionBatch,
  type MugBatchProgress,
  type MugBatchRunResult,
  type SheetBatchProduct,
} from "./runSheetSectionBatch";

export type { MugBatchProgress, MugBatchRunResult, MugBatchStage } from "./runSheetSectionBatch";

export interface RunMugSectionBatchArgs {
  /**
   * Already filtered + pre-split by the caller via
   * `splitMugTilesIntoSheetsBySize`: every sheet holds one print size.
   */
  readonly tilesInSheets: readonly (readonly MugBatchTileFromSection[])[];
  readonly onProgress: (p: MugBatchProgress) => void;
}

const MUG_SHEETS: SheetBatchProduct<MugBatchTileFromSection> = {
  historyKind: "mug",
  compose: async (files, sheet) => {
    const { blob, warnings } = await composeMugSheetPng(files, { designSize: sheet[0]?.printSize });
    return { blob, aspectWarnings: warnings.length };
  },
  buildPdf: buildMugSheetsPdf,
  pdfFileName: buildMugSheetsPdfFileName,
};

export function runMugSectionBatch(args: RunMugSectionBatchArgs): Promise<MugBatchRunResult> {
  return runSheetSectionBatch({ ...args, product: MUG_SHEETS });
}
