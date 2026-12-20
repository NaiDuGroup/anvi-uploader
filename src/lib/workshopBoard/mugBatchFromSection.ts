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
 * `composeMugSheetPng.computeMugSheetLayout`, which puts those boxes on the
 * last slot coordinates so the trim stays identical. Mugs of different print
 * sizes share a sheet when that saves one (`packMugTilesIntoSheets`).
 *
 * No DOM, no network — easily unit-tested. The browser-side orchestrator
 * (`runMugSectionBatch.ts`) wires fetch/compose/PATCH on top.
 */

import type {
  WorkshopBoardFile,
  WorkshopBoardLine,
  WorkshopBoardSection,
} from "./types";
import { boardLineStatus } from "@/lib/orderStatusFromLines";
import { isLineHeldForLayout } from "@/lib/layoutIssue";
import { boardLineKey } from "./lineStatusClient";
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

// ─── Public constants ───────────────────────────────────────────────────────

/**
 * Only LINES in this status (the line's own status in order-status words,
 * `boardLineStatus`: WAITING → SENT_TO_WORKSHOP) are eligible for the
 * auto-batcher. A line already printing or done is excluded from both compose
 * (not to waste sublimation paper) and the follow-up line status update, which
 * is what keeps a second click from reprinting the same mugs. The order's
 * status does not matter: a mug waiting in an order whose banner prints is
 * still batched.
 */
export const MUG_BATCH_ELIGIBLE_STATUS = "SENT_TO_WORKSHOP";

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

/**
 * Walk the section in UI order (groups → lines → files) and expand each file
 * by `copies`, so a line with `{copies: 3}` yields three tiles and therefore
 * two sheets (2 + 1).
 */
export function flattenMugSectionTiles(
  section: WorkshopBoardSection,
): MugBatchTileFromSection[] {
  const tiles: MugBatchTileFromSection[] = [];
  for (const group of section.groups) {
    for (const line of group.lines) {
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

function buildTile(
  line: WorkshopBoardLine,
  file: WorkshopBoardFile,
  copyIndex: number,
  copyTotal: number,
): MugBatchTileFromSection {
  const facts = line.facts.kind === "mug" ? line.facts.data : null;
  const label = mugLabelText({
    orderNumber: line.orderNumber,
    lineIndex: line.lineIndex,
    clientName: line.clientName,
    isDealerOrder: line.isDealerOrder === true,
    dealerName: line.dealerName ?? null,
    // «—» = the snapshot has no name: the SKU says more than nothing.
    mugName: facts && facts.displayName !== "—" ? facts.displayName : (facts?.sku ?? ""),
    copyIndex,
    copyTotal,
  });
  return {
    orderId: line.orderId,
    orderNumber: line.orderNumber,
    orderLineId: line.orderLineId,
    file,
    printSize: normalizeMugPrintSize({
      widthCm: facts?.printWidthCm,
      heightCm: facts?.printHeightCm,
    }),
    label: { ...label, photoUrl: publicAssetUrlFromStorageKey(facts?.imageUrl ?? null) },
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

/**
 * The snapshot filterMugTilesReadyForBatch reads: board line key (`orderId::orderLineId`)
 * → the LINE's status in order-status words (`boardLineStatus`). A mug or
 * notebook still waiting in an order whose banner already prints is
 * SENT_TO_WORKSHOP here, so it is batched; a line already printing is not.
 */
export function mugLineStatusSnapshot(
  section: WorkshopBoardSection,
): Map<string, string> {
  const out = new Map<string, string>();
  for (const g of section.groups) {
    for (const l of g.lines) {
      // «Нужен макет» lines get their own word, so they are never eligible.
      out.set(
        boardLineKey(l.orderId, l.orderLineId),
        isLineHeldForLayout(l) ? "NEEDS_LAYOUT" : boardLineStatus(l.status, l.lineStatus),
      );
    }
  }
  return out;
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
