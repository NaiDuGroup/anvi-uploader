/**
 * Sublimation blanks printed as a flat transfer on a paper sheet (pillows,
 * puzzles): what each category's sheets need, the sheet formats and the
 * puzzle sizes kept on the stock card. Pure and client-safe.
 *
 * - Pillows: the picture keeps its own proportions, up to 29 × 36 cm, one per
 *   A3 sheet (`src/lib/pillow`).
 * - Puzzles: the print file is the blank plus its bleed on every side
 *   («пазл 29 × 40,5 см, файл 29,6 × 41,1 см»), laid at that exact size, as
 *   many as the sheet holds; the sheet (A3 / A3+) is chosen on the stock card.
 *
 * The card keeps the print-file size as its print area (`printWidthCm` /
 * `printHeightCm`, as every printable item) and the blank size, the bleed and
 * the sheet in the attributes below.
 */

import { MOUSE_PADS_CATEGORY_CODE, PILLOWS_CATEGORY_CODE, PUZZLES_CATEGORY_CODE, XMAS_BALLS_CATEGORY_CODE } from "./sublimationConstants";

export type FlatSheetKind = "pillow" | "puzzle" | "xmas_ball" | "mouse_pad";

/** Flat-sheet products printed at the exact size of their print file (`sizing: "exact"`). */
export type ExactFlatSheetKind = Exclude<FlatSheetKind, "pillow">;

export interface FlatSheetProfile {
  categoryCode: string;
  kind: FlatSheetKind;
  /**
   * `artwork`: the print size comes from the picture (pillows);
   * `exact`: the print file has the card's size, the picture must match its proportions (puzzles).
   */
  sizing: "artwork" | "exact";
  /** A dealer's line without a dealer price on the card waits for the studio's price («Ждёт цены»). */
  dealerPriceRequired: boolean;
  /**
   * `free`: a picture of any proportions is taken, cut to fill or fitted with white fields (said);
   * `exact`: a file of another size or other proportions is refused (`files/lineArtwork.ts`).
   */
  picture: "free" | "exact";
}

const PROFILES: readonly FlatSheetProfile[] = [
  { categoryCode: PILLOWS_CATEGORY_CODE, kind: "pillow", sizing: "artwork", dealerPriceRequired: false, picture: "free" },
  { categoryCode: PUZZLES_CATEGORY_CODE, kind: "puzzle", sizing: "exact", dealerPriceRequired: true, picture: "free" },
  // Christmas balls: insert Ø 50 + 2 mm bleed = 54 × 54 file on A4 (owner 2026-12-16).
  { categoryCode: XMAS_BALLS_CATEGORY_CODE, kind: "xmas_ball", sizing: "exact", dealerPriceRequired: true, picture: "free" },
  // Mouse pads: 23,5 × 19,5 + 2,5 mm bleed = 24 × 20 file (owner 2026-12-21).
  { categoryCode: MOUSE_PADS_CATEGORY_CODE, kind: "mouse_pad", sizing: "exact", dealerPriceRequired: true, picture: "exact" },
];

/** Flat-sheet profile of a stock category; null = not printed on a flat sheet (mugs, client items…). */
export function flatSheetProfile(categoryCode: string | null | undefined): FlatSheetProfile | null {
  return PROFILES.find((p) => p.categoryCode === categoryCode) ?? null;
}

export function isFlatSheetCategory(categoryCode: string | null | undefined): boolean {
  return flatSheetProfile(categoryCode) != null;
}

/** Puzzles, Christmas balls, mouse pads: the print file has the card's size (blank + bleed). */
export function exactFlatSheetKind(categoryCode: string | null | undefined): ExactFlatSheetKind | null {
  const p = flatSheetProfile(categoryCode);
  return p && p.sizing === "exact" && p.kind !== "pillow" ? p.kind : null;
}

export function isExactFlatSheetCategory(categoryCode: string | null | undefined): boolean {
  return exactFlatSheetKind(categoryCode) != null;
}

/** Flat-sheet products that take a picture of any proportions; the others follow the exact layout size rule. */
export function takesAnyPicture(categoryCode: string | null | undefined): boolean {
  return flatSheetProfile(categoryCode)?.picture === "free";
}

/** Categories printed at the exact size of their print file. */
export const EXACT_FLAT_SHEET_CATEGORY_CODES: readonly string[] = PROFILES.filter((p) => p.sizing === "exact").map(
  (p) => p.categoryCode,
);

/** Category of an exact-size kind. */
export function exactFlatSheetCategoryCode(kind: ExactFlatSheetKind): string {
  return PROFILES.find((p) => p.kind === kind)!.categoryCode;
}

/** Categories whose order lines go on flat sheets. */
export const FLAT_SHEET_CATEGORY_CODES: readonly string[] = PROFILES.map((p) => p.categoryCode);

// ─── Sheet formats ──────────────────────────────────────────────────────────

export const FLAT_SHEET_FORMATS = ["a4", "a3", "a3plus"] as const;
export type FlatSheetFormat = (typeof FLAT_SHEET_FORMATS)[number];

export interface SizeCm {
  widthCm: number;
  heightCm: number;
}

/** Portrait sizes of the sublimation paper. A3+ = SRA3-like 32.9 × 48.3 cm. */
export const FLAT_SHEET_SIZES: Readonly<Record<FlatSheetFormat, SizeCm & { label: string }>> = {
  a4: { widthCm: 21, heightCm: 29.7, label: "A4" },
  a3: { widthCm: 29.7, heightCm: 42, label: "A3" },
  a3plus: { widthCm: 32.9, heightCm: 48.3, label: "A3+" },
};

/** Not confirmed by the technician yet: A3 until the stock card says otherwise. */
export const DEFAULT_FLAT_SHEET_FORMAT: FlatSheetFormat = "a3";

export function isFlatSheetFormat(v: unknown): v is FlatSheetFormat {
  return typeof v === "string" && (FLAT_SHEET_FORMATS as readonly string[]).includes(v);
}

// ─── Stock card attributes ──────────────────────────────────────────────────

/** `StockItem.attributes` keys of a puzzle card. The print file size is `printWidthCm` × `printHeightCm`. */
export const FLAT_SHEET_ATTR = {
  blankWidth: "blankWidthCm",
  blankHeight: "blankHeightCm",
  bleedMm: "bleedMm",
  sheet: "sheetFormat",
} as const;

function attrs(attributes: unknown): Record<string, unknown> {
  return attributes != null && typeof attributes === "object" && !Array.isArray(attributes)
    ? (attributes as Record<string, unknown>)
    : {};
}

function positive(v: unknown): number | null {
  const n: number = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Sizes are kept to 0.01 cm. */
export function roundCm(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Print file = blank + bleed on every side. */
export function printFileSizeCm(blank: SizeCm, bleedMm: number): SizeCm {
  const add: number = (2 * Math.max(0, bleedMm)) / 10;
  return { widthCm: roundCm(blank.widthCm + add), heightCm: roundCm(blank.heightCm + add) };
}

export interface FlatSheetCardSpec {
  /** Real size of the blank; null when the card does not say. */
  blank: SizeCm | null;
  /** Bleed on every side, mm; null when unknown. */
  bleedMm: number | null;
  sheet: FlatSheetFormat;
}

/** What the card says about the blank and its sheet. Pure. */
export function flatSheetCardSpec(attributes: unknown): FlatSheetCardSpec {
  const a = attrs(attributes);
  const w = positive(a[FLAT_SHEET_ATTR.blankWidth]);
  const h = positive(a[FLAT_SHEET_ATTR.blankHeight]);
  const bleed: unknown = a[FLAT_SHEET_ATTR.bleedMm];
  const bleedMm: number | null =
    typeof bleed === "number" && Number.isFinite(bleed) && bleed >= 0 ? bleed : positive(bleed);
  const sheet: unknown = a[FLAT_SHEET_ATTR.sheet];
  return {
    blank: w != null && h != null ? { widthCm: w, heightCm: h } : null,
    bleedMm,
    sheet: isFlatSheetFormat(sheet) ? sheet : DEFAULT_FLAT_SHEET_FORMAT,
  };
}

/** «29 × 40,5» in the UI language, without the unit. */
export function sizeNumbersText(size: SizeCm, locale: string): string {
  const num = (n: number): string => n.toLocaleString(locale === "en" ? "en-GB" : locale, { maximumFractionDigits: 2 });
  return `${num(size.widthCm)} × ${num(size.heightCm)}`;
}
