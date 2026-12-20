"use strict";

/**
 * Pure helpers for the workshop-board auto-batcher: take a notebook section
 * straight off `WorkshopBoardData` and turn it into the inputs the
 * notebook-batch composer expects (ordered tiles with parsed color + order
 * number) plus the idempotency plumbing (status filter + target orderIds).
 *
 * No DOM, no network — easily unit-tested. The browser-side orchestrator
 * (`runNotebookSectionBatch.ts`) wires fetch/compose/PATCH on top.
 */

import {
  parseNotebookColorFromFileName,
  type ParsedNotebookFileName,
} from "@/lib/notebook/parseNotebookColorFromFileName";
import type {
  WorkshopBoardFile,
  WorkshopBoardLine,
  WorkshopBoardSection,
} from "./types";
import { boardLineStatus } from "@/lib/orderStatusFromLines";
import { isNotebookBackFile } from "@/lib/notebook/notebookSides";
import { isLineHeldForLayout } from "@/lib/layoutIssue";
import type { NotebookPrintSizeCm } from "@/lib/notebook/notebookBatchPlan";
import { boardLineKey } from "./lineStatusClient";

// ─── Public constants ───────────────────────────────────────────────────────

/**
 * Only LINES in this status (the line's own status in order-status words,
 * `boardLineStatus`: WAITING → SENT_TO_WORKSHOP) are eligible for the
 * auto-batcher; of the board's statuses only «waiting for print» is new work.
 *
 * A line already printing or done is excluded both from compose (not to waste
 * paper/ink) and from the follow-up line status update. The order's status
 * does not matter: a notebook waiting in an order whose banner prints is
 * still batched.
 */
export const NOTEBOOK_BATCH_ELIGIBLE_STATUS = "SENT_TO_WORKSHOP";

// ─── Types ──────────────────────────────────────────────────────────────────

/**
 * One slot in the output grid. Mirrors `NotebookBatchLayoutTool`'s per-tile
 * payload (file + parsed name) and carries the originating `orderId` /
 * `orderLineId` so the runner can roll statuses afterwards.
 */
export interface NotebookBatchTileFromSection {
  orderId: string;
  orderNumber: number;
  orderLineId: string;
  /** The underlying board file (for `fileUrl`, `fileName`, `copies`). */
  file: WorkshopBoardFile;
  /**
   * Cover the tile prints: a two-sided notebook's back cover (`notebook:back`)
   * is printed in its own pass (the notebooks turned over), never on the same
   * PNG as front covers.
   */
  side: "front" | "back";
  /** Color + orderNumber parsed from `file.fileName`; `orderNumber` is
   *  always overridden to `line.orderNumber` (which is authoritative). */
  parsed: ParsedNotebookFileName;
  /**
   * Print size of the cover from the line's product snapshot: the composer
   * draws the file at this size. Absent when the snapshot has none.
   */
  printSize?: NotebookPrintSizeCm;
}

// ─── Flatten section → ordered tile list ────────────────────────────────────

/**
 * Walk the section in UI order (groups → lines → files) and expand each file
 * by `copies` so a line with `{copies: 3}` yields 3 identical tiles.
 *
 * This matches what the operator sees on the UV bed: 3 identical covers of
 * the same order should land as 3 adjacent slots in the output PNG.
 */
export function flattenNotebookSectionTiles(
  section: WorkshopBoardSection,
): NotebookBatchTileFromSection[] {
  const fronts: NotebookBatchTileFromSection[] = [];
  // Back covers of two-sided notebooks: after every front, in the same order.
  const backs: NotebookBatchTileFromSection[] = [];
  for (const group of section.groups) {
    for (const line of group.lines) {
      for (const file of line.files) {
        // Guard against bad data (negative or non-integer copies).
        const copies = Math.max(1, Math.floor(file.copies || 1));
        const back: boolean = isNotebookBackFile(file);
        for (let i = 0; i < copies; i += 1) {
          (back ? backs : fronts).push(buildTile(line, file, back ? "back" : "front"));
        }
      }
    }
  }
  return [...fronts, ...backs];
}

function buildTile(
  line: WorkshopBoardLine,
  file: WorkshopBoardFile,
  side: "front" | "back",
): NotebookBatchTileFromSection {
  const parsed = parseNotebookColorFromFileName(file.fileName);
  // Override `orderNumber` with the authoritative value from the line —
  // the parser may miss it if the file name doesn't start with digits.
  const parsedWithOrder: ParsedNotebookFileName = {
    ...parsed,
    orderNumber: line.orderNumber,
  };
  const facts = line.facts.kind === "notebook" ? line.facts.data : null;
  return {
    orderId: line.orderId,
    orderNumber: line.orderNumber,
    orderLineId: line.orderLineId,
    file,
    side,
    parsed: parsedWithOrder,
    ...(facts?.printWidthCm && facts.printHeightCm
      ? { printSize: { widthCm: facts.printWidthCm, heightCm: facts.printHeightCm } }
      : {}),
  };
}

// ─── File kind (the composer opens PNG / JPEG only) ─────────────────────────

/** What a downloaded cover file is, by its first bytes. */
export function notebookFileKind(head: Uint8Array): "png" | "jpeg" | "pdf" | "other" {
  if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) return "png";
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "jpeg";
  // A PDF may start after a few bytes of junk.
  const text = new TextDecoder("latin1").decode(head.subarray(0, 1024));
  return text.includes("%PDF-") ? "pdf" : "other";
}

// ─── Status filter (idempotency boundary) ───────────────────────────────────

/**
 * Keep only tiles whose underlying LINE is still in
 * {@link NOTEBOOK_BATCH_ELIGIBLE_STATUS}. The caller passes a snapshot from
 * {@link notebookLineStatusSnapshot} so this stays a pure function.
 *
 * The snapshot comes from the current workshop-board fetch; since the board
 * refreshes after every status change, repeated clicks on the CTA always
 * see an up-to-date "fresh" subset.
 */
export function filterTilesReadyForBatch(
  tiles: readonly NotebookBatchTileFromSection[],
  statusByLineKey: ReadonlyMap<string, string>,
): NotebookBatchTileFromSection[] {
  return tiles.filter(
    (t) => statusByLineKey.get(boardLineKey(t.orderId, t.orderLineId)) === NOTEBOOK_BATCH_ELIGIBLE_STATUS,
  );
}

/**
 * The snapshot filterTilesReadyForBatch reads: board line key (`orderId::orderLineId`)
 * → the LINE's status in order-status words (`boardLineStatus`). A mug or
 * notebook still waiting in an order whose banner already prints is
 * SENT_TO_WORKSHOP here, so it is batched; a line already printing is not.
 */
export function notebookLineStatusSnapshot(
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

/**
 * Unique `orderId`s in the given tiles, in first-appearance order. Used by
 * the orchestrator to issue one `PATCH /api/orders/:id` per order (several
 * notebook lines of the same order shouldn't fire the status update twice).
 */
export function orderIdsToPromote(
  tiles: readonly NotebookBatchTileFromSection[],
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

// ─── Batch splitter ─────────────────────────────────────────────────────────

/**
 * Split tiles into chunks of at most `max`. If the trailing chunk ends up
 * with just one tile, we steal one from the previous chunk so the composer
 * (which requires ≥ 2 tiles per PNG) never faces a 1-tile batch.
 *
 * Examples (max=8):
 *   8  → [[8]]
 *   9  → [[8], [1]] → fix-up → [[7], [2]]
 *   17 → [[8], [8], [1]] → fix-up → [[8], [7], [2]]
 *   25 → [[8], [8], [8], [1]] → fix-up → [[8], [8], [7], [2]]
 *   2  → [[2]]
 *   1  → [[1]]   // caller must gate on `.length >= 2` upstream
 */
export function splitNotebookTilesIntoBatches<T>(
  tiles: readonly T[],
  max: number,
): T[][] {
  if (!Number.isInteger(max) || max < 2) {
    throw new Error(`max must be an integer >= 2, got ${max}`);
  }
  if (tiles.length === 0) return [];

  const batches: T[][] = [];
  for (let i = 0; i < tiles.length; i += max) {
    batches.push(tiles.slice(i, i + max));
  }
  // Fix-up: if the last batch has exactly one tile and we have a predecessor,
  // move one from the predecessor to make `[..prev-1, lonely]` → `[prev, lonely+1]`.
  if (batches.length > 1 && batches[batches.length - 1]!.length === 1) {
    const prev = batches[batches.length - 2]!;
    const last = batches[batches.length - 1]!;
    const stolen = prev.pop()!;
    last.unshift(stolen);
  }
  return batches;
}

/**
 * {@link splitNotebookTilesIntoBatches} per cover: front covers fill their
 * PNGs, back covers of two-sided notebooks get PNGs of their own (printed
 * after the notebooks are turned over).
 */
export function splitNotebookTilesBySide(
  tiles: readonly NotebookBatchTileFromSection[],
  max: number,
): NotebookBatchTileFromSection[][] {
  return [
    ...splitNotebookTilesIntoBatches(tiles.filter((t) => t.side !== "back"), max),
    ...splitNotebookTilesIntoBatches(tiles.filter((t) => t.side === "back"), max),
  ];
}

// ─── The run as it will be composed ─────────────────────────────────────────

/** What one board run prints, once the lines that cannot go on a PNG are known. */
export interface NotebookRunPlan<T> {
  /** PNGs to compose (2 … `max` covers each): front covers first, then back covers. */
  batches: T[][];
  /** The only back cover of the run (one two-sided notebook): printed from its own file, no PNG. */
  loneBacks: T[];
  /**
   * Tiles of lines that cannot be printed now: their front cover would be the
   * only one of the run, and a PNG needs at least 2 covers. They keep waiting.
   */
  alone: T[];
}

/**
 * The run without the lines in `leftOutLineKeys` (a PDF or unreadable cover,
 * a failed download — every cover of such a line stays out): the remaining
 * covers are split again by side ({@link splitNotebookTilesBySide}), so a
 * valid line is printed whenever two covers of its side remain, whatever
 * batch it was in before. The board modal plans with the PDF names it can
 * see, the runner with the bytes it downloaded — the same rule. Pure.
 */
export function planNotebookRun<T extends Pick<NotebookBatchTileFromSection, "orderId" | "orderLineId" | "side">>(
  tiles: readonly T[],
  leftOutLineKeys: ReadonlySet<string>,
  max: number,
): NotebookRunPlan<T> {
  const key = (t: T): string => boardLineKey(t.orderId, t.orderLineId);
  const usable = tiles.filter((t) => !leftOutLineKeys.has(key(t)));
  const fronts = usable.filter((t) => t.side !== "back");
  // A single front cover cannot make a PNG: its line (with its back, if any) waits for the next run.
  const aloneKeys = new Set(fronts.length === 1 ? [key(fronts[0]!)] : []);
  const alone = usable.filter((t) => aloneKeys.has(key(t)));
  const backs = usable.filter((t) => t.side === "back" && !aloneKeys.has(key(t)));
  return {
    batches: [
      ...(fronts.length >= 2 ? splitNotebookTilesIntoBatches(fronts, max) : []),
      ...(backs.length >= 2 ? splitNotebookTilesIntoBatches(backs, max) : []),
    ],
    loneBacks: backs.length === 1 ? backs : [],
    alone,
  };
}

/** Lines whose cover file is named `.pdf`: what the modal can tell before anything is downloaded. */
export function notebookLinesNamedPdf(
  tiles: readonly Pick<NotebookBatchTileFromSection, "orderId" | "orderLineId" | "file">[],
): Set<string> {
  return new Set(tiles.filter((t) => /\.pdf$/i.test(t.file.fileName.trim())).map((t) => boardLineKey(t.orderId, t.orderLineId)));
}
