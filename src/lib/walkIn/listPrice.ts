import { isNewDocLine, isWalkInPrintRecord, photoRecordAfterEdit, type PhotoRecordFile } from "@/lib/shop/photoLineRecord";
import { isShopPrintQuote, shopPrintPrice, type ShopPrintQuote } from "@/lib/storefront/printPrices";
import { walkInFileKind } from "./printPrice";

/**
 * Photos and documents of a studio order at the price list: the price of such a
 * line (`OrderLine.manualUnitPriceMdl`) follows its size, colour, sides and
 * pages until staff type another one. One module for the order wizard and the
 * save (`applyStoredLinePricesToResolved`). Pure, client-safe.
 */

/** Lei per copy; photos of different sizes on one line: their average. */
function unitOf(quote: ShopPrintQuote): number | null {
  const price = shopPrintPrice(quote);
  const copies: number = quote.items.reduce((n, i) => n + i.copies, 0);
  return price ? Math.round((price.total / copies) * 100) / 100 : null;
}

const quoteOf = (record: unknown): ShopPrintQuote | null => {
  const q = (record as { quote?: unknown } | null | undefined)?.quote;
  return isShopPrintQuote(q) ? q : null;
};
const isPriced = (record: unknown): boolean => (record as { total?: unknown }).total != null;

/**
 * List price per copy of a line with these files. `stored`: the print record it
 * has. Null: the list has no such print. Undefined: no line of the list (a
 * plain staff line, a dealer's upload, a PDF whose pages are not known).
 */
export function listUnitPrice(stored: unknown, files: readonly PhotoRecordFile[]): number | null | undefined {
  const walkIn: boolean = isWalkInPrintRecord(stored);
  if (walkIn ? !isPriced(stored) : !files.some((f) => f.photoFinish) && !isNewDocLine(files)) return undefined;
  const doc: boolean = (quoteOf(stored)?.mode === "doc" || isNewDocLine(files)) && !files.some((f) => f.photoFinish || f.photoMagnet);
  if (doc && files.some((f) => f.pageCount == null && ["pdf", "tiff"].includes(walkInFileKind({ fileName: f.fileName })))) return undefined;
  const next = quoteOf(photoRecordAfterEdit({ stored, isPaper: true, files, site: false }));
  return next && next.items.length === files.length ? unitOf(next) : null;
}

/** The line still has the list price of what its record says: nobody typed another one. */
export function isAtListPrice(stored: unknown, unitPriceMdl: number | null): boolean {
  const quote = isWalkInPrintRecord(stored) && isPriced(stored) ? quoteOf(stored) : null;
  return quote !== null && unitPriceMdl !== null && unitOf(quote) === unitPriceMdl;
}

/** The part of a print record that is about one file of its line (a wizard row). */
export function recordOfFile(stored: unknown, file: { fileUrl: string; fileName: string }): unknown {
  const quote = isWalkInPrintRecord(stored) ? quoteOf(stored) : null;
  if (!quote || quote.items.length === 1) return stored;
  const items = (stored as { printItems?: { fileKey?: unknown; fileName?: unknown }[] }).printItems ?? [];
  const byKey: number = items.findIndex((r) => r.fileKey === file.fileUrl);
  const i: number = byKey >= 0 ? byKey : items.findIndex((r) => r.fileName === file.fileName);
  return i < 0 || !quote.items[i] ? stored : { ...(stored as object), quote: { ...quote, items: [quote.items[i]] }, printItems: [items[i]] };
}
