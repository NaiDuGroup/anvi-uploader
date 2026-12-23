/**
 * Wizard row state of a «Наклейки на листе» line and its conversions to the
 * order-line input. The run is typed in the row's quantity field either as
 * pieces or as sheets ({@link StickerDraft.quantityMode}); the server always
 * receives pieces.
 */

import type { BusinessCardLineData } from "@/lib/businessCard/types";
import type { StickerLineInput } from "@/lib/validations";
import {
  STICKER_MAX_SIDE_MM,
  STICKER_MIN_SIDE_MM,
  normalizeStickerSheetFormat,
  stickerFootprintMm,
  stickerRoundSheets,
  type StickerCutMode,
  type StickerCutModeChoice,
  type StickerQuantityMode,
  type StickerShape,
  type StickerSheetFormat,
} from "./stickerSheet";

export interface StickerDraft {
  shape: StickerShape;
  /** Width (or diameter for a circle), mm, as typed. */
  widthStr: string;
  heightStr: string;
  cut: boolean;
  format: StickerSheetFormat;
  quantityMode: StickerQuantityMode;
  /** «Резка» of a «по контуру» sticker (ignored for other shapes / no cut). */
  cutMode: StickerCutModeChoice;
  /** What «Авто» resolved to from the artwork(s); null / absent = not known yet («по форме»). */
  cutModeResolved?: StickerCutMode | null;
  /** «Авто»: separate parts found in the artwork (the most of a pooled row's files). */
  cutModeParts?: number | null;
  /** «Пакет файлов»: several designs on the line, each with its own copies (pieces only). */
  pooled?: boolean;
  /**
   * «Пакет файлов» counted «листов»: each file is ordered in whole sheets of
   * the format (A4 halves for A4+), one design per sheet, its pieces = sheets ×
   * its own count per sheet (the row's quantity field still holds Σ pieces).
   * `quantityMode` stays «pieces» on a pooled row.
   */
  packBySheets?: boolean;
  /**
   * «Пакет файлов»: each file's own size (mm; null = the row size above) and
   * copies, in the row's file order — kept in step with the row's files by the
   * wizard. Different sizes are laid out together (`computeStickerMixedLayout`).
   */
  packDesigns?: Array<{ size: { widthMm: number; heightMm: number } | null; copies: number }>;
}

export function defaultStickerDraft(): StickerDraft {
  return { shape: "circle", widthStr: "65", heightStr: "65", cut: true, format: "A3+", quantityMode: "pieces", cutMode: "auto" };
}

/** Edit mode: the draft a stored line was made from. */
export function stickerDraftFromLineData(data: BusinessCardLineData): StickerDraft | null {
  const st = data.stickerSheet;
  if (!st) return null;
  return {
    shape: st.shape,
    widthStr: String(st.widthMm),
    heightStr: String(st.heightMm),
    cut: st.cut,
    format: normalizeStickerSheetFormat(st.format) ?? "A3+",
    quantityMode: st.pooled ? "pieces" : st.quantityMode,
    // Lines saved before «Резка» have no choice: they keep the cut by shape.
    cutMode: st.cutModeChoice ?? st.cutMode ?? "shape",
    cutModeResolved: st.cutMode ?? null,
    ...(st.pooled ? { pooled: true } : {}),
    ...(st.pooled && st.quantityMode === "sheets" ? { packBySheets: true } : {}),
  };
}

/** The `cutMode` / `cutModeResolved` / `pooled` fields of the order line's `sticker` block. */
export function stickerDraftCutFields(d: StickerDraft): {
  cutMode?: StickerCutModeChoice;
  cutModeResolved?: StickerCutMode;
  pooled?: true;
} {
  const contourCut = d.shape === "contour" && d.cut;
  return {
    ...(contourCut ? { cutMode: d.cutMode } : {}),
    ...(contourCut && d.cutMode === "auto" && d.cutModeResolved ? { cutModeResolved: d.cutModeResolved } : {}),
    ...(d.pooled ? { pooled: true as const } : {}),
  };
}

/** Typed run of a stored line in its own mode (sheets or pieces); a pack: its pieces (Σ copies, also «листов»). */
export function stickerCopiesStrFromLineData(data: BusinessCardLineData): string {
  return data.stickerSheet?.quantityMode === "sheets" && !data.stickerSheet.pooled ? String(data.sheetsUsed) : String(data.quantity);
}

/** The line's `quantityMode` from a row draft: a pack «штук» / «листов», a single line as typed. */
export function stickerDraftLineQuantityMode(d: StickerDraft): StickerQuantityMode {
  return d.pooled ? (d.packBySheets ? "sheets" : "pieces") : d.quantityMode;
}

/** The `sticker` block of an order line from the row draft and its resolved size (cm). */
export function stickerDraftLineInput(
  d: StickerDraft,
  trim: { trimWidthCm: number; trimHeightCm: number },
): StickerLineInput {
  return {
    shape: d.shape,
    widthMm: Math.round(trim.trimWidthCm * 100) / 10,
    heightMm: Math.round(trim.trimHeightCm * 100) / 10,
    cut: d.cut,
    format: d.format,
    quantityMode: stickerDraftLineQuantityMode(d),
    ...stickerDraftCutFields(d),
  };
}

function parseMm(raw: string): number | null {
  const v = Number.parseFloat(raw.replace(",", "."));
  return Number.isFinite(v) && v >= STICKER_MIN_SIDE_MM && v <= STICKER_MAX_SIDE_MM ? v : null;
}

/** Sticker footprint (mm), or null while the size is blank / out of range. */
export function stickerDraftSizeMm(d: StickerDraft): { widthMm: number; heightMm: number } | null {
  const w = parseMm(d.widthStr);
  if (w === null) return null;
  if (d.shape === "circle") return stickerFootprintMm("circle", w, w);
  const h = parseMm(d.heightStr);
  return h === null ? null : { widthMm: w, heightMm: h };
}

/**
 * Why a draft has no size yet: a side is blank / not a number, or outside
 * {@link STICKER_MIN_SIDE_MM}–{@link STICKER_MAX_SIDE_MM}. Null when the size is valid
 * (it may still not fit the sheet — that is the layout's call).
 */
export function stickerDraftSizeIssue(d: StickerDraft): "missing" | "out_of_range" | null {
  const sides = d.shape === "circle" ? [d.widthStr] : [d.widthStr, d.heightStr];
  let issue: "missing" | "out_of_range" | null = null;
  for (const raw of sides) {
    const v = Number.parseFloat(raw.replace(",", "."));
    if (!Number.isFinite(v) || v <= 0) return "missing";
    if (v < STICKER_MIN_SIDE_MM || v > STICKER_MAX_SIDE_MM) issue = "out_of_range";
  }
  return issue;
}

/**
 * Pieces the row orders: typed pieces, or typed sheets × stickers per sheet.
 * A4+ sheets go in pairs, so an odd sheet count is rounded up first (5 → 6).
 */
export function stickerDraftPieces(d: StickerDraft, typed: number | null, perSheet: number): number | null {
  if (typed === null || !Number.isInteger(typed) || typed < 1) return null;
  if (d.quantityMode === "sheets") return perSheet > 0 ? stickerRoundSheets(typed, d.format) * perSheet : null;
  return typed;
}
