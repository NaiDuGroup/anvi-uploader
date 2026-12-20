import { PDFArray, PDFDocument, PDFNumber, type PDFPage } from "pdf-lib";

const MM_PER_PT = 25.4 / 72;

function round01(n: number): number {
  return Number((Math.round(n * 10) / 10).toFixed(1));
}

/** A page box in PDF points (user space, page rotation not applied). */
export interface PdfBoxPt {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * How far beyond the trim, on every side, a crop box or media box without a
 * declared /BleedBox may reach and still be read as bleed (mm). Print bleeds
 * are 2–5 mm; a page with crop marks or a slug reaches ≥ 8 mm (bleed + offset +
 * mark length), so its outer box is never taken for the bleed.
 */
export const PDF_BLEED_MAX_MM = 5;

/** A page box as written (corners in any order), normalised; null when absent or malformed. */
function writtenBox(array: PDFArray | undefined): PdfBoxPt | null {
  if (!(array instanceof PDFArray) || array.size() !== 4) return null;
  const n = [0, 1, 2, 3].map((i) => array.lookup(i));
  if (!n.every((v) => v instanceof PDFNumber)) return null;
  const [x1, y1, x2, y2] = n.map((v) => (v as PDFNumber).asNumber()) as [number, number, number, number];
  const box = { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) };
  return box.width > 0 && box.height > 0 ? box : null;
}

function normalised(b: PdfBoxPt): PdfBoxPt {
  return { x: Math.min(b.x, b.x + b.width), y: Math.min(b.y, b.y + b.height), width: Math.abs(b.width), height: Math.abs(b.height) };
}

/** `a` clipped to `b` (every page box is clipped to the media box); null when they do not overlap. */
function clipped(a: PdfBoxPt, b: PdfBoxPt): PdfBoxPt | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const width = Math.min(a.x + a.width, b.x + b.width) - x;
  const height = Math.min(a.y + a.height, b.y + b.height) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : null;
}

/** The page's trim box (pdf-lib: TrimBox, else CropBox, else MediaBox), normalised and clipped to the media box. */
export function pdfTrimBox(page: PDFPage): PdfBoxPt {
  const media = normalised(page.getMediaBox());
  return clipped(normalised(page.getTrimBox()), media) ?? media;
}

/**
 * The page's box with its bleed, else null (the file has none: it is the trim
 * box). Cards and flyers are measured by it (`mediaWidthMm`, `lineArtwork.ts`)
 * and the sheet layouts render it (`pdfArtworkToPng`) — even when the crop box
 * hides the bleed — so the bleed a file was accepted with is the bleed that
 * prints. Crop marks and slugs never come with it:
 * 1. the page's own /BleedBox, when it is set and larger than the trim box;
 * 2. else a /CropBox larger than the trim box, within {@link PDF_BLEED_MAX_MM} of it;
 * 3. else the media box, within {@link PDF_BLEED_MAX_MM} of the trim box.
 * Every box is clipped to the media box and must contain the trim box.
 */
export function pdfBleedBox(page: PDFPage): PdfBoxPt | null {
  const media = normalised(page.getMediaBox());
  const trim = pdfTrimBox(page);
  // Compared in tenths of a millimetre, as the sizes are stored.
  const mm = (pt: number) => round01(pt * MM_PER_PT);
  const larger = (b: PdfBoxPt) => mm(b.width) > mm(trim.width) || mm(b.height) > mm(trim.height);
  /** Margins beyond the trim (mm): left, bottom, right, top. */
  const margins = (b: PdfBoxPt) => [trim.x - b.x, trim.y - b.y, b.x + b.width - (trim.x + trim.width), b.y + b.height - (trim.y + trim.height)].map((pt) => pt * MM_PER_PT);
  const holdsTrim = (b: PdfBoxPt) => margins(b).every((m) => m >= -0.05);
  const bleedLike = (b: PdfBoxPt) => holdsTrim(b) && margins(b).every((m) => m <= PDF_BLEED_MAX_MM + 0.05);
  const declared = writtenBox(page.node.BleedBox());
  const bleed = declared ? clipped(declared, media) : null;
  if (bleed && larger(bleed) && holdsTrim(bleed)) return bleed;
  const writtenCrop = writtenBox(page.node.CropBox());
  const crop = writtenCrop ? clipped(writtenCrop, media) : null;
  if (crop && larger(crop) && bleedLike(crop)) return crop;
  return larger(media) && bleedLike(media) ? media : null;
}

/**
 * First page size in mm (trim box, page rotation applied) and page count. Browser + server.
 * A page whose media box is larger (a print PDF with its bleed around the trim) also gives
 * that size ({@link pdfBleedBox}): cards and flyers are measured with their bleed (`lineArtwork.ts`).
 */
export async function pdfPageMeta(
  bytes: Uint8Array | ArrayBuffer,
): Promise<{ widthMm: number; heightMm: number; pageCount: number; mediaWidthMm?: number; mediaHeightMm?: number }> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  const page = doc.getPage(0);
  const turned = Math.abs(page.getRotation().angle) % 180 === 90;
  const size = (b: { width: number; height: number }) => ({
    w: round01((turned ? b.height : b.width) * MM_PER_PT),
    h: round01((turned ? b.width : b.height) * MM_PER_PT),
  });
  const trim = size(page.getTrimBox());
  const bleed = pdfBleedBox(page);
  const outer = bleed ? size(bleed) : null;
  return {
    widthMm: trim.w,
    heightMm: trim.h,
    pageCount: doc.getPageCount(),
    ...(outer ? { mediaWidthMm: outer.w, mediaHeightMm: outer.h } : {}),
  };
}
