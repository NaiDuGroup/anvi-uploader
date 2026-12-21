/**
 * Puzzle lines of the workshop board → prints for the «Пазлы» sheets. Each
 * print is the puzzle's print file (blank + bleed, frozen on the order line)
 * laid at its exact size, as many of one size as the sheet holds, turned when
 * that holds more. The sheet (A3 / A3+) is the one on the stock card now. A
 * print larger than its sheet is reported («не помещается на лист A3») and
 * the line keeps waiting — never cropped. Pure; the browser runner is
 * `workshopBoard/runPuzzleSectionBatch.ts`.
 */

import {
  DEFAULT_FLAT_SHEET_FORMAT,
  exactFlatSheetCategoryCode,
  type ExactFlatSheetKind,
  type FlatSheetFormat,
  type SizeCm,
} from "@/lib/sublimation/flatSheet";
import {
  flatSheetBatchFromSection,
  flatSheetLineTiles,
  type FlatSheetBatch,
  type FlatSheetLineProblem,
  type FlatSheetTile,
} from "@/lib/sublimation/flatSheetBatch";
import { puzzleSheetCapacity } from "./puzzleSheet";
import type { PuzzleShape } from "./puzzleShape";
export { PUZZLE_SHEET_DPI, PUZZLE_SHEET_GAP_CM, puzzleSheetCapacity, puzzleSheetGeometry } from "./puzzleSheet";
import type { WorkshopBoardLine, WorkshopBoardSection } from "@/lib/workshopBoard/types";

export interface PuzzleTile extends FlatSheetTile {
  /** Print file size, from the order line. */
  printSize: SizeCm;
  sheet: FlatSheetFormat;
  /** Cut out in this shape (the heart): the picture keeps the puzzle's up, it is never turned. */
  shape?: PuzzleShape;
}

export type PuzzleLineProblem =
  | FlatSheetLineProblem
  /** An old line without a print size: the stock card had none when it was ordered. */
  | { code: "no_size" }
  | { code: "too_big"; sheet: FlatSheetFormat; size: SizeCm };

export type PuzzleBatch = FlatSheetBatch<PuzzleTile, PuzzleLineProblem>;

/**
 * A line of this exact-size product: puzzles by default; Christmas balls
 * (`xmas_ball`) and mouse pads (`mouse_pad`) go through the same rules on
 * their own sheets.
 */
export function isPuzzleLine(line: Pick<WorkshopBoardLine, "facts">, kind: ExactFlatSheetKind = "puzzle"): boolean {
  return line.facts.kind === "sublimation" && line.facts.data.categoryCode === exactFlatSheetCategoryCode(kind);
}

export function sectionHasPuzzles(section: WorkshopBoardSection, kind: ExactFlatSheetKind = "puzzle"): boolean {
  return section.groups.some((g) => g.lines.some((l) => isPuzzleLine(l, kind)));
}

/** Prints of one puzzle line, or why it cannot be laid out. */
export function puzzleLineTiles(line: WorkshopBoardLine): { tiles: PuzzleTile[] } | { problem: PuzzleLineProblem } {
  if (line.facts.kind !== "sublimation") return { tiles: [] };
  const facts = line.facts.data;
  const size: SizeCm | undefined = facts.printSize;
  if (!size) return { problem: { code: "no_size" } };
  const sheet: FlatSheetFormat = facts.sheet ?? DEFAULT_FLAT_SHEET_FORMAT;
  if (puzzleSheetCapacity(size, sheet) < 1) return { problem: { code: "too_big", sheet, size } };
  const res = flatSheetLineTiles(line);
  if ("problem" in res) return res;
  const shape = facts.shape;
  return { tiles: res.tiles.map((t) => ({ ...t, printSize: size, sheet, ...(shape ? { shape } : {}) })) };
}

const sheetKey = (t: PuzzleTile): string => `${t.sheet}|${t.printSize.widthCm}x${t.printSize.heightCm}`;

/**
 * Sheets of one print size and sheet format each, filled in board order (the
 * first line of a size opens its group), as many per sheet as fit.
 */
export function splitPuzzleTilesIntoSheets(tiles: readonly PuzzleTile[]): PuzzleTile[][] {
  const groups = new Map<string, PuzzleTile[]>();
  for (const t of tiles) {
    const k = sheetKey(t);
    const g = groups.get(k);
    if (g) g.push(t);
    else groups.set(k, [t]);
  }
  const sheets: PuzzleTile[][] = [];
  for (const group of groups.values()) {
    const per: number = Math.max(1, puzzleSheetCapacity(group[0]!.printSize, group[0]!.sheet));
    for (let i = 0; i < group.length; i += per) sheets.push(group.slice(i, i + per));
  }
  return sheets;
}

/** Everything the «Пазлы» («Ёлочные шары», «Коврики») dialog shows and prints, from the sublimation section of the board. */
export function puzzleBatchFromSection(section: WorkshopBoardSection, kind: ExactFlatSheetKind = "puzzle"): PuzzleBatch {
  return flatSheetBatchFromSection(section, {
    isLine: (l) => isPuzzleLine(l, kind),
    lineTiles: puzzleLineTiles,
    split: splitPuzzleTilesIntoSheets,
  });
}

/** Sheets of each format in a batch, e.g. { a3: 3, a3plus: 1 }. */
export function puzzleSheetCounts(sheets: readonly (readonly PuzzleTile[])[]): Partial<Record<FlatSheetFormat, number>> {
  const out: Partial<Record<FlatSheetFormat, number>> = {};
  for (const s of sheets) {
    const f = s[0]?.sheet;
    if (f) out[f] = (out[f] ?? 0) + 1;
  }
  return out;
}
