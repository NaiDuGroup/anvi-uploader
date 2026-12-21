"use strict";

/**
 * «Пазлы» on the sublimation section of `/admin/workshop-board`: the same flow
 * as the mug and pillow sheets (`runSheetSectionBatch`). Each print file is
 * laid at its exact size (`puzzle/puzzleBatch.ts`), several to a sheet when
 * they fit, pages of A3 and A3+ in one PDF. A batch over the history limit
 * becomes several files.
 */

import { sheetPagesPdfFileName } from "@/lib/mug/buildMugSheetsPdf";
import {
  PUZZLE_SHEET_DPI,
  puzzleBatchFromSection,
  puzzleSheetGeometry,
  splitPuzzleTilesIntoSheets,
  type PuzzleTile,
} from "@/lib/puzzle/puzzleBatch";
import { checkExactArtwork } from "@/lib/puzzle/puzzleArtwork";
import type { ExactFlatSheetKind } from "@/lib/sublimation/flatSheet";
import { FlatSheetPdf, prepareFlatSheetImage, type FlatSheetPdfImage } from "@/lib/sublimation/flatSheetPdf";
import { WORKSHOP_BATCH_MAX_BYTES } from "@/lib/workshopBatches/limits";
import { fetchBoardSection } from "./fetchBoardSection";
import {
  runSheetSectionBatch,
  type MugBatchProgress,
  type MugBatchRunResult,
  type SheetBatchProduct,
} from "./runSheetSectionBatch";

/** Room for pages and the file index. */
const PART_MAX_BYTES = WORKSHOP_BATCH_MAX_BYTES - 2 * 1024 * 1024;

/** One prepared picture per file, size and sheet (the same file on two sizes is two pictures). */
const imageKey = (t: PuzzleTile): string => `${t.file.id}|${t.sheet}|${t.printSize.widthCm}x${t.printSize.heightCm}`;

/** File name stem and PDF title of each exact-size product. */
const PRODUCT_NAMES: Record<ExactFlatSheetKind, { stem: string; title: string }> = {
  puzzle: { stem: "puzzle-sheets", title: "Puzzle sheets" },
  xmas_ball: { stem: "xmas-ball-sheets", title: "Christmas ball sheets" },
  mouse_pad: { stem: "mouse-pad-sheets", title: "Mouse pad sheets" },
};

export function puzzleSheetsProduct(
  partMaxBytes: number = PART_MAX_BYTES,
  kind: ExactFlatSheetKind = "puzzle",
): SheetBatchProduct<PuzzleTile> {
  let carried = new Map<string, FlatSheetPdfImage>();
  const names = PRODUCT_NAMES[kind];
  return {
    historyKind: kind,
    split: splitPuzzleTilesIntoSheets,
    startBook: async () => {
      const pdf = await FlatSheetPdf.create(names.title, puzzleSheetGeometry(kind === "puzzle" ? "a3" : "a4"), PUZZLE_SHEET_DPI);
      const images = carried;
      carried = new Map();
      return {
        add: async (files, sheet) => {
          const geometry = puzzleSheetGeometry(sheet[0]!.sheet);
          const onSheet: FlatSheetPdfImage[] = [];
          for (const [i, tile] of sheet.entries()) {
            const key = imageKey(tile);
            const image =
              images.get(key) ??
              (await prepareFlatSheetImage(files[i]!, {
                sizeOf: () => tile.printSize,
                geometry,
                dpi: PUZZLE_SHEET_DPI,
                placement: (px) => {
                  // A heart keeps its up (never turned); a ball's round insert is always covered (`checkExactArtwork`).
                  const check = checkExactArtwork(px, tile.printSize, { shape: tile.shape, kind });
                  return { turned: check?.turned ?? false, fit: check?.fit ?? "contain" };
                },
              }));
            images.set(key, image);
            onSheet.push(image);
          }
          if (pdf.pageCount > 0 && pdf.sizeWith(onSheet) > partMaxBytes) {
            carried = new Map(sheet.map((t, i) => [imageKey(t), onSheet[i]!]));
            return "full";
          }
          await pdf.addSheet(onSheet, geometry);
          return { aspectWarnings: onSheet.filter((im) => im.aspectOff).length };
        },
        build: () => pdf.save(),
      };
    },
    pdfFileName: (orderNumbers, pageCount) => sheetPagesPdfFileName(names.stem, orderNumbers, pageCount),
  };
}

export function runPuzzleSectionBatch(args: {
  readonly tiles: readonly PuzzleTile[];
  readonly onProgress: (p: MugBatchProgress) => void;
  /** Puzzles by default; Christmas balls and mouse pads on their own sheets. */
  readonly kind?: ExactFlatSheetKind;
}): Promise<MugBatchRunResult> {
  const { kind = "puzzle", ...rest } = args;
  return runSheetSectionBatch({
    ...rest,
    product: puzzleSheetsProduct(PART_MAX_BYTES, kind),
    rereadTiles: async () => {
      const section = await fetchBoardSection("sublimation_print");
      return section ? puzzleBatchFromSection(section, kind).tiles : [];
    },
  });
}
