/**
 * Pillow lines of the workshop board → prints for the A3 sheets: which file,
 * which side, how many. The size comes from the picture (`pillowArtworkSize`). Pure; the
 * browser runner is `workshopBoard/runPillowSectionBatch.ts`.
 */

import {
  PILLOWS_CATEGORY_CODE,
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
import { isSheetImageFile } from "./pillowArtwork";

/** One print on a sheet. */
export interface PillowTile {
  orderId: string;
  orderNumber: number;
  orderLineId: string;
  file: WorkshopBoardFile;
  /** Null on one-sided lines. */
  side: SublimationSide | null;
}

/** Why a line is not printed on a sheet: said out loud, never cropped or guessed. */
export type PillowLineProblem =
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

export interface PillowBatch {
  /** Prints of waiting lines, in board order. */
  tiles: PillowTile[];
  sheets: PillowTile[][];
  orderCount: number;
  /** Prints of lines already printing or done. */
  skippedCount: number;
  problems: { orderNumber: number; orderLineId: string; itemName: string; problem: PillowLineProblem }[];
}

export function isPillowLine(line: Pick<WorkshopBoardLine, "facts">): boolean {
  return line.facts.kind === "sublimation" && line.facts.data.categoryCode === PILLOWS_CATEGORY_CODE;
}

export function sectionHasPillows(section: WorkshopBoardSection): boolean {
  return section.groups.some((g) => g.lines.some(isPillowLine));
}

/**
 * Copies of each file of one side. One file prints on every pillow whatever
 * its stored copies (shop orders store 1). Several files (different pictures on
 * the pillows of one line) must add up to the quantity.
 */
function sideCopies(files: readonly WorkshopBoardFile[], quantity: number): { file: WorkshopBoardFile; copies: number }[] | null {
  if (files.length === 1) return [{ file: files[0]!, copies: quantity }];
  const stored = files.map((file) => ({ file, copies: Math.max(1, Math.floor(file.copies || 1)) }));
  if (stored.reduce((n, f) => n + f.copies, 0) === quantity) return stored;
  if (files.length === quantity) return files.map((file) => ({ file, copies: 1 }));
  return null;
}

/** Prints of one pillow line (quantity × sides), or why it cannot be laid out. */
export function pillowLineTiles(line: WorkshopBoardLine): { tiles: PillowTile[] } | { problem: PillowLineProblem } {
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
  const tiles: PillowTile[] = [];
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

/** One print a sheet: 29 × 36 cm, or 29 × 29, takes the whole width of the A3. */
export function splitPillowTilesIntoSheets(tiles: readonly PillowTile[]): PillowTile[][] {
  return tiles.map((tile) => [tile]);
}

/** Everything the «Подушки A3» dialog shows and prints, from the sublimation section of the board. */
export function pillowBatchFromSection(section: WorkshopBoardSection): PillowBatch {
  const statuses = mugLineStatusSnapshot(section);
  const tiles: PillowTile[] = [];
  const problems: PillowBatch["problems"] = [];
  let skippedCount = 0;
  for (const line of section.groups.flatMap((g) => g.lines)) {
    if (!isPillowLine(line) || line.facts.kind !== "sublimation") continue;
    const res = pillowLineTiles(line);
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
        problem: res.problem,
      });
    }
  }
  return {
    tiles,
    sheets: splitPillowTilesIntoSheets(tiles),
    orderCount: new Set(tiles.map((t) => t.orderId)).size,
    skippedCount,
    problems,
  };
}
