/**
 * «Лист целиком» postcards: the file is a drawing with real sizes (the client's
 * own cards, their cut lines), so it prints 1:1 in the middle of the sheet — an
 * A4 page on A4+ keeps its 10 cm at 10 cm, with white margins (owner 2026-12-21).
 * A PDF always knows its size, a picture when its dpi or its A4 / A3 pixels tell
 * it ({@link wholeSheetPictureSize}); any other picture is fitted to the sheet.
 * Pure: the upload check, the size line, the order form and the print share it.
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

/** What a picture file says of itself: `FileMetaJson` has it all. */
export interface PictureFacts {
  /** Pixels as seen (EXIF orientation applied). */
  pixelWidth: number | null;
  pixelHeight: number | null;
  /** The dpi written in the file; null = none (0 and 1 are none too). */
  dpi: number | null;
  /** Pixels ÷ dpi. */
  widthMm: number | null;
  heightMm: number | null;
  /** Densities across / down as seen, only when the file gives two different ones. */
  dpiXY?: readonly [number, number];
}

/** Written by programs that know nothing of the print size. */
const DEFAULT_DPIS = [72, 96];
/** Paper sizes a picture without a usable dpi is recognised by, and the dpi people export them at. */
const PAPER_SIZES_CM = [[21, 29.7], [29.7, 42]] as const;
const EXPORT_DPIS = [300, 600, 200, 150];
const PAPER_TOLERANCE_PX = 2;

/** The size the file's own dpi gives (0.1 mm steps, as it is stored); null = it has none. */
export function declaredPictureSizeMm(p: PictureFacts): { widthMm: number; heightMm: number } | null {
  if (!p.pixelWidth || !p.pixelHeight || !p.dpi) return null;
  const mm = (px: number, dpi: number): number => Math.round((px / dpi) * 254) / 10;
  if (p.dpiXY) return { widthMm: mm(p.pixelWidth, p.dpiXY[0]), heightMm: mm(p.pixelHeight, p.dpiXY[1]) };
  return { widthMm: p.widthMm ?? mm(p.pixelWidth, p.dpi), heightMm: p.heightMm ?? mm(p.pixelHeight, p.dpi) };
}

/** The real size of any file: the page of a PDF, else {@link declaredPictureSizeMm}. */
export function fileRealSizeMm(m: PictureFacts | null | undefined): { widthMm: number; heightMm: number } | null {
  if (!m) return null;
  if (!m.pixelWidth && m.widthMm && m.heightMm) return { widthMm: m.widthMm, heightMm: m.heightMm };
  return declaredPictureSizeMm(m);
}

/** Pixels of exactly A4 / A3 at a usual export dpi. */
function paperSizeByPixels(widthPx: number, heightPx: number): SizeCm | null {
  const near = (px: number, cm: number, dpi: number): boolean => Math.abs(px - (cm / 2.54) * dpi) <= PAPER_TOLERANCE_PX;
  for (const [short, long] of PAPER_SIZES_CM) {
    for (const dpi of EXPORT_DPIS) {
      if (near(widthPx, short, dpi) && near(heightPx, long, dpi)) return { widthCm: short, heightCm: long };
      if (near(widthPx, long, dpi) && near(heightPx, short, dpi)) return { widthCm: long, heightCm: short };
    }
  }
  return null;
}

/**
 * The real size (cm, as seen) a whole-sheet picture prints at; null = it is not
 * known or does not fit the sheet, and the picture is fitted to the sheet.
 */
export function wholeSheetPictureSize(p: PictureFacts, sheet: SizeCm): SizeCm | null {
  if (!p.pixelWidth || !p.pixelHeight) return null;
  const mm = declaredPictureSizeMm(p);
  const declared = mm && { widthCm: mm.widthMm / 10, heightCm: mm.heightMm / 10 };
  if (declared && printsAtRealSize(declared, sheet)) return declared;
  // A dpi somebody chose stands, even when the size it gives is not the sheet's.
  if (p.dpi && !DEFAULT_DPIS.some((d) => Math.abs(p.dpi! - d) < 0.5)) return null;
  const paper = paperSizeByPixels(p.pixelWidth, p.pixelHeight);
  return paper && printsAtRealSize(paper, sheet) ? paper : null;
}

/**
 * The size a picture is resampled to for the print: its real size, a side that
 * misses the sheet's by no more than rounding ({@link realSizeMarginsCm} says
 * nothing of it) taken up to the sheet, so a full-sheet picture leaves no hairline.
 */
export function pictureSizeOnSheet(size: SizeCm, sheet: SizeCm): SizeCm {
  const across = size.widthCm > size.heightCm === sheet.widthCm > sheet.heightCm;
  const side = (cm: number, sheetCm: number): number => (cm < sheetCm && (sheetCm - cm) / 2 <= MIN_MARGIN_CM ? sheetCm : cm);
  return {
    widthCm: side(size.widthCm, across ? sheet.widthCm : sheet.heightCm),
    heightCm: side(size.heightCm, across ? sheet.heightCm : sheet.widthCm),
  };
}
