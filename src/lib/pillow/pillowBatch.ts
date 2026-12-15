/**
 * Pillow lines of the workshop board → prints for the A3 sheets: which file,
 * which side, how many. The size comes from the picture (`pillowArtworkSize`).
 * The line → prints rules are the flat-sheet ones (`sublimation/flatSheetBatch.ts`).
 * Pure; the browser runner is `workshopBoard/runPillowSectionBatch.ts`.
 */

import { PILLOWS_CATEGORY_CODE } from "@/lib/sublimation/sublimationConstants";
import {
  flatSheetBatchFromSection,
  flatSheetLineTiles,
  type FlatSheetBatch,
  type FlatSheetLineProblem,
  type FlatSheetTile,
} from "@/lib/sublimation/flatSheetBatch";
import type { WorkshopBoardLine, WorkshopBoardSection } from "@/lib/workshopBoard/types";

/** One print on a sheet. */
export type PillowTile = FlatSheetTile;

/** Why a line is not printed on a sheet: said out loud, never cropped or guessed. */
export type PillowLineProblem = FlatSheetLineProblem;

export type PillowBatch = FlatSheetBatch<PillowTile, PillowLineProblem>;

export function isPillowLine(line: Pick<WorkshopBoardLine, "facts">): boolean {
  return line.facts.kind === "sublimation" && line.facts.data.categoryCode === PILLOWS_CATEGORY_CODE;
}

export function sectionHasPillows(section: WorkshopBoardSection): boolean {
  return section.groups.some((g) => g.lines.some(isPillowLine));
}

/** Prints of one pillow line (quantity × sides), or why it cannot be laid out. */
export const pillowLineTiles = flatSheetLineTiles;

/** One print a sheet: 29 × 36 cm, or 29 × 29, takes the whole width of the A3. */
export function splitPillowTilesIntoSheets(tiles: readonly PillowTile[]): PillowTile[][] {
  return tiles.map((tile) => [tile]);
}

/** Everything the «Подушки A3» dialog shows and prints, from the sublimation section of the board. */
export function pillowBatchFromSection(section: WorkshopBoardSection): PillowBatch {
  return flatSheetBatchFromSection(section, {
    isLine: isPillowLine,
    lineTiles: pillowLineTiles,
    split: splitPillowTilesIntoSheets,
  });
}
