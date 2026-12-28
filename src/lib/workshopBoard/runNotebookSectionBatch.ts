"use strict";

/**
 * Browser-side orchestrator for the "assemble & send to workshop" button on
 * the notebook section of `/admin/workshop-board`.
 *
 *   1. Fetch every cover file; a line whose file did not download, is a PDF
 *      or does not open as PNG / JPEG is left out whole (never printed in
 *      part) and keeps waiting.
 *   2. Split the remaining covers into PNGs again (`planNotebookRun`: ≤ 8
 *      covers, fronts and backs apart), so a valid line is printed whenever
 *      two covers of its side remain — a left-out neighbour never strands it.
 *      For each PNG: `composeNotebookBatchPng`, hand the operator a
 *      `downloadBlob`, best-effort POST into the 6-month history.
 *   3. `PATCH /api/orders/:id/lines/status` → PRINTING for the lines whose
 *      every cover is in a downloaded PNG (a lone back cover of one two-sided
 *      notebook is printed from its own file), per unique `orderId`.
 *
 * All failures are isolated — one bad `fetch` doesn't kill the batch, one
 * bad batch doesn't kill the status update. Everything is tallied into the
 * returned {@link BatchRunResult} so the modal can render a summary; every
 * line that keeps waiting is named with its reason (`leftOut`).
 *
 * Each cover is drawn at its line's print size (turned upright when it lies
 * the other way, fitted whole when its proportions differ — the warnings come
 * back per file).
 */

import {
  buildNotebookBatchFileName,
} from "@/lib/notebook/parseNotebookColorFromFileName";
import {
  NOTEBOOK_BATCH_MAX_FILES,
  composeNotebookBatchPng,
  downloadBlob,
} from "@/lib/notebook/composeNotebookBatchPng";
import type { NotebookTileWarning } from "@/lib/notebook/notebookBatchPlan";
import { cleanFileForPrint } from "@/lib/printClean/cleanInBrowser";
import { uploadWorkshopBatch } from "@/lib/workshopBatches/uploadClient";
import type { NotebookBatchTileFromSection } from "./notebookBatchFromSection";
import { boardLineKey, markLinesPrinting } from "./lineStatusClient";
import { notebookFileKind, orderIdsToPromote, planNotebookRun } from "./notebookBatchFromSection";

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
  /** PNGs whose compose threw (their lines are also named in `leftOut`, reason «compose»). */
  batchesFailed: number;
  /** Total tiles the runner started with (= fresh snapshot size). */
  totalTiles: number;
  /** Tiles whose fetch failed (their lines keep waiting). */
  fetchFailures: number;
  /** Orders whose batched lines were marked PRINTING. */
  statusesUpdated: number;
  /** Line status PATCHes (one per order) that returned non-2xx. */
  statusesFailed: number;
  /** History uploads that failed (non-fatal; download still succeeded). */
  uploadFailures: number;
  /** Lines that keep waiting, each with its reason (one entry per line). */
  leftOut: NotebookLeftOutLine[];
  /** Covers that are in a PNG but need a look (turned, fitted, low resolution, another size). */
  tileNotices: NotebookTileNotice[];
}

/**
 * Why a line is not printed this time: its file is a PDF / does not open as
 * PNG or JPEG; its front cover would be the only one of the run (a PNG needs
 * two); or the PNG it was on could not be built.
 */
export type NotebookLeftOutReason = "pdf" | "unreadable" | "alone" | "compose";

export interface NotebookLeftOutLine {
  orderNumber: number;
  orderLineId: string;
  fileName: string;
  reason: NotebookLeftOutReason;
}

export interface NotebookTileNotice {
  orderNumber: number;
  fileName: string;
  /** How many copies of the file are in the PNGs with these warnings. */
  copies: number;
  warnings: NotebookTileWarning[];
}

export interface RunNotebookSectionBatchArgs {
  /** The fresh covers in board order (`filterTilesReadyForBatch`); the runner splits them into PNGs. */
  readonly tiles: readonly NotebookBatchTileFromSection[];
  /** Progress callback — pure UI concern, called synchronously in-between
   *  async steps so modal animations stay responsive. */
  readonly onProgress: (p: BatchProgress) => void;
}

/** Opens the file as the composer will (EXIF applied); false = it cannot go on a PNG. Browser only. */
async function decodes(file: File): Promise<boolean> {
  if (typeof createImageBitmap !== "function") return true;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    bitmap.close?.();
    return true;
  } catch {
    return false;
  }
}

// ─── Public entry point ─────────────────────────────────────────────────────

export async function runNotebookSectionBatch(
  args: RunNotebookSectionBatchArgs,
): Promise<BatchRunResult> {
  const { onProgress } = args;
  const flat = [...args.tiles];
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

  if (flat.length === 0) {
    onProgress({ stage: "done", current: 0, total: 0 });
    return result;
  }

  const lineKey = (t: NotebookBatchTileFromSection): string => boardLineKey(t.orderId, t.orderLineId);
  /** Lines that keep waiting, whatever the reason (a failed download is counted, not named). */
  const outKeys = new Set<string>();
  const leaveOut = (t: NotebookBatchTileFromSection, reason: NotebookLeftOutReason | null): void => {
    const key = lineKey(t);
    if (outKeys.has(key)) return;
    outKeys.add(key);
    if (reason) result.leftOut.push({ orderNumber: t.orderNumber, orderLineId: t.orderLineId, fileName: t.file.fileName, reason });
  };

  // ─ Stage 1: fetch all blobs upfront, keyed by tile. Route through
  //   `/api/download/:fileId` — same endpoint used by `FileLightbox`. It
  //   handles both local-dev (reads from disk) and prod (presigns the R2
  //   object), so we never have to care about the raw storage key.
  onProgress({ stage: "fetching", current: 0, total: flat.length });
  const fetched = new Map<NotebookBatchTileFromSection, File>();
  for (let i = 0; i < flat.length; i += 1) {
    const tile = flat[i]!;
    try {
      const res = await fetch(`/api/download/${tile.file.id}`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const name = tile.file.fileName || `tile-${i + 1}.png`;
      fetched.set(tile, new File([blob], name, { type: blob.type || "image/png" }));
    } catch (error) {
      console.error(
        `runNotebookSectionBatch: fetch failed for fileId=${tile.file.id} (${tile.file.fileName}):`,
        error,
      );
      result.fetchFailures += 1;
      // The line's other covers would print without this one: it waits whole.
      leaveOut(tile, null);
    }
    onProgress({ stage: "fetching", current: i + 1, total: flat.length });
  }

  // ─ Stage 1b: the composer opens PNG / JPEG only. A line whose file is a
  //   PDF (or anything else, or a broken picture) is left out whole — never
  //   printed in part — and keeps waiting; the operator is told which file.
  const cleaned = new Map<string, File>();
  for (const [tile, file] of fetched) {
    if (outKeys.has(lineKey(tile))) continue;
    const kind = notebookFileKind(new Uint8Array(await file.slice(0, 1024).arrayBuffer()));
    if (kind === "pdf") leaveOut(tile, "pdf");
    else if (kind === "other" || !(await decodes(file))) leaveOut(tile, "unreadable");
    else {
      // UV lays white under every dot, even an invisible one: no hidden spots on the sheet.
      // Copies of one cover share the cleaned file.
      let clean = cleaned.get(tile.file.id);
      if (!clean) cleaned.set(tile.file.id, (clean = await cleanFileForPrint(file)));
      fetched.set(tile, clean);
    }
  }

  // ─ Stage 2: the remaining covers split again, then each PNG composed.
  const plan = planNotebookRun(flat, outKeys, NOTEBOOK_BATCH_MAX_FILES);
  for (const tile of plan.alone) leaveOut(tile, "alone");

  /** Covers that are in a downloaded PNG (or a lone back printed from its own file). */
  const printed = new Set<NotebookBatchTileFromSection>();
  const noticeByFile = new Map<string, NotebookTileNotice>();
  for (const [b, batch] of plan.batches.entries()) {
    onProgress({ stage: "composing", current: b + 1, total: plan.batches.length });
    const files = batch.map((t) => fetched.get(t)!);
    try {
      const composed = await composeNotebookBatchPng(files, {
        printSizesCm: batch.map((t) => t.printSize ?? null),
      });
      const fileName = buildNotebookBatchFileName(batch.map((t) => t.parsed), new Date(), batch[0]?.side ?? "front");
      downloadBlob(composed.blob, fileName);
      result.batchesGenerated += 1;
      for (const [j, tile] of batch.entries()) {
        printed.add(tile);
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
      for (const tile of batch) leaveOut(tile, "compose");
    }
  }
  // A lone back cover (one two-sided notebook): printed from its own file,
  // once its front is in a PNG.
  for (const back of plan.loneBacks) {
    const front = flat.filter((t) => lineKey(t) === lineKey(back) && t.side !== "back");
    if (front.every((t) => printed.has(t))) printed.add(back);
  }
  result.tileNotices = [...noticeByFile.values()];

  // ─ Stage 3: mark the batched LINES «Печатается» (PRINTING), one call per
  // order in parallel. Only these lines change: the order's other lines
  // (a banner, a mug in another batch…) keep their status, and the server
  // re-derives the order status from all of its lines.
  //
  // Only a line whose every cover is printed: a left-out line, or one with a
  // cover on a PNG that failed, keeps waiting so the operator can retry.
  const complete = (key: string): boolean => !outKeys.has(key) && flat.every((t) => lineKey(t) !== key || printed.has(t));
  const promoted = flat.filter((t) => complete(lineKey(t)));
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
