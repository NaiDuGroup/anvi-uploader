import { printsAtRealSize, wholeSheetPictureSize } from "@/lib/sheetProduct/wholeSheet";

/** File facts as the browser gets them (`POST /api/files/meta`). */
export interface FileMetaJson {
  sizeBytes: number | null;
  pixelWidth: number | null;
  pixelHeight: number | null;
  dpi: number | null;
  widthMm: number | null;
  heightMm: number | null;
  pageCount: number | null;
  /** "ok" | "unsupported" | "missing" */
  metaStatus: string | null;
  /** PDF whose media box is larger than its trim box: the page with its bleed. */
  mediaWidthMm?: number;
  mediaHeightMm?: number;
  /** A picture with two different densities, across / down as seen; read from the file, not kept for a stored one (`loadFileMeta`). */
  dpiXY?: [number, number];
  /**
   * Set for business-card artwork (file tagged `business_card_front/back`):
   * the card file size (trim + bleed) and the trim, in mm. The line is then
   * measured against the card instead of the dpi written in the file.
   */
  card?: BusinessCardFrame | null;
  /** The file is printed on a thermos (stock category `thermoses`): staff views say which end goes at the lid. */
  thermos?: boolean;
  /** The file belongs to a UV line: staff views offer the clean copy for the printer. */
  uv?: boolean;
}

/** Card artwork size (trim + bleed) and finished trim size, mm. */
export interface BusinessCardFrame {
  widthMm: number;
  heightMm: number;
  trimWidthMm: number;
  trimHeightMm: number;
  /** A whole-sheet postcard: the frame is the sheet, the file may print at its real size (`printsAtRealSize`, `wholeSheetPictureSize`). */
  wholeSheet?: true;
}

/** The frame of a whole-sheet postcard's file: the sheet itself. */
export function wholeSheetFrame(sheet: { widthCm: number; heightCm: number }): BusinessCardFrame {
  const widthMm = sheet.widthCm * 10;
  const heightMm = sheet.heightCm * 10;
  return { widthMm, heightMm, trimWidthMm: widthMm, trimHeightMm: heightMm, wholeSheet: true };
}

export interface FileMetaText {
  pages: (count: number) => string;
  /** Thermos print: which end of the file goes at the lid — a lying file, an upright one, one that is not measured. */
  lidLeft: string;
  lidTop: string;
  lidBoth: string;
  noDpi: string;
  at300: string;
  missing: string;
  cm: string;
  units: { b: string; kb: string; mb: string; gb: string };
  /** Artwork vs the size declared on the order line. */
  check: {
    reading: string;
    larger: (fileSize: string, declared: string) => string;
    aspect: (declared: string) => string;
    lowres: (dpi: number) => string;
    /** Whole-sheet file smaller than the sheet: printed 1:1, `margins` cm stay white. */
    realSize: (margins: string, sheet: string) => string;
    nodpi: string;
    /** Client cabinet: why the order cannot be sent. */
    blocked: string;
    /** UV on a client's item: the file is neither the print size nor the item size. */
    neither: (print: string, item: string) => string;
    /** Thermos (one print size only): the file's own size differs; without a known size, its proportions. */
    exactSize: (needed: string, file: string) => string;
    exactProportions: (needed: string) => string;
    /** A replaced file of the right shape with too few dots. */
    exactLowDpi: (needed: string, minDpi: number, dpi: number) => string;
    /** A «Пакет файлов» takes one-page files. */
    onePage: (pages: number) => string;
    /** Card / flyer drawn at the finished size: the bleed is missing. */
    exactBleed: (needed: string, trim: string) => string;
    /** Customers: a file whose size cannot be read (CDR, EPS, a link). */
    unreadable: (needed: string) => string;
    /** Staff and dealers: such a file goes through, unmeasured. */
    notChecked: (needed: string) => string;
  };
  /** Business-card artwork, measured against the card size. */
  card: {
    /** «~324 dpi на 94×54 мм» */
    dpi: (dpi: string, size: string) => string;
    /** «пропорции не 94×54» */
    aspectOff: (size: string) => string;
    /** Proportions of the trim, i.e. the artwork has no bleed. */
    aspectTrim: (trim: string) => string;
    /** PDF page size label, e.g. «94×54 мм» */
    page: (size: string) => string;
    pageBleed: string;
    pageTrim: string;
    pageOff: (size: string, trim: string) => string;
  };
}

function num(n: number, locale: string, digits = 1): string {
  return n.toLocaleString(locale, { maximumFractionDigits: digits });
}

export function formatBytes(bytes: number, text: FileMetaText, locale: string): string {
  if (bytes < 1024) return `${bytes} ${text.units.b}`;
  if (bytes < 1024 ** 2) return `${num(bytes / 1024, locale, 0)} ${text.units.kb}`;
  if (bytes < 1024 ** 3) return `${num(bytes / 1024 ** 2, locale)} ${text.units.mb}`;
  return `${num(bytes / 1024 ** 3, locale, 2)} ${text.units.gb}`;
}

export function sizeCm(wMm: number, hMm: number, text: FileMetaText, locale: string): string {
  return `${num(wMm / 10, locale)}×${num(hMm / 10, locale)} ${text.cm}`;
}

/** A picture's print size at 300 dpi, e.g. «21×29,7 см при 300 dpi». */
export function sizeAt300(widthPx: number, heightPx: number, text: FileMetaText, locale: string): string {
  const mmAt300 = (px: number): number => (px / 300) * 25.4;
  return `${sizeCm(mmAt300(widthPx), mmAt300(heightPx), text, locale)} ${text.at300}`;
}

/** Relative tolerance for «same proportions» (2 %). */
const CARD_ASPECT_TOLERANCE = 0.02;
/** A PDF page counts as the card size within ±1 mm. */
const CARD_PAGE_TOLERANCE_MM = 1;
/** Below this effective dpi the card line is shown as a warning. */
const CARD_LOW_DPI = 250;

function mm(wMm: number, hMm: number, locale: string): string {
  return `${num(wMm, locale)}×${num(hMm, locale)}`;
}

/** Card frame turned to the artwork's orientation (vertical cards exist). */
function orient(card: BusinessCardFrame, w: number, h: number): BusinessCardFrame {
  if (w >= h === card.widthMm >= card.heightMm) return card;
  return { widthMm: card.heightMm, heightMm: card.widthMm, trimWidthMm: card.trimHeightMm, trimHeightMm: card.trimWidthMm };
}

function sameAspect(w: number, h: number, cw: number, ch: number): boolean {
  return Math.abs(w / h / (cw / ch) - 1) <= CARD_ASPECT_TOLERANCE;
}

function sameSize(w: number, h: number, cw: number, ch: number): boolean {
  return Math.abs(w - cw) <= CARD_PAGE_TOLERANCE_MM && Math.abs(h - ch) <= CARD_PAGE_TOLERANCE_MM;
}

interface CardMetaParts {
  parts: string[];
  warn: boolean;
}

/** Business-card artwork vs the card size; null when the file has no size to compare. */
function cardMetaParts(meta: FileMetaJson, card: BusinessCardFrame, text: FileMetaText, locale: string): CardMetaParts | null {
  if (meta.pixelWidth && meta.pixelHeight) {
    const real = card.wholeSheet ? wholeSheetPictureSize(meta, { widthCm: card.widthMm / 10, heightCm: card.heightMm / 10 }) : null;
    if (real) {
      const dpi = Math.min(meta.pixelWidth / (real.widthCm / 2.54), meta.pixelHeight / (real.heightCm / 2.54));
      return { parts: [sizeCm(real.widthCm * 10, real.heightCm * 10, text, locale), `${num(dpi, locale, 0)} dpi`], warn: dpi < CARD_LOW_DPI };
    }
    const c = orient(card, meta.pixelWidth, meta.pixelHeight);
    const dpi = meta.pixelWidth / (c.widthMm / 25.4);
    const parts = [text.card.dpi(num(dpi, locale, 0), mm(c.widthMm, c.heightMm, locale))];
    let aspectOk = true;
    if (!sameAspect(meta.pixelWidth, meta.pixelHeight, c.widthMm, c.heightMm)) {
      aspectOk = false;
      parts.push(
        sameAspect(meta.pixelWidth, meta.pixelHeight, c.trimWidthMm, c.trimHeightMm)
          ? text.card.aspectTrim(mm(c.trimWidthMm, c.trimHeightMm, locale))
          : text.card.aspectOff(mm(c.widthMm, c.heightMm, locale)),
      );
    }
    return { parts, warn: !aspectOk || dpi < CARD_LOW_DPI };
  }
  if (meta.widthMm && meta.heightMm) {
    // A PDF page printed 1:1 on the sheet (A4 on A4+): its own size, nothing is wrong with it.
    if (
      card.wholeSheet &&
      printsAtRealSize({ widthCm: meta.widthMm / 10, heightCm: meta.heightMm / 10 }, { widthCm: card.widthMm / 10, heightCm: card.heightMm / 10 })
    ) {
      return { parts: [sizeCm(meta.widthMm, meta.heightMm, text, locale)], warn: false };
    }
    const c = orient(card, meta.widthMm, meta.heightMm);
    const parts = [text.card.page(mm(meta.widthMm, meta.heightMm, locale))];
    let warn = false;
    if (sameSize(meta.widthMm, meta.heightMm, c.widthMm, c.heightMm)) parts.push(text.card.pageBleed);
    else if (sameSize(meta.widthMm, meta.heightMm, c.trimWidthMm, c.trimHeightMm)) parts.push(text.card.pageTrim);
    else {
      warn = true;
      parts.push(text.card.pageOff(mm(card.widthMm, card.heightMm, locale), mm(card.trimWidthMm, card.trimHeightMm, locale)));
    }
    return { parts, warn };
  }
  return null;
}

/** Whether the meta line should be shown as a warning (amber). */
export function fileMetaWarns(meta: FileMetaJson, text: FileMetaText, locale: string): boolean {
  if (meta.metaStatus === "missing") return true;
  if (meta.card) {
    const card = cardMetaParts(meta, meta.card, text, locale);
    if (card) return card.warn;
  }
  return meta.pixelWidth != null && meta.dpi == null;
}

/**
 * One line under a file, e.g. «21×29,7 см · 300 dpi · 4,1 МБ»: centimetres and
 * dpi, never pixels (owner 2026-12-21).
 * A raster without dpi shows the size it would print at 300 dpi.
 * Business-card artwork is measured against the card file size instead:
 * «~324 dpi на 94×54 мм · пропорции не 94×54 · 1,2 МБ»; a whole-sheet picture
 * or PDF that prints at its real size shows that size.
 */
export function formatFileMeta(meta: FileMetaJson, text: FileMetaText, locale: string): string {
  if (meta.metaStatus === "missing") return text.missing;
  const card = meta.card ? cardMetaParts(meta, meta.card, text, locale) : null;
  if (card) {
    if (meta.sizeBytes != null) card.parts.push(formatBytes(meta.sizeBytes, text, locale));
    return card.parts.join(" · ");
  }
  const parts: string[] = [];
  if (meta.widthMm && meta.heightMm) parts.push(sizeCm(meta.widthMm, meta.heightMm, text, locale));
  if (meta.pixelWidth && meta.pixelHeight) {
    if (meta.dpi) parts.push(`${num(meta.dpi, locale, 0)} dpi`);
    else {
      parts.push(text.noDpi);
      parts.push(sizeAt300(meta.pixelWidth, meta.pixelHeight, text, locale));
    }
  }
  if (meta.sizeBytes != null) parts.push(formatBytes(meta.sizeBytes, text, locale));
  return parts.join(" · ");
}

/** Sides this close (share) say nothing about how a file lies. */
const SQUARE_TOLERANCE = 0.05;

/**
 * Which end of a thermos print goes at the lid: the left edge of a lying file,
 * the top of an upright one. A square file, or one that could not be measured
 * (some PDFs), gets both rules. Null when the file is gone.
 */
export function thermosLidText(meta: FileMetaJson | null | undefined, text: FileMetaText): string | null {
  if (meta?.metaStatus === "missing") return null;
  const w: number | null = meta?.pixelWidth ?? meta?.widthMm ?? null;
  const h: number | null = meta?.pixelHeight ?? meta?.heightMm ?? null;
  if (!w || !h || Math.abs(w / h - 1) <= SQUARE_TOLERANCE) return text.lidBoth;
  return w > h ? text.lidLeft : text.lidTop;
}
