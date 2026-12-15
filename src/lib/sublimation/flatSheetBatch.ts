/**
 * Flat-sheet lines of the workshop board (pillows, puzzles) → prints for the
 * sheets: which file, which side, how many. Shared by `pillow/pillowBatch.ts`
 * and `puzzle/puzzleBatch.ts`; the products differ in which lines they take
 * and how a print gets its size. Pure.
 */

import {
  sublimationSideFromPaperType,
  type SublimationSide,
} from "@/lib/sublimation/sublimationConstants";
import { isLineHeldForLayout } from "@/lib/layoutIssue";
import type { WorkshopBoardFile, WorkshopBoardLine, WorkshopBoardSection } from "@/lib/workshopBoard/types";
import {
  MUG_BATCH_ELIGIBLE_STATUS,
  mugLineStatusSnapshot,
} from "@/lib/workshopBoard/mugBatchFromSection";
import { boardLineKey } from "@/lib/workshopBoard/lineStatusClient";
import { isSheetImageFile } from "@/lib/pillow/pillowArtwork";

/** One print on a sheet. */
export interface FlatSheetTile {
  orderId: string;
  orderNumber: number;
  orderLineId: string;
  file: WorkshopBoardFile;
  /** Null on one-sided lines. */
  side: SublimationSide | null;
}

/** Why a line is not printed on a sheet: said out loud, never cropped or guessed. */
export type FlatSheetLineProblem =
  /** Dealer order waiting for its price: it cannot go to print (`orderPriceGuard.ts`). */
  | { code: "no_price" }
  /** «Нужен макет»: the line waits for a new file from the client. */
  | { code: "held" }
  /** A PDF, TIF, archive or link: there is no picture to lay out. */
  | { code: "unsupported_file"; fileName: string }
  | { code: "no_file" }
  | { code: "no_front" }
  | { code: "no_back" }
  | { code: "file_count"; files: number; quantity: number };

export interface FlatSheetBatch<T extends FlatSheetTile, P> {
  /** Prints of waiting lines, in board order. */
  tiles: T[];
  sheets: T[][];
  orderCount: number;
  /** Prints of lines already printing or done. */
  skippedCount: number;
  problems: {
    orderNumber: number;
    orderLineId: string;
    /** Russian (board labels); `itemNames` in each UI language when it is a stock blank. */
    itemName: string;
    itemNames?: { ro: string; ru: string; en: string };
    problem: P;
  }[];
}

/**
 * Copies of each file of one side. One file prints on every piece whatever
 * its stored copies (shop orders store 1). Several files (different pictures on
 * the pieces of one line) must add up to the quantity.
 */
function sideCopies(files: readonly WorkshopBoardFile[], quantity: number): { file: WorkshopBoardFile; copies: number }[] | null {
  if (files.length === 1) return [{ file: files[0]!, copies: quantity }];
  const stored = files.map((file) => ({ file, copies: Math.max(1, Math.floor(file.copies || 1)) }));
  if (stored.reduce((n, f) => n + f.copies, 0) === quantity) return stored;
  if (files.length === quantity) return files.map((file) => ({ file, copies: 1 }));
  return null;
}

/** Prints of one flat-sheet line (quantity × sides), or why it cannot be laid out. */
export function flatSheetLineTiles(line: WorkshopBoardLine): { tiles: FlatSheetTile[] } | { problem: FlatSheetLineProblem } {
  if (line.facts.kind !== "sublimation") return { tiles: [] };
  const facts = line.facts.data;
  if (isLineHeldForLayout(line)) return { problem: { code: "held" } };
  if (line.noPrice) return { problem: { code: "no_price" } };
  if (line.files.length === 0) return { problem: { code: "no_file" } };
  const unsupported = line.files.find((f) => !isSheetImageFile(f));
  if (unsupported) return { problem: { code: "unsupported_file", fileName: unsupported.fileName } };
  const bySide: { side: SublimationSide | null; files: WorkshopBoardFile[] }[] = facts.twoSided
    ? [
        { side: "front", files: line.files.filter((f) => sublimationSideFromPaperType(f.paperType) !== "back") },
        { side: "back", files: line.files.filter((f) => sublimationSideFromPaperType(f.paperType) === "back") },
      ]
    : [{ side: null, files: line.files }];
  const tiles: FlatSheetTile[] = [];
  for (const { side, files } of bySide) {
    if (files.length === 0) return { problem: { code: side === "back" ? "no_back" : "no_front" } };
    const copies = sideCopies(files, facts.quantity);
    if (!copies) return { problem: { code: "file_count", files: files.length, quantity: facts.quantity } };
    for (const { file, copies: n } of copies) {
      for (let i = 0; i < n; i += 1) {
        tiles.push({
          orderId: line.orderId,
          orderNumber: line.orderNumber,
          orderLineId: line.orderLineId,
          file,
          side,
        });
      }
    }
  }
  return { tiles };
}

/** Everything a flat-sheet dialog shows and prints, from the sublimation section of the board. */
export function flatSheetBatchFromSection<T extends FlatSheetTile, P>(
  section: WorkshopBoardSection,
  product: {
    isLine: (line: WorkshopBoardLine) => boolean;
    lineTiles: (line: WorkshopBoardLine) => { tiles: T[] } | { problem: P };
    split: (tiles: readonly T[]) => T[][];
  },
): FlatSheetBatch<T, P> {
  const statuses = mugLineStatusSnapshot(section);
  const tiles: T[] = [];
  const problems: FlatSheetBatch<T, P>["problems"] = [];
  let skippedCount = 0;
  for (const line of section.groups.flatMap((g) => g.lines)) {
    if (!product.isLine(line) || line.facts.kind !== "sublimation") continue;
    const res = product.lineTiles(line);
    const held: boolean = isLineHeldForLayout(line);
    if (!held && statuses.get(boardLineKey(line.orderId, line.orderLineId)) !== MUG_BATCH_ELIGIBLE_STATUS) {
      if ("tiles" in res) skippedCount += res.tiles.length;
      continue;
    }
    if ("tiles" in res) tiles.push(...res.tiles);
    else {
      problems.push({
        orderNumber: line.orderNumber,
        orderLineId: line.orderLineId,
        itemName: line.facts.data.itemName,
        ...(line.facts.data.itemNames ? { itemNames: line.facts.data.itemNames } : {}),
        problem: res.problem,
      });
    }
  }
  return {
    tiles,
    sheets: product.split(tiles),
    orderCount: new Set(tiles.map((t) => t.orderId)).size,
    skippedCount,
    problems,
  };
}

/** A problem line's item in the UI language (Russian when only that is known). */
export function itemNameIn(p: { itemName: string; itemNames?: { ro: string; ru: string; en: string } }, locale: string): string {
  return (locale === "ro" || locale === "ru" || locale === "en" ? p.itemNames?.[locale] : undefined) ?? p.itemName;
}
