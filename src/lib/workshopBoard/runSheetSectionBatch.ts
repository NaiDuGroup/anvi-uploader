"use strict";

/**
 * Browser-side orchestrator shared by the sublimation sheet batchers of
 * `/admin/workshop-board` (mugs on A4, pillows on A3):
 *
 *   1. Re-read the board: lines another worker has started (or that changed)
 *      since the dialog opened are dropped. Again right before the file is
 *      handed over.
 *   2. Fetch and decode the designs. A line with a design that cannot be read
 *      is left out completely — never printed in part.
 *   3. Put the sheets together into a multi-page PDF (several files when one
 *      would not fit the history limit and the product splits).
 *   4. Prints that will not come out as their file looks (mugs: a file
 *      turned a quarter, a file letterboxed) are shown to the operator, who
 *      downloads anyway or stops — before anything is handed over or marked.
 *   5. Hand the files to the operator, then mark the LINES «Печатается» at
 *      once, then save the files to the 6-month history. History is last: a
 *      slow upload or a closed tab must not leave printed lines waiting.
 *
 * Nothing is handed over or marked until every file is ready. What was left
 * out, and why, is in the returned {@link MugBatchRunResult}.
 */

import { disposeBitmap, loadImageBitmap } from "@/lib/mug/composeMugSheetPng";
import { downloadBlob } from "@/lib/notebook/composeNotebookBatchPng";
import { WORKSHOP_BATCH_MAX_BYTES } from "@/lib/workshopBatches/limits";
import { uploadWorkshopBatch, type WorkshopBatchKind } from "@/lib/workshopBatches/uploadClient";
import type { WorkshopBoardFile } from "./types";
import { boardLineKey, markLinesPrinting } from "./lineStatusClient";
import { mugOrderIdsToPromote } from "./mugBatchFromSection";

// ─── Types ──────────────────────────────────────────────────────────────────

export type MugBatchStage =
  | "checking"
  | "fetching"
  | "composing"
  | "updating-status"
  | "uploading"
  | "done";

export interface MugBatchProgress {
  stage: MugBatchStage;
  /** 1-based position inside the stage (file index while fetching, sheet
   *  index while composing, order index while updating status, PDF file while
   *  uploading). */
  current: number;
  /** Total items for the current stage. */
  total: number;
}

/** Why a line is not in the PDF and keeps waiting. */
export type LeftOutReason =
  /** Started, finished, flagged or edited since the dialog opened. */
  | "changed"
  /** The file could not be downloaded. */
  | "download"
  /** Not a picture the browser can open, or damaged. */
  | "unreadable"
  /** Its sheet could not be put together. */
  | "compose";

export interface LeftOutLine {
  orderNumber: number;
  orderLineId: string;
  /** The file at fault; null when it is about the line. */
  fileName: string | null;
  reason: LeftOutReason;
}

export interface SheetBatchFile {
  fileName: string;
  blob: Blob;
  sheets: number;
  /** In the 6-month history: «too_big» and «failed» were not saved. */
  history: "saved" | "too_big" | "failed";
}

/**
 * A print that will not come out as its file looks, named for the operator
 * before the download: `turned` — the file stands across its print area and
 * is turned a quarter (its top may end up on the other side); `letterbox` —
 * its proportions differ, it is fitted whole and white fields stay.
 */
export interface SheetTileWarning {
  orderNumber: number;
  orderLineId: string;
  fileId: string;
  fileName: string;
  kind: "turned" | "letterbox";
  /** The print area it goes into (cm, unrotated; mugs: width around the mug). */
  printSize?: { widthCm: number; heightCm: number };
  /** `turned`: which way. */
  direction?: "cw" | "ccw";
  /** `letterbox`: width / height of the file as it is laid (after its turn). */
  aspectRatio?: number;
}

export interface MugBatchRunResult {
  /** Number of sheets (= PDF pages) the operator received on disk. */
  sheetsGenerated: number;
  /** Sheets that were ready but whose PDF could not be built. */
  sheetsFailed: number;
  /** Total tiles the runner started with (= fresh snapshot size). */
  totalTiles: number;
  /** Tiles whose aspect ratio drifted from the print size and were letterboxed. */
  aspectWarnings: number;
  /** What the operator was shown before the download (one per line, file and kind). */
  warnings: SheetTileWarning[];
  /** The operator stopped at the warnings: nothing was handed over or marked. */
  cancelled: boolean;
  /** Mugs: prints that went without a label tab (no room on their sheet). */
  unlabeledTiles: number;
  /** Orders whose batched lines were marked PRINTING. */
  statusesUpdated: number;
  /** Line status PATCHes (one per order) that returned non-2xx. */
  statusesFailed: number;
  /** PDF files handed to the operator. */
  files: SheetBatchFile[];
  /** Lines that are not in the PDF and keep waiting. */
  leftOut: LeftOutLine[];
}

/** One print on a sheet with its origin, so the runner can roll line statuses. */
export interface SheetBatchTile {
  orderId: string;
  orderNumber: number;
  orderLineId: string;
  file: WorkshopBoardFile;
  /** Design size of the print (mugs: sizes may share a sheet, pillows: never). */
  printSize?: { widthCm: number; heightCm: number };
}

/** A PDF being put together, sheet by sheet. */
export interface SheetBook<T extends SheetBatchTile> {
  /**
   * Adds one sheet; «full» = it does not fit this file any more, start another (never for an empty book).
   * `warnings`: prints of the sheet the operator must see before the download (mugs).
   */
  add: (
    files: readonly File[],
    sheet: readonly T[],
  ) => Promise<{ aspectWarnings: number; warnings?: readonly SheetTileWarning[]; /** Mugs: prints of the sheet without a label tab. */ unlabeled?: number } | "full">;
  build: () => Promise<Uint8Array>;
}

/** What differs between products: the sheet splitter, the PDF and the history kind. */
export interface SheetBatchProduct<T extends SheetBatchTile> {
  historyKind: WorkshopBatchKind;
  /** Tiles per sheet, in board order (the product decides whether sizes mix). */
  split: (tiles: readonly T[]) => T[][];
  startBook: () => Promise<SheetBook<T>> | SheetBook<T>;
  pdfFileName: (orderNumbers: readonly (number | null)[], pageCount: number) => string;
}

export interface RunSheetSectionBatchArgs<T extends SheetBatchTile> {
  readonly product: SheetBatchProduct<T>;
  /** Prints of the waiting lines, in board order. */
  readonly tiles: readonly T[];
  /** The same list from the board as it is now. Throws when it cannot be read: nothing is printed then. */
  readonly rereadTiles: () => Promise<readonly T[]>;
  /** Progress callback — pure UI concern, called synchronously in-between
   *  async steps so modal animations stay responsive. */
  readonly onProgress: (p: MugBatchProgress) => void;
  /**
   * Asked when the sheets carry warnings, before anything is handed over or
   * marked: true = download anyway, false = stop. Asked again only for
   * warnings not seen yet. Without it the run goes on as before.
   */
  readonly confirmWarnings?: (warnings: readonly SheetTileWarning[]) => Promise<boolean>;
}

// ─── Helpers ────────────────────────────────────────────────────────────────

const lineKey = (t: SheetBatchTile): string => boardLineKey(t.orderId, t.orderLineId);

/** Per line: what would be printed. A line whose files, copies or size changed gets another signature. */
export function sheetLineSignatures(tiles: readonly SheetBatchTile[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const t of tiles) {
    const part = `${t.file.id}@${t.printSize?.widthCm ?? ""}x${t.printSize?.heightCm ?? ""}`;
    out.set(lineKey(t), `${out.get(lineKey(t)) ?? ""}|${part}`);
  }
  return out;
}

/** Lines of `tiles` that no longer wait, or would print something else. Pure. */
export function changedLineKeys(tiles: readonly SheetBatchTile[], now: readonly SheetBatchTile[]): Set<string> {
  const current = sheetLineSignatures(now);
  const out = new Set<string>();
  for (const [key, signature] of sheetLineSignatures(tiles)) if (current.get(key) !== signature) out.add(key);
  return out;
}

const warningKey = (w: SheetTileWarning): string => `${w.orderLineId}|${w.fileId}|${w.kind}`;

/** One warning per line, file and kind (copies of a file and repeated sheets say it once), in board order. */
export function uniqueSheetWarnings(warnings: readonly SheetTileWarning[]): SheetTileWarning[] {
  const seen = new Set<string>();
  return warnings.filter((w) => {
    const key = warningKey(w);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** «a.pdf» → «a_part-2-of-3.pdf». */
export function partFileName(fileName: string, part: number, parts: number): string {
  return parts < 2 ? fileName : fileName.replace(/\.pdf$/i, "") + `_part-${part}-of-${parts}.pdf`;
}

/** Between two downloads: browsers drop files that are handed over in the same instant. */
const DOWNLOAD_GAP_MS = 400;

interface BuiltPart<T> {
  sheets: T[][];
  book: SheetBook<T & SheetBatchTile>;
}

// ─── Runner ─────────────────────────────────────────────────────────────────

export async function runSheetSectionBatch<T extends SheetBatchTile>(
  args: RunSheetSectionBatchArgs<T>,
): Promise<MugBatchRunResult> {
  const { onProgress, product, rereadTiles } = args;
  const result: MugBatchRunResult = {
    sheetsGenerated: 0,
    sheetsFailed: 0,
    totalTiles: args.tiles.length,
    aspectWarnings: 0,
    warnings: [],
    cancelled: false,
    unlabeledTiles: 0,
    statusesUpdated: 0,
    statusesFailed: 0,
    files: [],
    leftOut: [],
  };
  let tiles: T[] = [...args.tiles];

  /** Takes whole lines out of the run and says why (one entry per line, the first reason). */
  const leaveOut = (keys: ReadonlySet<string>, reason: LeftOutReason, fileAtFault?: (t: T) => boolean): void => {
    const told = new Set<string>();
    for (const t of tiles) {
      if (!keys.has(lineKey(t)) || told.has(lineKey(t)) || (fileAtFault && !fileAtFault(t))) continue;
      told.add(lineKey(t));
      result.leftOut.push({
        orderNumber: t.orderNumber,
        orderLineId: t.orderLineId,
        fileName: fileAtFault ? t.file.fileName : null,
        reason,
      });
    }
    tiles = tiles.filter((t) => !keys.has(lineKey(t)));
  };
  const dropChanged = async (): Promise<boolean> => {
    const changed = changedLineKeys(tiles, await rereadTiles());
    if (changed.size > 0) leaveOut(changed, "changed");
    return changed.size > 0;
  };
  const done = (): MugBatchRunResult => {
    onProgress({ stage: "done", current: result.totalTiles, total: result.totalTiles });
    return result;
  };
  if (tiles.length === 0) return done();

  onProgress({ stage: "checking", current: 0, total: 1 });
  await dropChanged();

  // ─ Fetch and decode every design once (copies and sides share files).
  //
  // Route through `/api/download/:fileId` — it handles both local-dev (reads
  // from disk) and prod (presigns the R2 object), so we never have to care
  // about the raw storage key stored in `file.fileUrl`.
  const files = new Map<string, File>();
  const badFiles = new Map<string, "download" | "unreadable">();
  const wanted: WorkshopBoardFile[] = [...new Map(tiles.map((t) => [t.file.id, t.file])).values()];
  for (const [i, f] of wanted.entries()) {
    onProgress({ stage: "fetching", current: i, total: wanted.length });
    try {
      const res = await fetch(`/api/download/${f.id}`, { credentials: "include" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      files.set(f.id, new File([blob], f.fileName || `${product.historyKind}-${i + 1}.png`, { type: blob.type || "image/png" }));
    } catch (error) {
      console.error(`runSheetSectionBatch: fetch failed for fileId=${f.id} (${f.fileName}):`, error);
      badFiles.set(f.id, "download");
      continue;
    }
    try {
      disposeBitmap(await loadImageBitmap(files.get(f.id)!));
    } catch (error) {
      console.error(`runSheetSectionBatch: cannot read fileId=${f.id} (${f.fileName}):`, error);
      badFiles.set(f.id, "unreadable");
    }
  }
  for (const reason of ["download", "unreadable"] as const) {
    const atFault = (t: T): boolean => badFiles.get(t.file.id) === reason;
    leaveOut(new Set(tiles.filter(atFault).map(lineKey)), reason, atFault);
  }

  // ─ Put the sheets together. A failure takes its lines out and starts over,
  //   so no line is ever in the PDF with only some of its prints.
  let parts: BuiltPart<T>[] = [];
  /** Warnings the operator already agreed to (a rebuild after dropped lines does not ask again). */
  const confirmed = new Set<string>();
  while (tiles.length > 0) {
    const sheets: T[][] = product.split(tiles);
    parts = [];
    result.aspectWarnings = 0;
    const warnings: SheetTileWarning[] = [];
    result.unlabeledTiles = 0;
    let failed: T[] | null = null;
    for (const [s, sheet] of sheets.entries()) {
      onProgress({ stage: "composing", current: s + 1, total: sheets.length });
      const sheetFiles: File[] = sheet.map((t) => files.get(t.file.id)!);
      try {
        if (parts.length === 0) parts.push({ sheets: [], book: await product.startBook() });
        let added = await parts[parts.length - 1]!.book.add(sheetFiles, sheet);
        if (added === "full") {
          parts.push({ sheets: [], book: await product.startBook() });
          added = await parts[parts.length - 1]!.book.add(sheetFiles, sheet);
        }
        if (added === "full") throw new Error("The sheet does not fit an empty file");
        parts[parts.length - 1]!.sheets.push(sheet);
        result.aspectWarnings += added.aspectWarnings;
        warnings.push(...(added.warnings ?? []));
        result.unlabeledTiles += added.unlabeled ?? 0;
      } catch (error) {
        console.error(`runSheetSectionBatch: compose failed for sheet ${s + 1}:`, error);
        failed = sheet;
        break;
      }
    }
    if (failed) {
      const atFault = new Set<string>(failed.map(lineKey));
      leaveOut(atFault, "compose");
      continue;
    }
    result.warnings = uniqueSheetWarnings(warnings);
    // The operator sees what will not print as its file looks, before anything happens.
    if (args.confirmWarnings && result.warnings.some((w) => !confirmed.has(warningKey(w)))) {
      if (!(await args.confirmWarnings(result.warnings))) {
        result.cancelled = true;
        result.aspectWarnings = 0;
        return done();
      }
      for (const w of result.warnings) confirmed.add(warningKey(w));
    }
    // Another worker may have started some of these lines meanwhile.
    onProgress({ stage: "checking", current: 0, total: 1 });
    if (!(await dropChanged())) break;
  }
  if (tiles.length === 0) {
    result.aspectWarnings = 0;
    result.warnings = [];
    result.unlabeledTiles = 0;
    return done();
  }

  const sheetCount: number = parts.reduce((n, p) => n + p.sheets.length, 0);
  const built: { fileName: string; blob: Blob; sheets: T[][] }[] = [];
  try {
    for (const [i, part] of parts.entries()) {
      const bytes = await part.book.build();
      const orderNumbers = part.sheets.flat().map((t) => t.orderNumber);
      built.push({
        fileName: partFileName(product.pdfFileName(orderNumbers, part.sheets.length), i + 1, parts.length),
        blob: new Blob([bytes as unknown as BlobPart], { type: "application/pdf" }),
        sheets: part.sheets,
      });
    }
  } catch (pdfError) {
    // No file, nothing printed: every line keeps waiting so the operator can retry.
    console.error("runSheetSectionBatch: PDF build failed:", pdfError);
    result.sheetsFailed = sheetCount;
    result.aspectWarnings = 0;
    result.unlabeledTiles = 0;
    return done();
  }
  parts = [];

  for (const [i, f] of built.entries()) {
    if (i > 0) await new Promise((r) => setTimeout(r, DOWNLOAD_GAP_MS));
    downloadBlob(f.blob, f.fileName);
  }
  result.sheetsGenerated = sheetCount;

  // ─ Mark the batched LINES «Печатается» (PRINTING) right away, one call per
  // order in parallel. Only these lines change: the order's other lines
  // (a banner, a mug in another batch…) keep their status, and the server
  // re-derives the order status from all of its lines.
  onProgress({ stage: "updating-status", current: 0, total: mugOrderIdsToPromote(tiles).length });
  const marked = await markLinesPrinting(tiles, (current, total) =>
    onProgress({ stage: "updating-status", current, total }),
  );
  result.statusesUpdated = marked.updated;
  result.statusesFailed = marked.failed;

  // ─ History, best effort: the operator already has the files. A file over the
  //   limit is not uploaded at all — the server would refuse it afterwards.
  for (const [i, f] of built.entries()) {
    onProgress({ stage: "uploading", current: i, total: built.length });
    let history: SheetBatchFile["history"] = "saved";
    if (f.blob.size > WORKSHOP_BATCH_MAX_BYTES) {
      history = "too_big";
    } else {
      try {
        await uploadWorkshopBatch({
          kind: product.historyKind,
          fileName: f.fileName,
          tileCount: f.sheets.flat().length,
          blob: f.blob,
        });
      } catch (uploadError) {
        console.error("runSheetSectionBatch: history upload failed:", uploadError);
        history = "failed";
      }
    }
    result.files.push({ fileName: f.fileName, blob: f.blob, sheets: f.sheets.length, history });
  }
  return done();
}
