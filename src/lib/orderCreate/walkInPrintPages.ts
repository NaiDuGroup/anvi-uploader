import "server-only";
import { readPrintPageFacts, SHOP_PRINT_COUNT_BUDGET_BYTES, type ShopFileReader } from "@/lib/shop/printPageCheck";
import { readShopFileIfSmall } from "@/lib/shop/shopFiles";
import { walkInFileKind, walkInQuoteItem, type WalkInPrintFile } from "@/lib/walkIn/printPrice";

/**
 * The page count the browser sent is never what an order is priced by: every
 * PDF that would get a price is read from storage and its own count is used
 * and stored. One that cannot be read here (missing, broken, too big) loses
 * its price: the studio names it.
 */
export async function withCountedPages<F extends WalkInPrintFile & { fileUrl: string }>(files: readonly F[], read: ShopFileReader = readShopFileIfSmall): Promise<F[]> {
  const budget = { left: SHOP_PRINT_COUNT_BUDGET_BYTES };
  const out: F[] = [];
  for (const f of files) {
    if (walkInFileKind(f) !== "pdf" || !walkInQuoteItem(f)) {
      out.push(f);
      continue;
    }
    const [fact] = await readPrintPageFacts([{ fileKey: f.fileUrl, fileName: f.fileName }], read, budget);
    const pages: number | null = fact?.kind === "pdf" ? fact.pages : null;
    out.push({ ...f, pageCount: pages ?? undefined });
  }
  return out;
}
