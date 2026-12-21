"use strict";

/**
 * Pure helpers for the workshop-board mug auto-batcher: take the mug section
 * straight off `WorkshopBoardData` and turn it into the inputs the A4 sheet
 * composer expects, plus the idempotency plumbing (status filter + target
 * orderIds).
 *
 * Mirrors `notebookBatchFromSection.ts`, with one deliberate difference: an
 * A4 sheet has fixed slots (2 for the standard 21 x 9.6 cm mug, more for
 * smaller print areas), so a lone trailing tile cannot be balanced by
 * stealing from the previous sheet the way notebook batches do. A tail sheet
 * with fewer mugs is a normal outcome — see
 * `composeMugSheetPng.computeMugSheetLayout`, which keeps those boxes on full
 * sheet slot coordinates (small mugs from the top) so the trim stays identical. Mugs of different print
 * sizes share a sheet when that saves one (`packMugTilesIntoSheets`).
 *
 * Two kinds of line go on the mug sheets: the mug line (catalog mug, its print
 * area in the mug snapshot, pieces by file copies) and a sublimation line on a
 * stock mug (`sublimation_print` on the «mugs» category: the print area frozen
 * on the line, pieces = its quantity, files to pieces as on the flat sheets,
 * `flatSheetLineTiles`). A stock mug line that cannot be laid out cleanly is
 * named with its reason (`mugSectionProblems`), never guessed.
 *
 * No DOM, no network — easily unit-tested. The browser-side orchestrator
 * (`runMugSectionBatch.ts`) wires fetch/compose/PATCH on top.
 */

import type {
  WorkshopBoardFile,
  WorkshopBoardLine,
  WorkshopBoardSection,
} from "./types";
import { boardLineKey } from "./lineStatusClient";
import { MUG_BATCH_ELIGIBLE_STATUS, mugLineStatusSnapshot } from "./batchLineStatus";
import { isLineHeldForLayout } from "@/lib/layoutIssue";
import { MUGS_CATEGORY_CODE } from "@/lib/sublimation/sublimationConstants";
import { flatSheetLineTiles, type FlatSheetLineProblem } from "@/lib/sublimation/flatSheetBatch";
import {
  mugMixedSheetCapacities,
  mugPrintSizeKey,
  mugSheetCapacity,
  normalizeMugPrintSize,
  type MugPrintSizeCm,
} from "@/lib/mug/composeMugSheetPng";
import { planMugSheets } from "@/lib/mug/mugSheetPlan";
import { mugLabelText, type MugLabelText } from "@/lib/mug/mugSheetLabel";
import { publicAssetUrlFromStorageKey } from "@/lib/mug/publicAssetUrl";

export { MUG_BATCH_ELIGIBLE_STATUS, mugLineStatusSnapshot } from "./batchLineStatus";

// ─── Types ──────────────────────────────────────────────────────────────────

/** One slot on an A4 sheet, carrying the origin so the runner can roll statuses. */
export interface MugBatchTileFromSection {
  orderId: string;
  orderNumber: number;
  orderLineId: string;
  /** The underlying board file (for `id`, `fileName`, `copies`). */
  file: WorkshopBoardFile;
  /**
   * The line's mug print area (from its product snapshot). Absent = the
   * default 21 x 9.6 cm. Tiles of different sizes share a sheet only when
   * that saves one (`packMugTilesIntoSheets`).
   */
  printSize?: MugPrintSizeCm;
  /**
   * Label tab of this print (`mugSheetLabel.ts`): whom it is for, which mug,
   * «2 из 3» among the line's prints, and the mug blank photo URL (null = none).
   */
  label?: MugLabelText & { photoUrl: string | null };
}

// ─── Flatten section → ordered tile list ────────────────────────────────────

/** Why a stock mug line (sublimation on a «mugs» stock item) is not on the mug sheets. */
export type StockMugLineProblem =
  | FlatSheetLineProblem
  /** An old line without the mug's print area: its card had none when it was ordered. */
  | { code: "no_size" }
  /** Two sides do not exist on a mug wrap: which file goes where cannot be told. */
  | { code: "two_sided" };

/** A sublimation line on a stock mug (the «Кружки» subcategory holds it with the mug lines). */
export function isStockMugLine(line: Pick<WorkshopBoardLine, "facts">): boolean {
  return line.facts.kind === "sublimation" && line.facts.data.categoryCode === MUGS_CATEGORY_CODE;
}

/**
 * Prints of a stock mug line — one per mug, at the print area frozen on the
 * line, files to pieces as on the flat sheets — or why it cannot be laid out.
 */
export function stockMugLineTiles(
  line: WorkshopBoardLine,
): { tiles: MugBatchTileFromSection[] } | { problem: StockMugLineProblem } {
  if (line.facts.kind !== "sublimation") return { tiles: [] };
  const facts = line.facts.data;
  const size = facts.mugPrintSize;
  const res = flatSheetLineTiles(line);
  if ("problem" in res && (res.problem.code === "held" || res.problem.code === "no_price")) return res;
  if (!size) return { problem: { code: "no_size" } };
  if (facts.twoSided) return { problem: { code: "two_sided" } };
  if ("problem" in res) return res;
  const printSize = normalizeMugPrintSize(size);
  return {
    tiles: res.tiles.map((t, i) => ({
      orderId: t.orderId,
      orderNumber: t.orderNumber,
      orderLineId: t.orderLineId,
      file: t.file,
      printSize,
      label: buildLabel(line, { mugName: facts.itemName, imageUrl: facts.imageUrl }, i + 1, res.tiles.length),
    })),
  };
}

/**
 * Walk the section in UI order (groups → lines → files) and expand each file
 * by `copies`, so a line with `{copies: 3}` yields three tiles and therefore
 * two sheets (2 + 1). A stock mug line gives one tile per mug
 * (`stockMugLineTiles`); one that cannot be laid out gives none.
 */
export function flattenMugSectionTiles(
  section: WorkshopBoardSection,
): MugBatchTileFromSection[] {
  const tiles: MugBatchTileFromSection[] = [];
  for (const group of section.groups) {
    for (const line of group.lines) {
      if (isStockMugLine(line)) {
        const res = stockMugLineTiles(line);
        if ("tiles" in res) tiles.push(...res.tiles);
        continue;
      }
      // Only mug lines go on mug sheets (a section may hold other items).
      if (line.facts.kind !== "mug") continue;
      // Guard against bad data (negative or non-integer copies).
      const copiesOf = (file: WorkshopBoardFile) => Math.max(1, Math.floor(file.copies || 1));
      const copyTotal = line.files.reduce((n, f) => n + copiesOf(f), 0);
      let copyIndex = 0;
      for (const file of line.files) {
        const copies = copiesOf(file);
        for (let i = 0; i < copies; i += 1) {
          copyIndex += 1;
          tiles.push(buildTile(line, file, copyIndex, copyTotal));
        }
      }
    }
  }
  return tiles;
}

/**
 * Stock mug lines waiting to print (or held for a layout) that will not go on
 * the sheets, with the reason — said in the dialog, never silently dropped.
 */
export function mugSectionProblems(
  section: WorkshopBoardSection,
): { orderNumber: number; orderLineId: string; itemName: string; itemNames?: { ro: string; ru: string; en: string }; problem: StockMugLineProblem }[] {
  const statuses = mugLineStatusSnapshot(section);
  const out: ReturnType<typeof mugSectionProblems> = [];
  for (const line of section.groups.flatMap((g) => g.lines)) {
    if (!isStockMugLine(line) || line.facts.kind !== "sublimation") continue;
    const held = isLineHeldForLayout(line);
    if (!held && statuses.get(boardLineKey(line.orderId, line.orderLineId)) !== MUG_BATCH_ELIGIBLE_STATUS) continue;
    const res = stockMugLineTiles(line);
    if (!("problem" in res)) continue;
    out.push({
      orderNumber: line.orderNumber,
      orderLineId: line.orderLineId,
      itemName: line.facts.data.itemName,
      ...(line.facts.data.itemNames ? { itemNames: line.facts.data.itemNames } : {}),
      problem: res.problem,
    });
  }
  return out;
}

/** The label tab of one print: whom it is for and which mug. */
function buildLabel(
  line: WorkshopBoardLine,
  mug: { mugName: string; imageUrl?: string | null },
  copyIndex: number,
  copyTotal: number,
): NonNullable<MugBatchTileFromSection["label"]> {
  const text = mugLabelText({
    orderNumber: line.orderNumber,
    lineIndex: line.lineIndex,
    clientName: line.clientName,
    isDealerOrder: line.isDealerOrder === true,
    dealerName: line.dealerName ?? null,
    mugName: mug.mugName,
    copyIndex,
    copyTotal,
  });
  return { ...text, photoUrl: publicAssetUrlFromStorageKey(mug.imageUrl ?? null) };
}

function buildTile(
  line: WorkshopBoardLine,
  file: WorkshopBoardFile,
  copyIndex: number,
  copyTotal: number,
): MugBatchTileFromSection {
  const facts = line.facts.kind === "mug" ? line.facts.data : null;
  // «—» = the snapshot has no name: the SKU says more than nothing.
  const mugName = facts && facts.displayName !== "—" ? facts.displayName : (facts?.sku ?? "");
  return {
    orderId: line.orderId,
    orderNumber: line.orderNumber,
    orderLineId: line.orderLineId,
    file,
    printSize: normalizeMugPrintSize({
      widthCm: facts?.printWidthCm,
      heightCm: facts?.printHeightCm,
    }),
    label: buildLabel(line, { mugName, imageUrl: facts?.imageUrl }, copyIndex, copyTotal),
  };
}

// ─── Status filter (idempotency boundary) ───────────────────────────────────

/**
 * Keep only tiles whose underlying LINE is still in
 * {@link MUG_BATCH_ELIGIBLE_STATUS}. The caller passes a snapshot from
 * {@link mugLineStatusSnapshot} so this stays a pure function; the snapshot
 * comes from the current workshop-board fetch, and the board refreshes after
 * every status change.
 */
export function filterMugTilesReadyForBatch(
  tiles: readonly MugBatchTileFromSection[],
  statusByLineKey: ReadonlyMap<string, string>,
): MugBatchTileFromSection[] {
  return tiles.filter(
    (t) => statusByLineKey.get(boardLineKey(t.orderId, t.orderLineId)) === MUG_BATCH_ELIGIBLE_STATUS,
  );
}

/** Tiles of the section's waiting mugs: what «Собрать» would print now. */
export function freshMugTiles(section: WorkshopBoardSection): MugBatchTileFromSection[] {
  return filterMugTilesReadyForBatch(flattenMugSectionTiles(section), mugLineStatusSnapshot(section));
}

/**
 * Unique `orderId`s in the given tiles, in first-appearance order. Used by the
 * orchestrator to issue one `PATCH /api/orders/:id` per order (several mug
 * lines of the same order shouldn't fire the status update twice).
 */
export function mugOrderIdsToPromote(
  tiles: readonly MugBatchTileFromSection[],
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of tiles) {
    if (seen.has(t.orderId)) continue;
    seen.add(t.orderId);
    out.push(t.orderId);
  }
  return out;
}

/**
 * Tiles whose line really went to print: every tile of the line made it into
 * the PDF. A line with a tile that failed to download or whose sheet failed to
 * compose stays out, so it keeps «Ждёт» and the next batch picks it up instead
 * of it being marked «Печатается» without a print.
 */
export function mugTilesOfPrintedLines<T extends Pick<MugBatchTileFromSection, "orderId" | "orderLineId">>(
  tiles: readonly T[],
  failedTileIndexes: ReadonlySet<number>,
): T[] {
  const key = (t: T) => `${t.orderId}\u0000${t.orderLineId}`;
  const failedLines = new Set<string>();
  tiles.forEach((t, i) => {
    if (failedTileIndexes.has(i)) failedLines.add(key(t));
  });
  return tiles.filter((t) => !failedLines.has(key(t)));
}

// ─── Sheet splitter ─────────────────────────────────────────────────────────

/**
 * Split tiles into sheets of at most `slots`. Unlike the notebook splitter
 * there is no fix-up for a lone trailing tile — the composer accepts a
 * single-tile sheet by design.
 *
 * Examples (slots=2):
 *   2 → [[2]]
 *   3 → [[2], [1]]
 *   5 → [[2], [2], [1]]
 */
export function splitMugTilesIntoSheets<T>(
  tiles: readonly T[],
  slots: number,
): T[][] {
  if (!Number.isInteger(slots) || slots < 1) {
    throw new Error(`slots must be an integer >= 1, got ${slots}`);
  }
  const sheets: T[][] = [];
  for (let i = 0; i < tiles.length; i += slots) {
    sheets.push(tiles.slice(i, i + slots));
  }
  return sheets;
}

/**
 * Pack tiles into as few A4 sheets as possible. One print size alone keeps
 * the old split exactly (`splitMugTilesIntoSheets` with that size's
 * `mugSheetCapacity`: 2 for 21 x 9.6 cm, 4 for 17 x 7 cm). With several
 * sizes, `planMugSheets` finds the fewest sheets, putting sizes together on
 * one sheet only when that saves one (owner, 2026-12-18): one 21 x 9.6 and
 * one 17 x 7 share a sheet instead of taking one each. Full one-size sheets
 * take a size's first mugs, the shared sheets its last ones.
 *
 * Sheets come out in order-line order — sorted by the position of their
 * first tile — and tiles keep board order on a sheet, so the operator reads
 * the PDF in the same order as the board.
 *
 * Examples (A = 21 x 9.6, B = 17 x 7):
 *   [A, B]                → [[A, B]]
 *   [A, B, B, B, B, B]    → [[A, B5], [B1, B2, B3, B4]]
 *   [A, A, B, A]          → [[A, A], [B, A]]
 *   [A, A, B, B]          → [[A, A], [B, B]]
 */
export function packMugTilesIntoSheets<
  T extends { printSize?: MugPrintSizeCm | null },
>(tiles: readonly T[]): T[][] {
  const sizes: MugPrintSizeCm[] = [];
  const keys: string[] = [];
  const bySize: number[][] = [];
  tiles.forEach((tile, at) => {
    const size = normalizeMugPrintSize(tile.printSize);
    const key = mugPrintSizeKey(size);
    let s = keys.indexOf(key);
    if (s < 0) {
      s = keys.length;
      keys.push(key);
      sizes.push(size);
      bySize.push([]);
    }
    bySize[s]!.push(at);
  });

  const capacities = sizes.map((size) => {
    const capacity = mugSheetCapacity(size);
    if (capacity < 1) {
      throw new Error(
        `Mug print size ${mugPrintSizeKey(size)} cm does not fit an A4 sheet`,
      );
    }
    return capacity;
  });
  if (sizes.length <= 1) {
    return sizes.length === 0 ? [] : splitMugTilesIntoSheets(tiles, capacities[0]!);
  }

  const plan = planMugSheets(
    bySize.map((at) => at.length),
    capacities,
    mugMixedSheetCapacities(sizes),
  );
  // One-size sheets first (full before the tail), so they take the first
  // mugs of their size and the shared sheets the last ones.
  const ordered = [
    ...plan
      .filter((sheet) => !sheet.mixed)
      .sort((a, b) => {
        const sa = a.counts.findIndex((n) => n > 0);
        const sb = b.counts.findIndex((n) => n > 0);
        return sa - sb || b.counts[sb]! - a.counts[sa]!;
      }),
    ...plan.filter((sheet) => sheet.mixed),
  ];
  const next = sizes.map(() => 0);
  const sheets = ordered.map((sheet) => {
    const at: number[] = [];
    sheet.counts.forEach((n, s) => {
      at.push(...bySize[s]!.slice(next[s], next[s]! + n));
      next[s] += n;
    });
    return at.sort((a, b) => a - b);
  });
  sheets.sort((a, b) => a[0]! - b[0]!);
  return sheets.map((at) => at.map((i) => tiles[i]!));
}
