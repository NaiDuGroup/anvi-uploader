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
 *
 * CUT — the same page and coordinates, ONLY closed red 1 pt paths, one page:
 * every sheet is identical, so one cut file serves all of them.
 *
 * Shapes: «по контуру» → traced from the artwork's alpha (fallback: rounded
 * corners), circle → circle, rect, rounded (radius = the preview's).
 * Server-only (sharp).
 */
import { prepareCutArtwork, type PreparedCutArtwork } from "@/lib/cutContour/artwork";
import { SHEET_NUMBER_MAX_WIDTH_MM } from "@/lib/cutContour/marks";
import type { BusinessCardLineData } from "@/lib/businessCard/types";
import { ellipsePath, roundedRectPath, type PathOp } from "@/lib/largeFormat/contourGeometry";
import { buildCutFrameCutPdf, buildCutFramePrintPdf } from "@/lib/largeFormat/cutFramePdf";
import type { CutFramePlan } from "@/lib/largeFormat/lfCutFrames";
import {
  normalizeStickerSheetFormat,
  stickerCornerRadiusMm,
  stickerDoesNotFitMessageRu,
  stickerLineLayoutMarginMm,
  stickerSheetPrintLayout,
  type StickerShape,
  type StickerSheetFormat,
} from "./stickerSheet";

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
  file: { id: string; fileName: string; buffer: Buffer };
  kind: "print" | "cut";
}

export interface StickerSheetPdfResult {
  bytes: Uint8Array;
  fileName: string;
  sheets: number;
  perSheet: number;
  perSheetChanged: boolean;
  /** «по контуру» cut with the rounded rectangle (no transparency / vector file). */
  tracedFallback: boolean;
  /** «по контуру»: parts thinner than 1 mm cut with a white border. */
  thinPartsWidened: boolean;
  /** «по контуру»: an opaque white / uniform background was keyed out. */
  backgroundRemoved: boolean;
  /** The file's proportions differ from the sticker size (> 3 %): stretched. */
  aspectMismatch: boolean;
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
  const printed = stickerSheetPrintLayout(input.data);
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
  const { layout, format, sheets } = printed;
  const W = layout.sheetWidthCm * 10;
  const H = layout.sheetHeightCm * 10;
  const art = { widthMm: st.widthMm, heightMm: st.heightMm };

  const prepared: PreparedCutArtwork = await prepareCutArtwork(
    input.file.buffer,
    input.file.fileName,
    art,
    {
      analyticCut: stickerAnalyticPath(st.shape, art.widthMm, art.heightMm, STICKER_CUT_INSET_MM),
      analyticEdge: stickerAnalyticPath(st.shape, art.widthMm, art.heightMm, 0),
      trace: st.shape === "contour" ? { offsetMm: STICKER_CUT_INSET_MM } : null,
    },
    { needArtwork: input.kind === "print" },
  );

  const plan: CutFramePlan = {
    frameWidthMm: W,
    frameLengthMm: H,
    keepOutMm: 0,
    gapMm: layout.gapCm * 10,
    unplacedTileIds: [],
    frames: [
      {
        index: 0,
        lengthMm: H,
        groups: [],
        fileIds: [input.file.id],
        placements: layout.placements.map((p) => ({
          tileId: p.tileId,
          fileId: input.file.id,
          orderLineId: input.orderLineId,
          orderNumber: input.orderNumber,
          xMm: p.xCm * 10,
          yMm: p.yCm * 10,
          widthMm: p.widthCm * 10,
          heightMm: p.heightCm * 10,
          rotated: p.rotated,
        })),
      },
    ],
  };
  const base = `${input.orderNumber}-${input.lineNumber}`;
  const common = {
    plan,
    frameIndex: 0,
    frameLabel: base,
    artworkSizeMm: () => art,
    cutPath: () => prepared.cutPath,
  };
  const bytes =
    input.kind === "print"
      ? await buildCutFramePrintPdf({
          ...common,
          getArtwork: async () => prepared.artwork,
          marks: st.cut,
          // Print only: no marks, no number (nothing is kept clear for them).
          pageLabels: Array.from({ length: sheets }, (_, i) => (st.cut ? `${base} ${i + 1}/${sheets}` : "")),
          labelMaxWidthMm: SHEET_NUMBER_MAX_WIDTH_MM,
        })
      : await buildCutFrameCutPdf(common);
  return {
    bytes,
    fileName: stickerSheetPdfFileName(input.orderNumber, input.lineNumber, format, sheets, input.kind),
    sheets,
    perSheet: layout.cardsPerSheet,
    perSheetChanged: printed.perSheetChanged,
    tracedFallback: prepared.tracedFallback,
    thinPartsWidened: prepared.thinPartsWidened,
    backgroundRemoved: prepared.backgroundRemoved,
    aspectMismatch: prepared.aspectMismatch,
    pageWidthMm: W,
    pageHeightMm: H,
  };
}
