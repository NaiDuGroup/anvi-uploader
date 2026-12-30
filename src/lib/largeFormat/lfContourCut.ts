/**
 * «Резка по контуру» on large-format ORACAL MATT / GLOSS lines: the stickers
 * are printed on the roll printer on 370 mm cut frames and cut on the Purcell
 * (CameraCut). Pure helpers — input schema, family check, contour length,
 * frames and the cut fee:
 *
 *   fee = max(min, frames × perFrame + contour metres × perMetre)
 *
 * The print part of a cut line is priced as any roll line, but its running
 * metres are the frames printed across the roll: frames × 0.37 m.
 *
 * Decision (2026-12, pooled board layout): the price is computed per line,
 * standalone, at order time — the frames this line takes alone, as the
 * board's planner lays out that line by itself (`cutFramesForLine`). The board
 * pools all lines into shared frames and cuts the last frame short, but a
 * short frame still uses a full 0.37 m of roll (its length runs across the
 * roll), so roll metres = frames × 0.37 m whatever the frame length.
 */
import { z } from "zod";
import { LF_CONTOUR_CUT_SETTING_DEFAULTS, type ProductionCostsConfig } from "@/lib/accounting/types";
import { cutFramesForLine, LF_CUT_KEEP_OUT_MM } from "./lfCutFrames";
import {
  LF_CONTOUR_CUT_FAMILIES,
  LF_CUT_FRAME_DEFAULT_LENGTH_MM,
  LF_CUT_FRAME_WIDTH_MM,
  type LfContourCutInput,
  type LfContourCutShape,
} from "./lfContourCutTypes";
import { lfMaterialFamilyKey } from "./lfMaterialFamily";
import type { LargeFormatCustomerType, LargeFormatLineData } from "./types";

/** Cut line inset when the artwork has no bleed (mm). */
export const LF_CONTOUR_CUT_DEFAULT_INSET_MM = 0.3;
export const LF_CONTOUR_CUT_DEFAULT_RADIUS_MM = 3;
export const LF_CONTOUR_CUT_MAX_RADIUS_MM = 50;
export const LF_CONTOUR_CUT_MAX_INSET_MM = 5;
/**
 * Pieces on one cut line (bulk «Пакет файлов»: one file per sticker). Cut
 * lines skip the roll-pack cap (LF_ROLL_PACK_MAX_QUANTITY = 500): they are
 * priced by frames, never packed on the roll.
 */
export const LF_CONTOUR_CUT_MAX_QUANTITY = 2000;

/**
 * Smallest sticker side on a cut line (mm). Below ~5 mm the Purcell cannot
 * cut a clean contour (blade turn + camera registration tolerance ≈ 1 mm),
 * and a 0-mm typo would otherwise «fit» thousands of pieces per frame.
 */
export const LF_CONTOUR_CUT_MIN_SIDE_MM = 5;
/** The cut line (piece − 2 × inset) must keep at least this much on each side (mm). */
export const LF_CONTOUR_CUT_MIN_CUT_SHAPE_MM = 1;

export type LfContourCutPieceIssue =
  | "lf_contour_cut_too_small"
  | "lf_contour_cut_inset_too_large"
  | "lf_contour_cut_does_not_fit";

/** An edit puts cut lines together, but the workshop started one of them while the form was open. */
export const LF_CUT_LINES_STARTED_CODE = "lf_cut_lines_started";

/** Largest piece on a cut frame (mm): the frame minus the keep-out on every side — 330 × 960 for 370 × 1000. */
export function lfContourCutMaxPieceMm(frameLengthMm: number = LF_CUT_FRAME_DEFAULT_LENGTH_MM): {
  widthMm: number;
  heightMm: number;
} {
  return { widthMm: LF_CUT_FRAME_WIDTH_MM - 2 * LF_CUT_KEEP_OUT_MM, heightMm: frameLengthMm - 2 * LF_CUT_KEEP_OUT_MM };
}

/**
 * What is wrong with a piece size for «Резка по контуру»: too small to cut,
 * an inset that leaves no (or an inverted) cut shape, or too big for a frame
 * (either way round). Null = fine.
 */
export function lfContourCutPieceIssue(
  widthMm: number,
  heightMm: number,
  input: Pick<LfContourCutInput, "insetMm">,
  frameLengthMm: number = LF_CUT_FRAME_DEFAULT_LENGTH_MM,
): LfContourCutPieceIssue | null {
  if (!(widthMm >= LF_CONTOUR_CUT_MIN_SIDE_MM) || !(heightMm >= LF_CONTOUR_CUT_MIN_SIDE_MM)) {
    return "lf_contour_cut_too_small";
  }
  const inset = Math.max(0, input.insetMm ?? LF_CONTOUR_CUT_DEFAULT_INSET_MM);
  if (Math.min(widthMm, heightMm) - 2 * inset < LF_CONTOUR_CUT_MIN_CUT_SHAPE_MM) return "lf_contour_cut_inset_too_large";
  const max = lfContourCutMaxPieceMm(frameLengthMm);
  const fits = (w: number, h: number) => w <= max.widthMm + 1e-6 && h <= max.heightMm + 1e-6;
  if (!fits(widthMm, heightMm) && !fits(heightMm, widthMm)) return "lf_contour_cut_does_not_fit";
  return null;
}

/** Largest inset (mm) that still leaves a cut shape on a `widthMm × heightMm` piece. */
export function lfContourCutMaxInsetMm(widthMm: number, heightMm: number): number {
  return Math.max(0, (Math.min(widthMm, heightMm) - LF_CONTOUR_CUT_MIN_CUT_SHAPE_MM) / 2);
}

/** Zod schema of the line option (admin / cabinet order lines, quote API). */
export const lfContourCutInputSchema = z.object({
  enabled: z.literal(true),
  shape: z.enum(["rect", "rounded", "traced"]),
  radiusMm: z.number().finite().min(0).max(LF_CONTOUR_CUT_MAX_RADIUS_MM).optional(),
  insetMm: z.number().finite().min(0).max(LF_CONTOUR_CUT_MAX_INSET_MM).optional(),
  outline: z.boolean(),
});

/** What is stored on `LargeFormatLineData.contourCut`. */
export type LfContourCutData = LfContourCutInput & { frames?: number; contourMeters?: number; feeMdl?: number };

export type LfContourCutErrorCode =
  | LfContourCutPieceIssue
  | "lf_contour_cut_material"
  | "lf_contour_cut_sheet"
  | "lf_contour_cut_with_preset"
  | "lf_contour_cut_with_extras"
  | "lf_contour_cut_does_not_fit";

/** Parse a raw (unvalidated) line option; null when absent / disabled / invalid. */
export function parseLfContourCutInput(raw: unknown): LfContourCutInput | null {
  if (raw == null) return null;
  const r = lfContourCutInputSchema.safeParse(raw);
  return r.success ? r.data : null;
}

/** The line option of an order-line input (`contourCut`), whatever its static type. */
export function lineLfContourCut(line: object | null | undefined): LfContourCutInput | null {
  if (!line) return null;
  return parseLfContourCutInput((line as { contourCut?: unknown }).contourCut);
}

/** The option stored on a line (`LargeFormatLineData.contourCut`) as resolver input; null without it. */
export function storedLfContourCutInput(stored: LfContourCutData | null | undefined): LfContourCutInput | null {
  if (!stored) return null;
  return parseLfContourCutInput({
    enabled: stored.enabled,
    shape: stored.shape,
    ...(stored.radiusMm != null ? { radiusMm: stored.radiusMm } : {}),
    ...(stored.insetMm != null ? { insetMm: stored.insetMm } : {}),
    outline: stored.outline === true,
  });
}

/** Only ORACAL MATT / ORACAL GLOSS rolls are cut on the Purcell. */
export function isLfContourCutFamily(materialNameOrFamily: string): boolean {
  const key = lfMaterialFamilyKey(materialNameOrFamily).toUpperCase();
  return (LF_CONTOUR_CUT_FAMILIES as readonly string[]).includes(key);
}

/** Inset (mm) and corner radius of the cut line, with defaults applied. */
export function lfContourCutGeometry(input: Pick<LfContourCutInput, "shape" | "radiusMm" | "insetMm">): {
  shape: LfContourCutShape;
  insetMm: number;
  /** Radius of the sticker edge (rounded only; 0 otherwise). */
  radiusMm: number;
} {
  const insetMm = Math.max(0, input.insetMm ?? LF_CONTOUR_CUT_DEFAULT_INSET_MM);
  const radiusMm = input.shape === "rounded" ? Math.max(0, input.radiusMm ?? LF_CONTOUR_CUT_DEFAULT_RADIUS_MM) : 0;
  return { shape: input.shape, insetMm, radiusMm };
}

/**
 * Cut-line length of one piece (mm): the inset rectangle / rounded rectangle
 * (radius − inset). A traced contour is priced as its bounding rectangle.
 */
export function lfContourCutPiecePerimeterMm(
  widthMm: number,
  heightMm: number,
  input: Pick<LfContourCutInput, "shape" | "radiusMm" | "insetMm">,
): number {
  const g = lfContourCutGeometry(input);
  const inset = Math.min(g.insetMm, lfContourCutMaxInsetMm(widthMm, heightMm));
  const w = Math.max(0, widthMm - 2 * inset);
  const h = Math.max(0, heightMm - 2 * inset);
  if (g.shape !== "rounded") return 2 * (w + h);
  const r = Math.min(Math.max(0, g.radiusMm - inset), w / 2, h / 2);
  return 2 * (w + h) - 8 * r + 2 * Math.PI * r;
}

export type LfContourCutSettings = Partial<
  Pick<
    ProductionCostsConfig,
    | "lfContourCutFrameLengthMm"
    | "lfContourCutRetailMinMdl"
    | "lfContourCutRetailPerFrameMdl"
    | "lfContourCutRetailPerMeterMdl"
    | "lfContourCutDealerMinMdl"
    | "lfContourCutDealerPerFrameMdl"
    | "lfContourCutDealerPerMeterMdl"
  >
>;

/** Production settings of the cut with defaults (retail 20 / frame + 1.5 / m, min 50; dealer 13 + 1, min 35). */
export function lfContourCutSettings(prod: LfContourCutSettings): Required<LfContourCutSettings> {
  const d = LF_CONTOUR_CUT_SETTING_DEFAULTS;
  return {
    lfContourCutFrameLengthMm: prod.lfContourCutFrameLengthMm ?? d.lfContourCutFrameLengthMm,
    lfContourCutRetailMinMdl: prod.lfContourCutRetailMinMdl ?? d.lfContourCutRetailMinMdl,
    lfContourCutRetailPerFrameMdl: prod.lfContourCutRetailPerFrameMdl ?? d.lfContourCutRetailPerFrameMdl,
    lfContourCutRetailPerMeterMdl: prod.lfContourCutRetailPerMeterMdl ?? d.lfContourCutRetailPerMeterMdl,
    lfContourCutDealerMinMdl: prod.lfContourCutDealerMinMdl ?? d.lfContourCutDealerMinMdl,
    lfContourCutDealerPerFrameMdl: prod.lfContourCutDealerPerFrameMdl ?? d.lfContourCutDealerPerFrameMdl,
    lfContourCutDealerPerMeterMdl: prod.lfContourCutDealerPerMeterMdl ?? d.lfContourCutDealerPerMeterMdl,
  };
}

export function lfContourCutFeeRates(
  prod: LfContourCutSettings,
  customerType: LargeFormatCustomerType,
): { minMdl: number; perFrameMdl: number; perMeterMdl: number } {
  const s = lfContourCutSettings(prod);
  return customerType === "dealer"
    ? { minMdl: s.lfContourCutDealerMinMdl, perFrameMdl: s.lfContourCutDealerPerFrameMdl, perMeterMdl: s.lfContourCutDealerPerMeterMdl }
    : { minMdl: s.lfContourCutRetailMinMdl, perFrameMdl: s.lfContourCutRetailPerFrameMdl, perMeterMdl: s.lfContourCutRetailPerMeterMdl };
}

/** fee = max(min, frames × perFrame + metres × perMetre), whole lei. */
export function lfContourCutFeeMdl(
  frames: number,
  contourMeters: number,
  rates: { minMdl: number; perFrameMdl: number; perMeterMdl: number },
): number {
  const raw = frames * rates.perFrameMdl + contourMeters * rates.perMeterMdl;
  return Math.round(Math.max(rates.minMdl, raw));
}

export interface LfContourCutQuote {
  frames: number;
  /** Running metres of roll = frames × 0.37 (a short last frame too: it lies across the roll). */
  linearMeters: number;
  contourMeters: number;
  feeMdl: number;
}

/** Frames, roll metres, cut length and fee of one cut line (pieces of one size). */
export function quoteLfContourCut(params: {
  printWidthCm: number;
  printHeightCm: number;
  quantity: number;
  customerType: LargeFormatCustomerType;
  input: LfContourCutInput;
  prod: LfContourCutSettings;
}): LfContourCutQuote | null {
  const wMm = params.printWidthCm * 10;
  const hMm = params.printHeightCm * 10;
  const frameLengthMm = lfContourCutSettings(params.prod).lfContourCutFrameLengthMm;
  const frames = cutFramesForLine(wMm, hMm, params.quantity, frameLengthMm);
  if (frames == null) return null;
  const contourMeters =
    Math.round(((lfContourCutPiecePerimeterMm(wMm, hMm, params.input) * Math.max(1, params.quantity)) / 1000) * 1000) / 1000;
  const feeMdl = lfContourCutFeeMdl(frames, contourMeters, lfContourCutFeeRates(params.prod, params.customerType));
  return {
    frames,
    linearMeters: Math.round(frames * (LF_CUT_FRAME_WIDTH_MM / 1000) * 1000) / 1000,
    contourMeters,
    feeMdl,
  };
}

function marginPercent(total: number, cost: number): number {
  return total > 0 ? Math.round(((total - cost) / total) * 10000) / 100 : 0;
}

/**
 * Add the cut fee on top of a resolved (print-priced) line: `totalSellPrice`
 * grows by the fee, `contourCut` records frames / metres / fee.
 */
export function withLfContourCutFee(data: LargeFormatLineData, input: LfContourCutInput, quote: LfContourCutQuote): LargeFormatLineData {
  const total = data.totalSellPrice + quote.feeMdl;
  const directCost = data.totalDirectCostMdl ?? data.materialCost;
  return {
    ...data,
    contourCut: {
      ...input,
      frames: quote.frames,
      contourMeters: quote.contourMeters,
      feeMdl: quote.feeMdl,
    },
    totalSellPrice: total,
    estimatedProfit: total - directCost,
    marginPercent: marginPercent(total, directCost),
  };
}

/** «резка по контуру (скругл. R3 мм, 7 рамок)» for staff views; null without the option. */
export function lfContourCutSummaryRu(cut: LfContourCutData | null | undefined): string | null {
  if (!cut || cut.enabled !== true) return null;
  const shape =
    cut.shape === "rounded"
      ? `скругл. R${formatMm(lfContourCutGeometry(cut).radiusMm)} мм`
      : cut.shape === "traced"
        ? "по форме"
        : "прямоуг.";
  const parts = [shape];
  if (cut.frames != null && cut.frames > 0) parts.push(`${cut.frames} ${framesWordRu(cut.frames)}`);
  if (cut.outline) parts.push("с обводкой");
  return `резка по контуру (${parts.join(", ")})`;
}

function formatMm(n: number): string {
  return String(Math.round(n * 100) / 100).replace(".", ",");
}

export function framesWordRu(n: number): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return "рамка";
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return "рамки";
  return "рамок";
}
