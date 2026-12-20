import { PDFDocument, type PDFPage } from "pdf-lib";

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
 * The page's box with its bleed: the media box when it is larger than the trim
 * box (a print PDF with the bleed around its trim; pdf-lib's trim box falls back
 * to the crop box), else null. Cards and flyers are measured by it
 * (`mediaWidthMm`, `lineArtwork.ts`) and the sheet layouts render it
 * (`pdfArtworkToPng`) — even when the crop box hides the bleed — so the bleed a
 * file was accepted with is the bleed that prints.
 */
export function pdfBleedBox(page: PDFPage): PdfBoxPt | null {
  const trim = page.getTrimBox();
  const media = page.getMediaBox();
  // Compared in tenths of a millimetre, as the sizes are stored.
  const mm = (pt: number) => round01(pt * MM_PER_PT);
  return mm(media.width) > mm(trim.width) || mm(media.height) > mm(trim.height) ? media : null;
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
