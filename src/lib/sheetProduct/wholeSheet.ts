/**
 * «Лист целиком» postcards: a PDF is a drawing with real sizes (the client's own
 * cards, their cut lines), so it prints 1:1 in the middle of the sheet — an A4
 * page on A4+ keeps its 10 cm at 10 cm, with white margins (owner 2026-12-21).
 * Pure: the upload check, the order form and the print share it.
 */

interface SizeCm {
  widthCm: number;
  heightCm: number;
}

/** A page this much of the sheet per side (or more) is made for it: A4 is 93 % of A4+, A3 of A3+. */
const MIN_SHARE = 0.9;
/** Larger than the sheet: up to 3 %, at least 3 mm (a page drawn with its bleed): the overhang is cut off. */
const MAX_OVER = 0.03;
const MAX_OVER_CM = 0.3;
/** Margins under this (cm) are rounding, not worth a word. */
const MIN_MARGIN_CM = 0.05;

const near = (page: number, sheet: number): boolean =>
  page >= sheet * MIN_SHARE && page - sheet <= Math.max(MAX_OVER_CM, sheet * MAX_OVER);

/** The page fits the sheet at its real size, either way round. */
export function printsAtRealSize(page: SizeCm, sheet: SizeCm): boolean {
  return (
    (near(page.widthCm, sheet.widthCm) && near(page.heightCm, sheet.heightCm)) ||
    (near(page.widthCm, sheet.heightCm) && near(page.heightCm, sheet.widthCm))
  );
}

/** White margins beside / above the page on the standing sheet (cm); null when it covers the sheet. */
export function realSizeMarginsCm(page: SizeCm, sheet: SizeCm): [number, number] | null {
  const sorted = (s: SizeCm): [number, number] => [Math.min(s.widthCm, s.heightCm), Math.max(s.widthCm, s.heightCm)];
  const [pw, ph] = sorted(page);
  const [sw, sh] = sorted(sheet);
  const margins: [number, number] = [Math.max(0, (sw - pw) / 2), Math.max(0, (sh - ph) / 2)];
  return margins.some((m) => m > MIN_MARGIN_CM) ? margins : null;
}
