/**
 * A PDF with several pages → one-page PDFs, in the browser: every page of a
 * «Пакет файлов» is a design of its own, and the sheet print renders only the
 * first page of a file (`pdfArtworkToPng.ts`). Pages are copied as they are
 * (nothing is rendered again; page boxes and /Rotate stay).
 *
 * Pure (pdf-lib), no React.
 */
import { EncryptedPDFError, PDFDocument } from "pdf-lib";

export type SplitPdfResult =
  /** One page: the file stays as it is. */
  | { kind: "single" }
  | { kind: "pages"; pages: Uint8Array[] }
  /** More pages than the caller takes. */
  | { kind: "tooMany"; pageCount: number }
  /** Locked with a password and not known to be one page: its pages cannot be copied. */
  | { kind: "locked" }
  | { kind: "unreadable" };

export async function splitPdfPages(bytes: Uint8Array | ArrayBuffer, maxPages: number): Promise<SplitPdfResult> {
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (error) {
    if (!(error instanceof EncryptedPDFError) && !/encrypt/i.test(String(error))) return { kind: "unreadable" };
    // A one-page locked file still prints; the pages of a longer one would come out blank.
    const count = await PDFDocument.load(bytes, { updateMetadata: false, ignoreEncryption: true })
      .then((d) => d.getPageCount())
      .catch(() => null);
    return { kind: count === 1 ? "single" : "locked" };
  }
  try {
    const pageCount = doc.getPageCount();
    if (pageCount <= 1) return { kind: "single" };
    if (pageCount > maxPages) return { kind: "tooMany", pageCount };
    const pages: Uint8Array[] = [];
    for (let i = 0; i < pageCount; i++) {
      const one = await PDFDocument.create({ updateMetadata: false });
      const [page] = await one.copyPages(doc, [i]);
      one.addPage(page!);
      pages.push(await one.save());
    }
    return { kind: "pages", pages };
  } catch {
    return { kind: "unreadable" };
  }
}

/** «Calendar cats.pdf», page 1 of 13 → «Calendar cats - 01.pdf»: the names sort in page order. */
export function splitPageName(fileName: string, page: number, pageCount: number): string {
  return `${fileName.replace(/\.pdf$/i, "")} - ${String(page).padStart(String(pageCount).length, "0")}.pdf`;
}
