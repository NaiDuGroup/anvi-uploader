"use strict";

/**
 * «Подушки A3» on the sublimation section of `/admin/workshop-board`: the same
 * flow as the mug sheets (`runSheetSectionBatch`), on A3 portrait pages
 * (`pillowSheetsPdf.ts`). A batch over the history limit becomes several files.
 */

import { sheetPagesPdfFileName } from "@/lib/mug/buildMugSheetsPdf";
import { pillowBatchFromSection, splitPillowTilesIntoSheets, type PillowTile } from "@/lib/pillow/pillowBatch";
import { PillowPdf, preparePillowImage, type PillowPdfImage } from "@/lib/pillow/pillowSheetsPdf";
import { WORKSHOP_BATCH_MAX_BYTES } from "@/lib/workshopBatches/limits";
import { fetchBoardSection } from "./fetchBoardSection";
import {
  runSheetSectionBatch,
  type MugBatchProgress,
  type MugBatchRunResult,
  type SheetBatchProduct,
} from "./runSheetSectionBatch";

/** Room for pages, outlines and the file index. */
const PART_MAX_BYTES = WORKSHOP_BATCH_MAX_BYTES - 2 * 1024 * 1024;

const imageKey = (t: PillowTile): string => `${t.file.id}@${t.printSize.widthCm}x${t.printSize.heightCm}`;

export function pillowSheetsProduct(partMaxBytes: number = PART_MAX_BYTES): SheetBatchProduct<PillowTile> {
  /** Pictures of the sheet that did not fit the previous file, so they are not prepared twice. */
  let carried = new Map<string, PillowPdfImage>();
  return {
    historyKind: "pillow",
    split: splitPillowTilesIntoSheets,
    startBook: async () => {
      const pdf = await PillowPdf.create();
      const images = carried;
      carried = new Map();
      return {
        add: async (files, sheet) => {
          const onSheet: PillowPdfImage[] = [];
          for (const [i, tile] of sheet.entries()) {
            const key = imageKey(tile);
            const image = images.get(key) ?? (await preparePillowImage(files[i]!, tile.printSize));
            images.set(key, image);
            onSheet.push(image);
          }
          if (pdf.pageCount > 0 && pdf.sizeWith(onSheet) > partMaxBytes) {
            carried = new Map(sheet.map((t, i) => [imageKey(t), onSheet[i]!]));
            return "full";
          }
          await pdf.addSheet(onSheet, sheet[0]!.printSize);
          return { aspectWarnings: onSheet.filter((x) => x.aspectWarning).length };
        },
        build: () => pdf.save(),
      };
    },
    pdfFileName: (orderNumbers, pageCount) => sheetPagesPdfFileName("pillow-sheets", orderNumbers, pageCount),
  };
}

export function runPillowSectionBatch(args: {
  readonly tiles: readonly PillowTile[];
  readonly onProgress: (p: MugBatchProgress) => void;
}): Promise<MugBatchRunResult> {
  return runSheetSectionBatch({
    ...args,
    product: pillowSheetsProduct(),
    rereadTiles: async () => {
      const section = await fetchBoardSection("sublimation_print");
      return section ? pillowBatchFromSection(section).tiles : [];
    },
  });
}
