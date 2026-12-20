"use strict";

/**
 * Browser-side orchestrator for the "assemble & send to workshop" button on
 * the notebook section of `/admin/workshop-board`.
 *
 *   1. For each batch (≤ 8 tiles): fetch original PNGs, run
 *      `composeNotebookBatchPng`, hand the operator a `downloadBlob`, and
 *      best-effort POST into the 6-month history.
 *   2. After all batches: `PATCH /api/orders/:id/lines/status` → the lines whose
 *      covers landed in a downloaded PNG PRINTING, per unique `orderId`.
 *
 * All failures are isolated — one bad `fetch` doesn't kill the batch, one
 * bad batch doesn't kill the status update. Everything is tallied into the
 * returned {@link BatchRunResult} so the modal can render a summary.
 *
 * Each cover is drawn at its line's print size (turned upright when it lies
 * the other way, fitted whole when its proportions differ — the warnings come
 * back per file). A line whose file is a PDF or not a PNG / JPEG at all cannot
 * go on the PNG: it is left out whole and keeps waiting, the others are
 * composed. Only lines with a cover in a downloaded PNG go «Печатается».
 */

import {
  buildNotebookBatchFileName,
} from "@/lib/notebook/parseNotebookColorFromFileName";
import {
  composeNotebookBatchPng,
  downloadBlob,
} from "@/lib/notebook/composeNotebookBatchPng";
import type { NotebookTileWarning } from "@/lib/notebook/notebookBatchPlan";
import { uploadWorkshopBatch } from "@/lib/workshopBatches/uploadClient";
import type { NotebookBatchTileFromSection } from "./notebookBatchFromSection";
import { boardLineKey, markLinesPrinting } from "./lineStatusClient";
import { notebookFileKind, orderIdsToPromote } from "./notebookBatchFromSection";

// ─── Types ──────────────────────────────────────────────────────────────────

export type BatchStage =
  | "fetching"
  | "composing"
  | "updating-status"
  | "done";

export interface BatchProgress {
  stage: BatchStage;
  /** 1-based position inside the stage (file index while fetching, batch
   *  index while composing, order index while updating status). */
  current: number;
  /** Total items for the current stage. */
  total: number;
}

export interface BatchRunResult {
  /** Number of PNGs the operator received on disk. */
  batchesGenerated: number;
  /** Number of PNGs we failed to compose (counted separately from fetch
   *  failures — a batch is only "failed to compose" after we have all
   *  blobs for it). */
  batchesFailed: number;
  /** Total tiles the runner started with (= fresh snapshot size). */
  totalTiles: number;
  /** Tiles skipped because their fetch failed. */
  fetchFailures: number;
  /** Orders whose batched lines were marked PRINTING. */
  statusesUpdated: number;
  /** Line status PATCHes (one per order) that returned non-2xx. */
  statusesFailed: number;
  /** History uploads that failed (non-fatal; download still succeeded). */
  uploadFailures: number;
  /** Lines left out of the PNGs (they keep waiting): the file is a PDF or not a PNG / JPEG. */
  leftOut: NotebookLeftOutLine[];
  /** Covers that are in a PNG but need a look (turned, fitted, low resolution, another size). */
  tileNotices: NotebookTileNotice[];
}

export interface NotebookLeftOutLine {
  orderNumber: number;
  orderLineId: string;
  fileName: string;
  reason: "pdf" | "unreadable";
}

export interface NotebookTileNotice {
  orderNumber: number;
  fileName: string;
  /** How many copies of the file are in the PNGs with these warnings. */
  copies: number;
  warnings: NotebookTileWarning[];
}

export interface RunNotebookSectionBatchArgs {
  /** Already filtered + pre-split by the caller via `splitNotebookTilesIntoBatches`. */
  readonly tilesInBatches: readonly (readonly NotebookBatchTileFromSection[])[];
  /** Progress callback — pure UI concern, called synchronously in-between
   *  async steps so modal animations stay responsive. */
  readonly onProgress: (p: BatchProgress) => void;
}

// ─── Public entry point ─────────────────────────────────────────────────────

export async function runNotebookSectionBatch(
  args: RunNotebookSectionBatchArgs,
): Promise<BatchRunResult> {
  const { tilesInBatches, onProgress } = args;
  const flat = tilesInBatches.flat();
  const result: BatchRunResult = {
    batchesGenerated: 0,
    batchesFailed: 0,
    totalTiles: flat.length,
    fetchFailures: 0,
    statusesUpdated: 0,
    statusesFailed: 0,
    uploadFailures: 0,
    leftOut: [],
    tileNotices: [],
  };

  if (tilesInBatches.length === 0 || flat.length === 0) {
    onProgress({ stage: "done", current: 0, total: 0 });
    return result;
  }

  // ─ Stage 1: fetch all blobs upfront.  We keep the per-tile mapping so
  //   a single fetch failure drops only that tile, not the whole batch.
  //   File is the only shape `composeNotebookBatchPng` accepts.
  //
  // Route through `/api/download/:fileId` — same endpoint used by
  // `FileLightbox`. It handles both local-dev (reads from disk) and prod
  // (presigns the R2 object), so we never have to care about the raw
  // storage key stored in `file.fileUrl`.
  onProgress({ stage: "fetching", current: 0, total: flat.length });
  const fetchedByTileIndex = new Map<number, File>();
  for (let i = 0; i < flat.length; i += 1) {
    const tile = flat[i]!;
    try {
      const res = await fetch(`/api/download/${tile.file.id}`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const name = tile.file.fileName || `tile-${i + 1}.png`;
      fetchedByTileIndex.set(
        i,
        new File([blob], name, {
          type: blob.type || "image/png",
        }),
      );
    } catch (error) {
      console.error(
        `runNotebookSectionBatch: fetch failed for fileId=${tile.file.id} (${tile.file.fileName}):`,
        error,
      );
      result.fetchFailures += 1;
    }
    onProgress({ stage: "fetching", current: i + 1, total: flat.length });
  }

  // ─ Stage 1b: the composer opens PNG / JPEG only. A line whose file is a
  //   PDF (or anything else) is left out whole — never printed in part —
  //   and keeps waiting; the operator is told which file to convert.
  const leftOutKeys = new Set<string>();
  for (const [i, file] of fetchedByTileIndex) {
    const kind = notebookFileKind(new Uint8Array(await file.slice(0, 1024).arrayBuffer()));
    if (kind === "png" || kind === "jpeg") continue;
    const tile = flat[i]!;
    const key = boardLineKey(tile.orderId, tile.orderLineId);
    if (leftOutKeys.has(key)) continue;
    leftOutKeys.add(key);
    result.leftOut.push({
      orderNumber: tile.orderNumber,
      orderLineId: tile.orderLineId,
      fileName: tile.file.fileName,
      reason: kind === "pdf" ? "pdf" : "unreadable",
    });
  }
  const isLeftOut = (t: NotebookBatchTileFromSection): boolean => leftOutKeys.has(boardLineKey(t.orderId, t.orderLineId));

  // ─ Stage 2: compose each batch. We keep a running `cursor` into `flat`
  //   so the per-batch tile indices line up with `fetchedByTileIndex`.
  const totalBatches = tilesInBatches.length;
  /** Lines with a cover in a downloaded PNG (or a lone back cover printed from its own file). */
  const printedKeys = new Set<string>();
  const noticeByFile = new Map<string, NotebookTileNotice>();
  let cursor = 0;
  for (let b = 0; b < totalBatches; b += 1) {
    const batch = tilesInBatches[b]!;
    const files: File[] = [];
    const batchTiles: NotebookBatchTileFromSection[] = [];
    for (let j = 0; j < batch.length; j += 1) {
      const tile = batch[j]!;
      const fetched = fetchedByTileIndex.get(cursor + j);
      if (fetched && !isLeftOut(tile)) {
        files.push(fetched);
        batchTiles.push(tile);
      }
    }
    cursor += batch.length;

    onProgress({ stage: "composing", current: b + 1, total: totalBatches });

    // A lone back cover (one two-sided notebook): printed from its own file, no PNG.
    if (batch.length === 1 && batch[0]!.side === "back") {
      if (!isLeftOut(batch[0]!)) printedKeys.add(boardLineKey(batch[0]!.orderId, batch[0]!.orderLineId));
      continue;
    }

    // Composer min is 2 — if too many tiles dropped out, skip the batch.
    if (files.length < 2) {
      console.warn(
        `runNotebookSectionBatch: batch ${b + 1} has only ${files.length} fetched files, skipping compose`,
      );
      // A batch of left-out lines only is not a failed layout: they are reported apart.
      if (!batch.every(isLeftOut)) result.batchesFailed += 1;
      continue;
    }

    try {
      const composed = await composeNotebookBatchPng(files, {
        printSizesCm: batchTiles.map((t) => t.printSize ?? null),
      });
      const fileName = buildNotebookBatchFileName(batchTiles.map((t) => t.parsed), new Date(), batch[0]?.side ?? "front");
      downloadBlob(composed.blob, fileName);
      result.batchesGenerated += 1;
      for (const [j, tile] of batchTiles.entries()) {
        printedKeys.add(boardLineKey(tile.orderId, tile.orderLineId));
        const warnings = composed.plan[j]?.warnings ?? [];
        if (warnings.length === 0) continue;
        const key = `${tile.file.id}|${JSON.stringify(warnings)}`;
        const seen = noticeByFile.get(key);
        if (seen) seen.copies += 1;
        else noticeByFile.set(key, { orderNumber: tile.orderNumber, fileName: tile.file.fileName, copies: 1, warnings });
      }

      // History upload is best-effort: a failure here doesn't invalidate
      // the download the operator already has.
      try {
        await uploadWorkshopBatch({
          kind: "notebook",
          fileName,
          tileCount: files.length,
          blob: composed.blob,
        });
      } catch (uploadError) {
        console.error(
          `runNotebookSectionBatch: history upload failed for batch ${b + 1}:`,
          uploadError,
        );
        result.uploadFailures += 1;
      }
    } catch (composeError) {
      console.error(
        `runNotebookSectionBatch: compose failed for batch ${b + 1}:`,
        composeError,
      );
      result.batchesFailed += 1;
    }
  }
  result.tileNotices = [...noticeByFile.values()];

  // ─ Stage 3: mark the batched LINES «Печатается» (PRINTING), one call per
  // order in parallel. Only these lines change: the order's other lines
  // (a banner, a mug in another batch…) keep their status, and the server
  // re-derives the order status from all of its lines.
  //
  // Only lines whose cover landed in a downloaded PNG: a left-out line, or
  // one whose every batch failed, keeps waiting so the operator can retry.
  const promoted = flat.filter((t) => printedKeys.has(boardLineKey(t.orderId, t.orderLineId)));
  onProgress({
    stage: "updating-status",
    current: 0,
    total: orderIdsToPromote(promoted).length,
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
