/**
 * «Наклейки на листе»: the two files the workshop downloads for a sticker
 * line (Ricoh print + Purcell ZD350 / CameraCut), same rules as the Oracal
 * cut frames (`cutFramePdf.ts`) on a synthetic one-frame plan:
 *
 * PRINT — page = the layout page (A3 297×420 for A3+, A4 210×297 for A4+:
 * the Ricoh cannot print near the paper edge, so the operator prints this
 * page at 100 %, no scaling, centred on the SRA3+ sticker paper), one page
 * per sheet; the artwork in every slot of `computeStickerSheetLayout`, the
 * four registration marks 10 mm from the page edges and the sheet number
 * «order-line n/N» bottom-centre (both only with contour cut). No red.
 * «Каждую наклейку отдельно»: the client gets the whole ready sheet and its
 * edges are blank, so short grey ticks at its corners show the guillotine
 * where to cut ({@link cornerTicksMm}).
 *
 * CUT — the same page and coordinates, ONLY closed red 1 pt paths, one page:
 * every sheet is identical, so one cut file serves all of them.
 *
 * Shapes: «по контуру» → traced from the artwork's alpha (fallback: rounded
 * corners), circle → circle, rect, rounded (radius = the preview's).
 * Server-only (sharp).
 */
import { prepareCutArtwork, type CutTraceRequest, type PreparedCutArtwork } from "@/lib/cutContour/artwork";
import { SHEET_NUMBER_MAX_WIDTH_MM, sheetMarkKeepOutRectsMm } from "@/lib/cutContour/marks";
import type { BusinessCardLineData } from "@/lib/businessCard/types";
import { ellipsePath, roundedRectPath, type PathOp } from "@/lib/largeFormat/contourGeometry";
import { buildCutFrameCutPdf, buildCutFramePrintPdf } from "@/lib/largeFormat/cutFramePdf";
import type { CutFramePlan } from "@/lib/largeFormat/lfCutFrames";
import {
  normalizeStickerSheetFormat,
  stickerCornerRadiusMm,
  stickerDoesNotFitMessageRu,
  stickerLineKaymaMm,
  stickerOutlineCloseRadiusMm,
  stickerLineLayoutMarginMm,
  stickerPagesForSheets,
  stickerPackDesignsOfLine,
  stickerSheetPrintLayout,
  type StickerLineFile,
  type StickerSheetLineInfo,
  type StickerShape,
  type StickerSheetFormat,
} from "./stickerSheet";
import { cornerTicksMm } from "./cornerTicks";
import { stickerPooledPages } from "./stickerSheetFiles";

/** Cut line inside the sticker edge (mm), as the Oracal default. */
export const STICKER_CUT_INSET_MM = 0.3;

/** Piece-local analytic contour of a sticker (`d` = inset from the edge). */
export function stickerAnalyticPath(shape: StickerShape, widthMm: number, heightMm: number, d: number): PathOp[] {
  const inset = Math.max(0, Math.min(d, (Math.min(widthMm, heightMm) - 1) / 2));
  if (shape === "circle") return ellipsePath(inset, inset, widthMm - inset, heightMm - inset);
  if (shape === "rect") return roundedRectPath(inset, inset, widthMm - inset, heightMm - inset, 0);
  // rounded, and the fallback of «по контуру».
  return roundedRectPath(inset, inset, widthMm - inset, heightMm - inset, Math.max(0, stickerCornerRadiusMm(widthMm, heightMm) - inset));
}

/**
 * What a stored line's artwork is traced with: «по контуру» by the shape
 * (inset 0.3 mm), or «одним контуром» (closed with
 * `stickerOutlineCloseRadiusMm` — letters and concavities filled into one
 * smooth outline — then outward by the kayma), or «каждую наклейку отдельно»
 * (inset 0.3 mm, neighbours never joined); other shapes are not traced.
 */
export function stickerTraceRequest(
  st: Pick<StickerSheetLineInfo, "shape" | "cut" | "cutMode" | "kaymaMm" | "widthMm" | "heightMm">,
): CutTraceRequest | null {
  if (st.shape !== "contour") return null;
  if (st.cut && st.cutMode === "each") return { offsetMm: STICKER_CUT_INSET_MM, separate: true };
  const k = stickerLineKaymaMm(st);
  // mergeGapMm is the closing diameter (the tracer closes with half of it).
  return k > 0
    ? { offsetMm: -k, mergeGapMm: 2 * stickerOutlineCloseRadiusMm(st.widthMm, st.heightMm) }
    : { offsetMm: STICKER_CUT_INSET_MM };
}

/** Analytic cut / edge of a sticker (`w × h`, the design's own size): the shape, or with a kayma the rounded rect that far outside the artwork. */
function stickerAnalyticCut(st: Pick<StickerSheetLineInfo, "shape">, w: number, h: number, kaymaMm: number): { cut: PathOp[]; edge: PathOp[] } {
  const edge = stickerAnalyticPath(st.shape, w, h, 0);
  if (kaymaMm > 0) return { cut: roundedRectPath(-kaymaMm, -kaymaMm, w + kaymaMm, h + kaymaMm, stickerCornerRadiusMm(w, h) + kaymaMm), edge };
  return { cut: stickerAnalyticPath(st.shape, w, h, STICKER_CUT_INSET_MM), edge };
}

function formatSlug(format: StickerSheetFormat): string {
  return format.replace("+", "plus");
}

/** «stickers-11669-2-A3plus-10sheets-print.pdf» (ASCII). */
export function stickerSheetPdfFileName(
  orderNumber: number,
  lineNumber: number,
  format: StickerSheetFormat,
  sheets: number,
  kind: "print" | "cut",
): string {
  return `stickers-${orderNumber}-${lineNumber}-${formatSlug(format)}-${sheets}sheets-${kind}.pdf`;
}

export interface StickerSheetPdfInput {
  data: BusinessCardLineData;
  orderNumber: number;
  /** 1-based line position in the order. */
  lineNumber: number;
  orderLineId: string;
  /**
   * The line's artwork(s). One file: every sticker is it. «Пакет файлов»
   * (`stickerSheet.pooled`): files in order, each `copies` times, pooled onto
   * the pages (copies consecutive).
   */
  files: ReadonlyArray<StickerLineFile & { buffer: Buffer }>;
  kind: "print" | "cut";
}

export interface StickerSheetPdfResult {
  bytes: Uint8Array;
  fileName: string;
  /** Sheets of the line's format (A4+: two per page). */
  sheets: number;
  /** Printed A3 pages. */
  pages: number;
  perSheet: number;
  perSheetChanged: boolean;
  /** Files of a traced line cut with the analytic shape (no transparency / vector / photo). */
  tracedFallback: boolean;
  tracedFallbackFiles: number;
  /** «по контуру»: parts thinner than 1 mm cut with a white border. */
  thinPartsWidened: boolean;
  /** «по контуру»: an opaque near-white background was keyed out. */
  backgroundRemoved: boolean;
  /** The file's proportions differ from the sticker size (> 3 %): stretched. */
  aspectMismatch: boolean;
  aspectMismatchFiles: number;
  /** Layout page (mm). */
  pageWidthMm: number;
  pageHeightMm: number;
}

export type StickerSheetPdfErrorCode = "sticker_line_data_missing" | "sticker_does_not_fit_sheet" | "sticker_sheet_no_cut";

export class StickerSheetPdfError extends Error {
  constructor(
    readonly code: StickerSheetPdfErrorCode,
    /** Russian text for the board. */
    readonly messageRu: string,
  ) {
    super(code);
  }
}

export async function buildStickerSheetPdf(input: StickerSheetPdfInput): Promise<StickerSheetPdfResult> {
  const st = input.data.stickerSheet;
  if (!st) throw new StickerSheetPdfError("sticker_line_data_missing", "У позиции нет данных наклеек — откройте заказ и сохраните позицию заново");
  const printed = stickerSheetPrintLayout(input.data, input.files);
  if (!printed) {
    throw new StickerSheetPdfError(
      "sticker_does_not_fit_sheet",
      stickerDoesNotFitMessageRu({
        format: normalizeStickerSheetFormat(st.format) ?? "A3+",
        widthMm: st.widthMm,
        heightMm: st.heightMm,
        cut: st.cut !== false,
        marginMm: stickerLineLayoutMarginMm(st),
      }),
    );
  }
  if (input.kind === "cut" && !st.cut) {
    throw new StickerSheetPdfError("sticker_sheet_no_cut", "Позиция без резки — файла «Рез» для неё нет");
  }
  if (input.files.length === 0) throw new StickerSheetPdfError("sticker_line_data_missing", "У позиции нет файла макета — загрузите файл");
  const { layout, format, sheets, mixed } = printed;
  if (mixed && mixed.unfit.length > 0) {
    const bad = input.files.find((f) => mixed.unfit.includes(f.id));
    throw new StickerSheetPdfError(
      "sticker_does_not_fit_sheet",
      stickerDoesNotFitMessageRu({
        format,
        widthMm: bad?.stickerWidthMm ?? st.widthMm,
        heightMm: bad?.stickerHeightMm ?? st.heightMm,
        cut: st.cut !== false,
        marginMm: stickerLineLayoutMarginMm(st),
      }),
    );
  }
  const W = layout.sheetWidthCm * 10;
  const H = layout.sheetHeightCm * 10;
  const kayma = stickerLineKaymaMm(st);
  const pooled = st.pooled === true && input.files.length > 0;
  const files = pooled ? input.files : input.files.slice(0, 1);
  // Each design's ordered size: its own in a pack of mixed sizes, else the line's.
  const designSize = new Map(
    (mixed ? stickerPackDesignsOfLine(st, files) : files.map((f) => ({ id: f.id, widthMm: st.widthMm, heightMm: st.heightMm }))).map(
      (d) => [d.id, { widthMm: d.widthMm, heightMm: d.heightMm }] as const,
    ),
  );
  const sizeOf = (fileId: string) => designSize.get(fileId) ?? { widthMm: st.widthMm, heightMm: st.heightMm };

  const prepared = new Map<string, PreparedCutArtwork>();
  for (const f of files) {
    if (prepared.has(f.id)) continue;
    const art = sizeOf(f.id);
    const analytic = stickerAnalyticCut(st, art.widthMm, art.heightMm, kayma);
    prepared.set(
      f.id,
      await prepareCutArtwork(
        f.buffer,
        f.fileName,
        art,
        { analyticCut: analytic.cut, analyticEdge: analytic.edge, trace: stickerTraceRequest({ ...st, ...art }) },
        { needArtwork: input.kind === "print" },
      ),
    );
  }

  const slots = layout.pagePlacements;
  const minPages = stickerPagesForSheets(sheets, format);
  // Every page's stickers (file, rect). Mixed: the pack's own layout. Pooled: files poured into the grid
  // slots in order. One design: every slot, every page.
  const pagePieces: Array<Array<{ fileId: string; xMm: number; yMm: number; widthMm: number; heightMm: number; rotated: boolean }>> = mixed
    ? mixed.pages
    : pooled
      ? stickerPooledPages(files, slots.length, minPages).map((ids) => ids.map((fileId, i) => ({ fileId, ...slots[i]! })))
      : Array.from({ length: minPages }, () => slots.map((p) => ({ fileId: files[0]!.id, ...p })));
  const pageCount = pagePieces.length;
  const plan: CutFramePlan = {
    frameWidthMm: W,
    frameLengthMm: H,
    keepOutMm: 0,
    gapMm: layout.gapCm * 10,
    unplacedTileIds: [],
    frames: pagePieces.map((pieces, index) => ({
      index,
      lengthMm: H,
      groups: [],
      fileIds: [...new Set(pieces.map((p) => p.fileId))],
      placements: pieces.map((p, i) => ({
        tileId: `p${index}-${i}`,
        fileId: p.fileId,
        orderLineId: input.orderLineId,
        orderNumber: input.orderNumber,
        xMm: p.xMm,
        yMm: p.yMm,
        widthMm: p.widthMm,
        heightMm: p.heightMm,
        rotated: p.rotated,
      })),
    })),
  };
  const base = `${input.orderNumber}-${input.lineNumber}`;
  const common = {
    plan,
    frameIndex: 0,
    frameLabel: base,
    artworkSizeMm: (p: { fileId: string }) => sizeOf(p.fileId),
    cutPath: (p: { fileId: string }) => prepared.get(p.fileId)!.cutPath,
  };
  const bytes =
    input.kind === "print"
      ? await buildCutFramePrintPdf({
          ...common,
          getArtwork: async (fileId) => prepared.get(fileId)!.artwork,
          marks: st.cut,
          // Print only: no marks, no number (nothing is kept clear for them).
          pages: pagePieces.map((_, i) => ({ frameIndex: i, label: st.cut ? `${base} ${i + 1}/${pageCount}` : "" })),
          labelMaxWidthMm: SHEET_NUMBER_MAX_WIDTH_MM,
          ...(format === "A4+" ? { trimTicksYMm: [H / 2] } : {}),
          ...(stickerTraceRequest(st)?.separate
            ? { greyLinesMm: (i: number) => cornerTicksMm(plan.frames[i]!.placements, { widthMm: W, heightMm: H }, sheetMarkKeepOutRectsMm(W, H)) }
            : {}),
        })
      : // One design: every page alike, one CUT page serves all. Pooled / mixed: a CUT page per PRINT page.
        await buildCutFrameCutPdf({ ...common, frameIndexes: pooled ? pagePieces.map((_, i) => i) : [0] });
  const all = [...prepared.values()];
  return {
    bytes,
    fileName: stickerSheetPdfFileName(input.orderNumber, input.lineNumber, format, sheets, input.kind),
    sheets,
    pages: pageCount,
    perSheet: mixed ? input.data.cardsPerSheet : layout.cardsPerSheet,
    perSheetChanged: printed.perSheetChanged,
    tracedFallback: all.some((a) => a.tracedFallback),
    tracedFallbackFiles: all.filter((a) => a.tracedFallback).length,
    thinPartsWidened: all.some((a) => a.thinPartsWidened),
    backgroundRemoved: all.some((a) => a.backgroundRemoved),
    aspectMismatch: all.some((a) => a.aspectMismatch),
    aspectMismatchFiles: all.filter((a) => a.aspectMismatch).length,
    pageWidthMm: W,
    pageHeightMm: H,
  };
}
