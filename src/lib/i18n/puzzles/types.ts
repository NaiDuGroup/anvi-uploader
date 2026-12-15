import type { PuzzleLineProblem } from "@/lib/puzzle/puzzleBatch";
import type { FlatSheetFormat } from "@/lib/sublimation/flatSheet";

/**
 * Puzzle texts (stock card, order form, workshop sheets). Kept out of the main
 * dictionary so pages without puzzles do not carry them: `puzzlesDict(locale)`.
 */
export interface PuzzlesDictionary {
  stock: {
    title: string;
    blankSize: string;
    bleed: string;
    bleedUnit: string;
    /** «Файл для печати: 29,6 × 41,1 см». */
    fileSize: (size: string) => string;
    fileSizeMissing: string;
    sheet: string;
    sheetHint: string;
    /** «не помещается на лист A3». */
    sheetTooSmall: (sheet: string) => string;
    dealerPending: string;
  };
  /** «пазл 29 × 40,5 см, файл 29,6 × 41,1 см». */
  sizes: (blank: string | null, file: string) => string;
  artwork: {
    ratioOff: (file: string) => string;
    /** Filled to the edges, `pct` of one side cut off. */
    cropped: (file: string, pct: string) => string;
    lowRes: (dpi: number, size: string) => string;
    turned: string;
  };
  sheets: {
    cta: (prints: number) => string;
    nothing: string;
    title: string;
    fresh: (prints: number, orders: number) => string;
    skipped: (prints: number) => string;
    sheetCount: (counts: Partial<Record<FlatSheetFormat, number>>) => string;
    geometryHint: string;
    aspectWarnings: (count: number) => string;
    problemsTitle: string;
    qualityTitle: string;
    problem: (problem: PuzzleLineProblem) => string;
    historyListTitle: string;
    historyTab: string;
    historyHint: string;
  };
}
