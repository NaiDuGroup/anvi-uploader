/**
 * «Общий макет» of a postcard paper card on the workshop board: the picked
 * lines of one paper as print files for the Ricoh, one file per (sheet format,
 * sides) — the Ricoh duplexes a whole job, so one- and two-sided sheets never
 * share a file. Every line keeps whole sheets of its own; its sheets are real
 * pages (front, back, front, back… for duplex), each carrying a small ASCII
 * slug «#11472.2  A6 x40  sheet 3/10» outside the cards (front only).
 *
 * Pure (no sharp / pdf-lib): the route renders the rasters.
 */

import {
  FRAME_NUMBER_BASELINE_MM,
  SHEET_NUMBER_MAX_WIDTH_MM,
} from "@/lib/cutContour/marks";
import { POSTCARD_PRESETS, type PostcardSheetFormat } from "./postcard";

export type PostcardSides = "one" | "two";

/** Ricoh Pro C5200s: nothing printed closer to the paper edge than this (mm). ASSUMPTION — the spec says ~4 mm. */
export const RICOH_UNPRINTABLE_EDGE_MM = 4;
export const SLUG_FONT_PT = 6.5;
/** Smaller slug when the margin is tight. */
export const SLUG_FONT_MIN_PT = 5;
/** Last resort for a 2 mm margin (bookmarks 8-up on A4+): still legible under a loupe. */
export const SLUG_FONT_TINY_PT = 4;
/** Helvetica cap height / descent per pt of size (digits and capitals, «/», «#»). */
const CAP_PER_PT = 0.72 / (72 / 25.4);
const DESCENT_PER_PT = 0.21 / (72 / 25.4);
/** Clear space between the slug and the cards' bleed (mm). */
const SLUG_CLEAR_MM = 0.6;

export interface RectMmTL {
  /** Top-left origin (mm). */
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
}

/** Approximate Helvetica text width (mm) — measured exactly by `measure` when given. */
export function approxHelveticaWidthMm(text: string, sizePt: number): number {
  // Average advance of digits / capitals / punctuation in Helvetica ≈ 0.55 em.
  return (text.length * 0.55 * sizePt) / (72 / 25.4);
}

/**
 * Where the slug of a guillotine sheet goes: below the card block, else above,
 * else in a side margin reading upwards — always inside the Ricoh printable
 * area and clear of the cards (bleed included). Tight margin: a smaller font.
 * Null when no margin can hold it (a whole sheet edge to edge).
 */
export function guillotineSlugPlacement(input: {
  sheetWidthMm: number;
  sheetHeightMm: number;
  /** Card footprints (with bleed) block on the sheet. */
  blockMm: RectMmTL;
  text: string;
  measure?: (text: string, sizePt: number) => number;
}): { xMm: number; yMm: number; sizePt: number; rotateDeg: 0 | 90 } | null {
  const { sheetWidthMm: W, sheetHeightMm: H, blockMm: b } = input;
  const width = input.measure ?? approxHelveticaWidthMm;
  const e = RICOH_UNPRINTABLE_EDGE_MM;
  for (const size of [SLUG_FONT_PT, SLUG_FONT_MIN_PT, SLUG_FONT_TINY_PT]) {
    const cap = CAP_PER_PT * size;
    const desc = DESCENT_PER_PT * size;
    const tw = width(input.text, size);
    const need = cap + desc + SLUG_CLEAR_MM;
    // Below the block: baseline as close to the paper edge as the Ricoh allows.
    const below = H - e - (b.yMm + b.heightMm);
    const above = b.yMm - e;
    const fitsAcross = tw <= W - 2 * e;
    const xCentre = Math.max(e, (W - tw) / 2);
    if (below >= need && fitsAcross) return { xMm: xCentre, yMm: H - e - desc, sizePt: size, rotateDeg: 0 };
    if (above >= need && fitsAcross) return { xMm: xCentre, yMm: e + cap, sizePt: size, rotateDeg: 0 };
    // Side margins: text reads bottom-to-top, its baseline vertical.
    const left = b.xMm - e;
    const right = W - e - (b.xMm + b.widthMm);
    const fitsDown = tw <= H - 2 * e;
    const yStart = Math.min(H - e, (H + tw) / 2);
    if (left >= need && fitsDown) return { xMm: e + cap, yMm: yStart, sizePt: size, rotateDeg: 90 };
    if (right >= need && fitsDown) return { xMm: W - e - desc, yMm: yStart, sizePt: size, rotateDeg: 90 };
  }
  return null;
}

/**
 * Slug of a Purcell sheet: in the sheet-number zone bottom-centre of the cut
 * plane (the layout keeps it clear of cards, away from the marks), shortened
 * to the zone's width.
 */
export function purcellSlugPlacement(input: {
  planeMm: RectMmTL;
  text: string;
  measure?: (text: string, sizePt: number) => number;
}): { text: string; xMm: number; yMm: number; sizePt: number; rotateDeg: 0 } {
  const width = input.measure ?? approxHelveticaWidthMm;
  const size = SLUG_FONT_PT;
  const fits = (t: string) => width(t, size) <= SHEET_NUMBER_MAX_WIDTH_MM;
  // Tighter forms before cutting: single spaces, then «3/10» without «sheet».
  const single = input.text.replace(/ {2,}/g, " ");
  let text = [input.text, single, single.replace(" sheet ", " ")].find(fits) ?? single.replace(" sheet ", " ");
  while (text.length > 1 && !fits(text)) text = text.slice(0, -1);
  const p = input.planeMm;
  return {
    text,
    xMm: p.xMm + p.widthMm / 2 - width(text, size) / 2,
    yMm: p.yMm + p.heightMm - FRAME_NUMBER_BASELINE_MM,
    sizePt: size,
    rotateDeg: 0,
  };
}

/** ASCII size of a postcard line: «A6», «DL», or «10x15cm». */
export function postcardSizeSlug(presetId: string | null | undefined, trimWidthCm: number, trimHeightCm: number, wholeSheet: boolean, format: PostcardSheetFormat): string {
  if (wholeSheet) return `${format.replace("+", "plus")} sheet`;
  const preset = POSTCARD_PRESETS.find((p) => p.id === presetId);
  const name = preset && "name" in preset ? preset.name : null;
  if (name && /^[\x20-\x7e]+$/.test(name)) return name;
  const n = (v: number) => String(Math.round(v * 10) / 10);
  return `${n(trimWidthCm)}x${n(trimHeightCm)}cm`;
}

/** «#11472.2  A6 x40  sheet 3/10». */
export function postcardSlugText(input: {
  orderNumber: number;
  lineNumber: number;
  sizeSlug: string;
  quantity: number;
  sheet: number;
  sheets: number;
}): string {
  return `#${input.orderNumber}.${input.lineNumber}  ${input.sizeSlug} x${input.quantity}  sheet ${input.sheet}/${input.sheets}`;
}

/** What the plan needs of one picked line. */
export interface PaperGangLineInfo {
  orderLineId: string;
  orderNumber: number;
  lineNumber: number;
  format: PostcardSheetFormat;
  sides: PostcardSides;
  /** Sheets the workshop prints for the line (Purcell: recomputed with the marks rule). */
  sheets: number;
  purcell: boolean;
}

export interface PaperGangFilePlan {
  /** «A4+|one» — what the PDF request names. */
  key: string;
  format: PostcardSheetFormat;
  sides: PostcardSides;
  orderLineIds: string[];
  sheets: number;
  /** PDF pages: sheets × sides. */
  pages: number;
  purcellLineIds: string[];
  fileName: string;
}

export function paperGangFileKey(format: PostcardSheetFormat, sides: PostcardSides): string {
  return `${format}|${sides}`;
}

export function parsePaperGangFileKey(key: string): { format: PostcardSheetFormat; sides: PostcardSides } | null {
  const [format, sides] = key.split("|");
  if ((format !== "A4+" && format !== "A3+") || (sides !== "one" && sides !== "two")) return null;
  return { format, sides };
}

/** «postcards-300gsm-A4plus-2sides-3lines-14sheets.pdf» (ASCII). */
export function paperGangFileName(input: {
  gsm: number | null;
  format: PostcardSheetFormat;
  sides: PostcardSides;
  lines: number;
  sheets: number;
}): string {
  const gsm = input.gsm != null && Number.isFinite(input.gsm) && input.gsm > 0 ? `-${Math.round(input.gsm)}gsm` : "";
  const fmt = input.format === "A4+" ? "A4plus" : "A3plus";
  const sides = input.sides === "two" ? "2sides" : "1side";
  return `postcards${gsm}-${fmt}-${sides}-${input.lines}lines-${input.sheets}sheets.pdf`;
}

/** Lines in print order: by order number, then line number. */
export function sortGangLines<T extends Pick<PaperGangLineInfo, "orderNumber" | "lineNumber">>(lines: readonly T[]): T[] {
  return [...lines].sort((a, b) => a.orderNumber - b.orderNumber || a.lineNumber - b.lineNumber);
}

/**
 * The files of a pick: one per (format, sides), A4+ before A3+, one-sided
 * before two-sided, lines in print order.
 */
export function planPaperGangFiles(lines: readonly PaperGangLineInfo[], gsm: number | null): PaperGangFilePlan[] {
  const order: Array<[PostcardSheetFormat, PostcardSides]> = [
    ["A4+", "one"],
    ["A4+", "two"],
    ["A3+", "one"],
    ["A3+", "two"],
  ];
  const sorted = sortGangLines(lines);
  const out: PaperGangFilePlan[] = [];
  for (const [format, sides] of order) {
    const mine = sorted.filter((l) => l.format === format && l.sides === sides && l.sheets > 0);
    if (mine.length === 0) continue;
    const sheets = mine.reduce((s, l) => s + l.sheets, 0);
    out.push({
      key: paperGangFileKey(format, sides),
      format,
      sides,
      orderLineIds: mine.map((l) => l.orderLineId),
      sheets,
      pages: sheets * (sides === "two" ? 2 : 1),
      purcellLineIds: mine.filter((l) => l.purcell).map((l) => l.orderLineId),
      fileName: paperGangFileName({ gsm, format, sides, lines: mine.length, sheets }),
    });
  }
  return out;
}

/** Pages of one line in a file: front, back, front, back… (`sheet` 1-based). */
export function linePageSequence(sheets: number, sides: PostcardSides): Array<{ sheet: number; side: "front" | "back" }> {
  const out: Array<{ sheet: number; side: "front" | "back" }> = [];
  for (let sheet = 1; sheet <= sheets; sheet++) {
    out.push({ sheet, side: "front" });
    if (sides === "two") out.push({ sheet, side: "back" });
  }
  return out;
}
