"use strict";

/**
 * Browser-side orchestrator shared by the sublimation sheet batchers of
 * `/admin/workshop-board` (mugs on A4, pillows on A3):
 *
 *   1. For each sheet (one print size, up to that size's slot count): fetch
 *      the original designs and compose the sheet PNG. All sheets are packed
 *      into ONE multi-page PDF, handed to the operator via `downloadBlob`, and
 *      best-effort POSTed into the 6-month history — one print job instead of
 *      N files.
 *   2. After all sheets: `PATCH /api/orders/:id/lines/status` → the batched
 *      lines PRINTING, per each unique `orderId` in the snapshot, so the same
 *      lines can't be sent to print twice.
 *
 * All failures are isolated — one bad `fetch` doesn't kill the sheet, one bad
 * sheet doesn't kill the status update. Everything is tallied into the
 * returned {@link MugBatchRunResult} so the modal can render a summary.
 */

import { downloadBlob } from "@/lib/notebook/composeNotebookBatchPng";
import { uploadWorkshopBatch, type WorkshopBatchKind } from "@/lib/workshopBatches/uploadClient";
import type { WorkshopBoardFile } from "./types";
import { markLinesPrinting } from "./lineStatusClient";
import { mugOrderIdsToPromote, mugTilesOfPrintedLines } from "./mugBatchFromSection";

// ─── Types ──────────────────────────────────────────────────────────────────

export type MugBatchStage =
  | "fetching"
  | "composing"
  | "updating-status"
  | "done";

export interface MugBatchProgress {
  stage: MugBatchStage;
  /** 1-based position inside the stage (file index while fetching, sheet
   *  index while composing, order index while updating status). */
  current: number;
  /** Total items for the current stage. */
  total: number;
}

export interface MugBatchRunResult {
  /** Number of sheets (= PDF pages) the operator received on disk. */
  sheetsGenerated: number;
  /** Sheets we failed to compose (counted separately from fetch failures). */
  sheetsFailed: number;
  /** Total tiles the runner started with (= fresh snapshot size). */
  totalTiles: number;
  /** Tiles skipped because their fetch failed. */
  fetchFailures: number;
  /** Tiles whose aspect ratio drifted from their mug's print area and were letterboxed. */
  aspectWarnings: number;
  /** Orders whose batched lines were marked PRINTING. */
  statusesUpdated: number;
  /** Line status PATCHes (one per order) that returned non-2xx. */
  statusesFailed: number;
  /** History uploads that failed (non-fatal; download still succeeded). */
  uploadFailures: number;
}

/** One print on a sheet with its origin, so the runner can roll line statuses. */
export interface SheetBatchTile {
  orderId: string;
  orderNumber: number;
  orderLineId: string;
  file: WorkshopBoardFile;
  /** Design size of the print; tiles of different sizes never share a sheet. */
  printSize?: { widthCm: number; heightCm: number };
}

/** What differs between products: the composer, the PDF paper and the history kind. */
export interface SheetBatchProduct<T extends SheetBatchTile> {
  historyKind: WorkshopBatchKind;
  /** `files` are the sheet's designs that downloaded; `sheet` all its tiles (one print size). */
  compose: (files: readonly File[], sheet: readonly T[]) => Promise<{ blob: Blob; aspectWarnings: number }>;
  buildPdf: (pngPages: readonly Uint8Array[]) => Promise<Uint8Array>;
  pdfFileName: (orderNumbers: readonly (number | null)[], pageCount: number) => string;
}

export interface RunSheetSectionBatchArgs<T extends SheetBatchTile> {
  readonly product: SheetBatchProduct<T>;
  /** Already filtered + split by the caller: every sheet holds one print size. */
  readonly tilesInSheets: readonly (readonly T[])[];
  /** Progress callback — pure UI concern, called synchronously in-between
   *  async steps so modal animations stay responsive. */
  readonly onProgress: (p: MugBatchProgress) => void;
}

export async function runSheetSectionBatch<T extends SheetBatchTile>(
  args: RunSheetSectionBatchArgs<T>,
): Promise<MugBatchRunResult> {
  const { tilesInSheets, onProgress, product } = args;
  const flat = tilesInSheets.flat();
  const result: MugBatchRunResult = {
    sheetsGenerated: 0,
    sheetsFailed: 0,
    totalTiles: flat.length,
    fetchFailures: 0,
    aspectWarnings: 0,
    statusesUpdated: 0,
    statusesFailed: 0,
    uploadFailures: 0,
  };

  if (tilesInSheets.length === 0 || flat.length === 0) {
    onProgress({ stage: "done", current: 0, total: 0 });
    return result;
  }

  // ─ Stage 1: fetch all designs upfront. We keep the per-tile mapping so a
  //   single fetch failure drops only that tile, not the whole sheet.
  //
  // Route through `/api/download/:fileId` — it handles both local-dev (reads
  // from disk) and prod (presigns the R2 object), so we never have to care
  // about the raw storage key stored in `file.fileUrl`.
  onProgress({ stage: "fetching", current: 0, total: flat.length });
  const fetchedByTileIndex = new Map<number, File>();
  /** Copies of one design are downloaded once. */
  const fetchedById = new Map<string, File>();
  /** Tiles that did not make it into the PDF (fetch or sheet failure). */
  const failedTileIndexes = new Set<number>();
  for (let i = 0; i < flat.length; i += 1) {
    const tile = flat[i]!;
    try {
      let file = fetchedById.get(tile.file.id);
      if (!file) {
        const res = await fetch(`/api/download/${tile.file.id}`, {
          credentials: "include",
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blob = await res.blob();
        const name = tile.file.fileName || `${product.historyKind}-${i + 1}.png`;
        file = new File([blob], name, { type: blob.type || "image/png" });
        fetchedById.set(tile.file.id, file);
      }
      fetchedByTileIndex.set(i, file);
    } catch (error) {
      console.error(
        `runSheetSectionBatch: fetch failed for fileId=${tile.file.id} (${tile.file.fileName}):`,
        error,
      );
      result.fetchFailures += 1;
      failedTileIndexes.add(i);
    }
    onProgress({ stage: "fetching", current: i + 1, total: flat.length });
  }

  // ─ Stage 2: compose each sheet into a PNG, then pack them all into one
  //   PDF. We keep a running `cursor` into `flat` so the per-sheet tile
  //   indices line up with `fetchedByTileIndex`.
  const totalSheets = tilesInSheets.length;
  const pagePngs: Uint8Array[] = [];
  const pdfOrderNumbers: (number | null)[] = [];
  let pdfTileCount = 0;
  let cursor = 0;
  /** Sheets already composed, by the files on them: copies of one design are not drawn again. */
  const composedSheets = new Map<string, { png: Uint8Array; aspectWarnings: number }>();
  for (let s = 0; s < totalSheets; s += 1) {
    const sheet = tilesInSheets[s]!;
    const files: File[] = [];
    const orderNumbers: (number | null)[] = [];
    const sheetStart = cursor;
    for (let j = 0; j < sheet.length; j += 1) {
      const tile = sheet[j]!;
      const fetched = fetchedByTileIndex.get(cursor + j);
      if (fetched) {
        files.push(fetched);
        orderNumbers.push(tile.orderNumber);
      }
    }
    cursor += sheet.length;

    onProgress({ stage: "composing", current: s + 1, total: totalSheets });

    // Every tile on this sheet failed to download — nothing left to print.
    if (files.length === 0) {
      console.warn(
        `runSheetSectionBatch: sheet ${s + 1} has no fetched files, skipping compose`,
      );
      for (let j = 0; j < sheet.length; j += 1) failedTileIndexes.add(sheetStart + j);
      result.sheetsFailed += 1;
      continue;
    }

    try {
      // One print size per sheet (the splitter guarantees it).
      const sheetKey = JSON.stringify([
        sheet[0]?.printSize ?? null,
        sheet.flatMap((tile, j) => (fetchedByTileIndex.has(sheetStart + j) ? [tile.file.id] : [])),
      ]);
      let composed = composedSheets.get(sheetKey);
      if (!composed) {
        const fresh = await product.compose(files, sheet);
        composed = {
          png: new Uint8Array(await fresh.blob.arrayBuffer()),
          aspectWarnings: fresh.aspectWarnings,
        };
        composedSheets.set(sheetKey, composed);
      }
      result.aspectWarnings += composed.aspectWarnings;
      pagePngs.push(composed.png);
      pdfOrderNumbers.push(...orderNumbers);
      pdfTileCount += files.length;
    } catch (composeError) {
      console.error(
        `runSheetSectionBatch: compose failed for sheet ${s + 1}:`,
        composeError,
      );
      for (let j = 0; j < sheet.length; j += 1) failedTileIndexes.add(sheetStart + j);
      result.sheetsFailed += 1;
    }
  }

  if (pagePngs.length > 0) {
    let pdfBlob: Blob | null = null;
    const fileName = product.pdfFileName(pdfOrderNumbers, pagePngs.length);
    try {
      const pdfBytes = await product.buildPdf(pagePngs);
      const copy = new ArrayBuffer(pdfBytes.byteLength);
      new Uint8Array(copy).set(pdfBytes);
      pdfBlob = new Blob([copy], { type: "application/pdf" });
      downloadBlob(pdfBlob, fileName);
      result.sheetsGenerated = pagePngs.length;
    } catch (pdfError) {
      console.error("runSheetSectionBatch: PDF build failed:", pdfError);
      result.sheetsFailed += pagePngs.length;
    }

    // History upload is best-effort: a failure here doesn't invalidate the
    // download the operator already has.
    if (pdfBlob) {
      try {
        await uploadWorkshopBatch({
          kind: product.historyKind,
          fileName,
          tileCount: pdfTileCount,
          blob: pdfBlob,
        });
      } catch (uploadError) {
        console.error("runSheetSectionBatch: history upload failed:", uploadError);
        result.uploadFailures += 1;
      }
    }
  }

  // ─ Stage 3: mark the batched LINES «Печатается» (PRINTING), one call per
  // order in parallel. Only these lines change: the order's other lines
  // (a banner, a mug in another batch…) keep their status, and the server
  // re-derives the order status from all of its lines.
  //
  // Only when at least one sheet actually landed on disk — otherwise we
  // leave the statuses alone so the operator can retry. A line with a tile
  // that is not in the PDF (download or sheet failed) keeps waiting too.
  const promoted =
    result.sheetsGenerated > 0 ? mugTilesOfPrintedLines(flat, failedTileIndexes) : [];
  onProgress({
    stage: "updating-status",
    current: 0,
    total: mugOrderIdsToPromote(promoted).length,
  });

  if (promoted.length > 0) {
    const { updated, failed } = await markLinesPrinting(promoted, (current, total) =>
      onProgress({ stage: "updating-status", current, total }),
    );
    result.statusesUpdated += updated;
    result.statusesFailed += failed;
  }

  onProgress({ stage: "done", current: flat.length, total: flat.length });
  return result;
}
