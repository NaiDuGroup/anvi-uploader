/**
 * CameraCut registration marks of a cut page (Purcell ZD350): a yellow 9 mm
 * square under a black Ø5 mm circle, centres 10 mm from both edges, and the
 * page number bottom-centre. Pure — shared by the PDFs, the sticker sheet
 * layout (stickers never touch the marks) and the previews.
 */

export const MARK_CENTRE_FROM_EDGE_MM = 10;
export const MARK_SQUARE_MM = 9;
export const MARK_CIRCLE_DIAMETER_MM = 5;
export const FRAME_NUMBER_BASELINE_MM = 11.1;
export const FRAME_NUMBER_FONT_PT = 8;
/** Clearance kept around the marks and the number (mm). */
export const MARK_KEEP_OUT_PAD_MM = 1;
/** Widest page number a sheet reserves (mm); longer labels are shortened. */
export const SHEET_NUMBER_MAX_WIDTH_MM = 34;
/** Page number glyphs, from its baseline (mm): descender below, cap height above. */
const NUMBER_DESCENT_MM = 0.7;
const NUMBER_ASCENT_MM = 2.2;

export interface RectMm {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** A line on a page (mm, top-left origin). */
export interface LineMm {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Mark centres (mm, top-left origin) of a `widthMm × heightMm` page. */
export function markCentresMm(widthMm: number, heightMm: number): Array<{ x: number; y: number }> {
  const d = MARK_CENTRE_FROM_EDGE_MM;
  return [
    { x: d, y: d },
    { x: widthMm - d, y: d },
    { x: d, y: heightMm - d },
    { x: widthMm - d, y: heightMm - d },
  ];
}

/**
 * Zones nothing printed or cut may touch on a sheet with marks: the four
 * mark squares (5.5–14.5 mm from the edges) and the page number bottom-centre,
 * each grown by {@link MARK_KEEP_OUT_PAD_MM}.
 */
export function sheetMarkKeepOutRectsMm(widthMm: number, heightMm: number): RectMm[] {
  const p = MARK_KEEP_OUT_PAD_MM;
  const half = MARK_SQUARE_MM / 2;
  const squares = markCentresMm(widthMm, heightMm).map((c) => ({
    x0: c.x - half - p,
    y0: c.y - half - p,
    x1: c.x + half + p,
    y1: c.y + half + p,
  }));
  const numberZone: RectMm = {
    x0: widthMm / 2 - SHEET_NUMBER_MAX_WIDTH_MM / 2 - p,
    x1: widthMm / 2 + SHEET_NUMBER_MAX_WIDTH_MM / 2 + p,
    y0: heightMm - FRAME_NUMBER_BASELINE_MM - NUMBER_ASCENT_MM - p,
    y1: heightMm - FRAME_NUMBER_BASELINE_MM + NUMBER_DESCENT_MM + p,
  };
  return [...squares, numberZone];
}

/** Open rectangles overlap (touching edges do not). */
export function rectsOverlap(a: RectMm, b: RectMm): boolean {
  return a.x0 < b.x1 - 1e-9 && a.x1 > b.x0 + 1e-9 && a.y0 < b.y1 - 1e-9 && a.y1 > b.y0 + 1e-9;
}

/** Distance from the sheet edge beyond which no keep-out zone reaches (mm). */
export function sheetMarkKeepOutEdgeMm(): number {
  return MARK_CENTRE_FROM_EDGE_MM + MARK_SQUARE_MM / 2 + MARK_KEEP_OUT_PAD_MM;
}
