import { PDFDocument } from "pdf-lib";

const MM_PER_PT = 25.4 / 72;

function round01(n: number): number {
  return Number((Math.round(n * 10) / 10).toFixed(1));
}

/**
 * First page size in mm (trim box, page rotation applied) and page count. Browser + server.
 * A page whose media box is larger (a print PDF with its bleed around the trim) also gives
 * that size: cards and flyers are measured with their bleed (`lineArtwork.ts`).
 */
export async function pdfPageMeta(
  bytes: Uint8Array | ArrayBuffer,
): Promise<{ widthMm: number; heightMm: number; pageCount: number; mediaWidthMm?: number; mediaHeightMm?: number }> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  const page = doc.getPage(0);
  const box = page.getTrimBox();
  const media = page.getMediaBox();
  const turned = Math.abs(page.getRotation().angle) % 180 === 90;
  const size = (b: { width: number; height: number }) => ({
    w: round01((turned ? b.height : b.width) * MM_PER_PT),
    h: round01((turned ? b.width : b.height) * MM_PER_PT),
  });
  const trim = size(box);
  const outer = size(media);
  return {
    widthMm: trim.w,
    heightMm: trim.h,
    pageCount: doc.getPageCount(),
    ...(outer.w > trim.w || outer.h > trim.h ? { mediaWidthMm: outer.w, mediaHeightMm: outer.h } : {}),
  };
}
