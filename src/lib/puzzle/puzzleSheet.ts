/** Sheet geometry of the puzzle prints (pure, light: the stock card uses it too). */

import { DEFAULT_DPI } from "@/lib/printDimensions";
import { FLAT_SHEET_SIZES, type FlatSheetFormat, type SizeCm } from "@/lib/sublimation/flatSheet";
import { flatSheetCapacity, type FlatSheetGeometry } from "@/lib/sublimation/flatSheetLayout";

export const PUZZLE_SHEET_DPI = DEFAULT_DPI;

/** Between two prints; no trim allowance: the bleed is the margin. */
export const PUZZLE_SHEET_GAP_CM = 0.2;

export function puzzleSheetGeometry(sheet: FlatSheetFormat): FlatSheetGeometry {
  const { widthCm, heightCm } = FLAT_SHEET_SIZES[sheet];
  return { sheet: { widthCm, heightCm }, allowanceCm: 0, gapCm: PUZZLE_SHEET_GAP_CM };
}

/** How many print files of this size one sheet holds; 0 = it does not fit. */
export function puzzleSheetCapacity(size: SizeCm, sheet: FlatSheetFormat): number {
  return flatSheetCapacity(size, puzzleSheetGeometry(sheet), PUZZLE_SHEET_DPI);
}

