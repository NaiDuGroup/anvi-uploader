import "server-only";
import { headFirstReader } from "@/lib/files/tiffHead";
import { tiffPageCount } from "@/lib/photoCrop/multiFrame";
import { readPrintPageFacts, SHOP_PRINT_COUNT_BUDGET_BYTES, SHOP_PRINT_COUNT_MAX_BYTES, uploadKeyFileName, type ShopFileReader } from "@/lib/shop/printPageCheck";
import { pdfNeedsPassword } from "@/lib/pdf/openPassword";
import { readShopFileIfSmall } from "@/lib/shop/shopFiles";
import { walkInFileKind, walkInQuoteItem, type WalkInPrintFile } from "@/lib/walkIn/printPrice";

/**
 * The page count the browser sent is never what an order is priced by: every
 * PDF and TIFF that would get a price is read from storage and its own count
 * is used and stored. One that cannot be read here (missing, broken, too big)
 * loses its price: the studio names it. What a file is the stored key says,
 * not the name sent next to it.
 */
export async function withCountedPages<F extends WalkInPrintFile & { fileUrl: string }>(files: readonly F[], read: ShopFileReader = readShopFileIfSmall): Promise<F[]> {
  const budget = { left: SHOP_PRINT_COUNT_BUDGET_BYTES };
  const out: F[] = [];
  for (const sent of files) {
    const f: F = sent.link ? sent : { ...sent, storedName: uploadKeyFileName(sent.fileUrl) };
    const kind = walkInFileKind(f);
    if ((kind !== "pdf" && kind !== "tiff") || !walkInQuoteItem(f)) {
      out.push(f);
      continue;
    }
    out.push({ ...f, pageCount: (await (kind === "pdf" ? pdfPages(f, read, budget) : tiffPages(f, read, budget))) ?? undefined });
  }
  return out;
}

/** Pages of one stored file, read from storage; null = not counted (no PDF or TIFF, missing, broken, too big). */
export function storedFilePages(file: { fileName: string; fileUrl: string }, read: ShopFileReader = readShopFileIfSmall): Promise<number | null> {
  const budget = { left: SHOP_PRINT_COUNT_BUDGET_BYTES };
  const kind = walkInFileKind({ fileName: file.fileName, storedName: uploadKeyFileName(file.fileUrl) });
  return kind === "pdf" ? pdfPages(file, read, budget) : kind === "tiff" ? tiffPages(file, read, budget) : Promise.resolve(null);
}

async function pdfPages(f: { fileUrl: string; fileName: string }, read: ShopFileReader, budget: { left: number }): Promise<number | null> {
  // Its pages can be counted, but nobody can open it: no price.
  const opened: ShopFileReader = async (key, max) => {
    const got = await read(key, max);
    return got && "bytes" in got && (await pdfNeedsPassword(got.bytes)) ? null : got;
  };
  const [fact] = await readPrintPageFacts([{ fileKey: f.fileUrl, fileName: f.fileName }], opened, budget);
  return fact?.kind === "pdf" ? fact.pages : null;
}

async function tiffPages(f: { fileUrl: string }, read: ShopFileReader, budget: { left: number }): Promise<number | null> {
  const max: number = Math.min(SHOP_PRINT_COUNT_MAX_BYTES, budget.left);
  if (max <= 0) return null;
  try {
    const got = await read(f.fileUrl, max);
    if (!got || !("bytes" in got)) return null;
    budget.left -= got.bytes.byteLength;
    return await tiffPageCount(headFirstReader(got.bytes));
  } catch (e) {
    console.error("[walk-in print] page count read failed:", f.fileUrl, e);
    return null;
  }
}
