import { BUSINESS_CARD_BACK_PAPER_TYPE } from "@/lib/businessCard/businessCardConstants";
import { dtfZoneIdFromPaperType } from "@/lib/dtf/dtfConstants";
import { sublimationSideFromPaperType } from "@/lib/sublimation/sublimationConstants";
import { uvZoneIdFromPaperType } from "@/lib/uv/uvConstants";
import type { CartLine } from "@/lib/storefront/cart";
import { studioFileOfOrderLine, type ShopStudioFile } from "@/lib/storefront/design";
import type { ShopFileRef, ShopQuoteLine } from "@/lib/storefront/types";
import { isShopLfQuote } from "@/lib/storefront/largeFormat";
import { isShopPrintQuote } from "@/lib/storefront/printPrices";
import { SHOP_ORDER_FILE_PREFIX } from "../constants";

/**
 * Storefront account rules. Pure (client-safe, unit-tested): which files a
 * customer may delete, the «Fișierele mele» list, and «Repetă comanda».
 */

export interface FileOrderState {
  orderNumber: number;
  status: string;
  deletedAt: Date | null;
}

/**
 * The studio still needs this order's files: not trashed, not delivered. The
 * payment does not matter: an order whose online payment failed may be paid
 * again, or be in work already and paid at hand-over. While so, the customer
 * cannot delete them.
 */
export function orderNeedsFiles(o: FileOrderState): boolean {
  return o.deletedAt == null && o.status !== "DELIVERED";
}

export interface CustomerFileRow {
  id: string;
  lineId: string;
  fileUrl: string;
  fileName: string;
  sizeBytes: number | null;
  createdAt: Date;
  order: FileOrderState;
}

export interface CustomerFile {
  /** One of its File rows (its thumbnail's address). */
  id: string;
  /** Order line of that row. */
  lineId: string;
  key: string;
  name: string;
  sizeBytes: number | null;
  /** First order that used it. */
  createdAt: string;
  orderNumbers: number[];
  /** Order numbers in work that still need it (delete is refused). */
  inUseBy: number[];
}

/** One entry per stored object (a repeated order reuses the same key), newest first. */
export function groupCustomerFiles(rows: readonly CustomerFileRow[]): CustomerFile[] {
  const byKey = new Map<string, CustomerFile>();
  for (const r of rows) {
    if (!r.fileUrl.startsWith(SHOP_ORDER_FILE_PREFIX)) continue;
    let f = byKey.get(r.fileUrl);
    if (!f) {
      f = { id: r.id, lineId: r.lineId, key: r.fileUrl, name: r.fileName, sizeBytes: r.sizeBytes, createdAt: r.createdAt.toISOString(), orderNumbers: [], inUseBy: [] };
      byKey.set(r.fileUrl, f);
    }
    if (r.createdAt.toISOString() < f.createdAt) f.createdAt = r.createdAt.toISOString();
    if (!f.orderNumbers.includes(r.order.orderNumber)) f.orderNumbers.push(r.order.orderNumber);
    if (orderNeedsFiles(r.order) && !f.inUseBy.includes(r.order.orderNumber)) f.inUseBy.push(r.order.orderNumber);
  }
  const out = [...byKey.values()];
  for (const f of out) {
    f.orderNumbers.sort((a, b) => b - a);
    f.inUseBy.sort((a, b) => b - a);
  }
  return out.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
}

export interface RepeatSourceLine {
  shopLineData: unknown;
  files: { fileUrl: string; fileName: string; paperType: string | null; sizeBytes: number | null; metaStatus: string | null }[];
  /** What an earlier order says its stored file was made for (a repeat of a repeat made before lines kept it). */
  studioFile?: ShopStudioFile | null;
}

/** Line → product page / image, from the live catalog; null when the product is gone. */
export type RepeatLookup = (quote: ShopQuoteLine) => { slug: string; image: string | null } | null;

/** A cart line rebuilt from an order line (the client adds `id` / `addedAt`). */
export type RepeatLine = Omit<CartLine, "id" | "addedAt">;

function isObj(v: unknown): v is Record<string, unknown> {
  return v != null && typeof v === "object" && !Array.isArray(v);
}

/**
 * «Repetă comanda»: cart lines with the same options and the same stored
 * files (`shop-orders/…` keys, reused at checkout for the signed-in owner).
 * Files already deleted (`metaStatus='missing'`) are left out and named in
 * `missingFiles`, so the cart asks for a new upload. A Studio line says which
 * colour / size its file was drawn for (`studioFile`): the design itself is not
 * kept with the order, so the file is good for that one only. Lines whose product the
 * catalog no longer sells are skipped (counted in `skipped`).
 */
export function buildRepeatLines(
  lines: readonly RepeatSourceLine[],
  lookup: RepeatLookup,
): { lines: RepeatLine[]; skipped: number } {
  const out: RepeatLine[] = [];
  let skipped = 0;
  for (const l of lines) {
    const d = l.shopLineData;
    if (!isObj(d) || !isObj(d.quote) || typeof d.title !== "string") {
      skipped++;
      continue;
    }
    const quote = d.quote as unknown as ShopQuoteLine;
    if (quote.kind === "print") {
      // Print lines: files follow the items' order; an item whose file is gone is dropped (and named).
      const repeated = repeatPrintLine(quote, d.printItems, l.files);
      if (!repeated) {
        skipped++;
        continue;
      }
      const where = lookup(repeated.quote);
      if (!where) {
        skipped++;
        continue;
      }
      out.push({
        slug: where.slug,
        title: d.title,
        optionsText: typeof d.optionsText === "string" ? d.optionsText : "",
        image: where.image,
        quote: repeated.quote,
        files: repeated.files,
        lastTotal: null,
        ...(repeated.missingFiles.length ? { missingFiles: repeated.missingFiles } : {}),
      });
      continue;
    }
    // A wide-format line the studio changed into something the shop does not sell (another material, too long…).
    const where = quote.kind === "largeFormat" && !isShopLfQuote(quote) ? null : lookup(quote);
    if (!where) {
      skipped++;
      continue;
    }
    const studioFile: ShopStudioFile | null = studioFileOfOrderLine(d) ?? l.studioFile ?? null;
    const files: ShopFileRef[] = [];
    const missingFiles: string[] = [];
    for (const f of l.files) {
      if (f.metaStatus === "missing" || !f.fileUrl.startsWith(SHOP_ORDER_FILE_PREFIX)) {
        missingFiles.push(f.fileName);
        continue;
      }
      const zone =
        quote.kind === "dtf"
          ? dtfZoneIdFromPaperType(f.paperType)
          : quote.kind === "businessCard" || quote.kind === "sheetShop"
            ? f.paperType === BUSINESS_CARD_BACK_PAPER_TYPE
              ? "back"
              : "front"
            : quote.kind === "uv"
              ? uvZoneIdFromPaperType(f.paperType)
              : quote.kind === "sublimation"
                ? sublimationSideFromPaperType(f.paperType)
                : null;
      files.push({
        fileKey: f.fileUrl,
        fileName: f.fileName,
        ...(f.sizeBytes != null ? { sizeBytes: f.sizeBytes } : {}),
        ...(zone ? { zone } : {}),
      });
    }
    // Pillow: the front first, as the cart had it.
    if (quote.kind === "sublimation") files.sort((a, b) => Number(a.zone === "back") - Number(b.zone === "back"));
    out.push({
      slug: where.slug,
      title: d.title,
      optionsText: typeof d.optionsText === "string" ? d.optionsText : "",
      image: where.image,
      quote,
      files,
      ...(typeof d.note === "string" && d.note ? { note: d.note } : {}),
      lastTotal: null,
      ...(missingFiles.length ? { missingFiles } : {}),
      ...(studioFile && files.length ? { studioFile } : {}),
    });
  }
  return { lines: out, skipped };
}

/**
 * «Repetă comanda» of a print line: the items whose stored file still exists,
 * with those files in the same order (`shopLineData.printItems` keys); null
 * when no file is left or the line is malformed.
 */
export function repeatPrintLine(
  quote: Extract<ShopQuoteLine, { kind: "print" }>,
  printItems: unknown,
  files: RepeatSourceLine["files"],
): { quote: Extract<ShopQuoteLine, { kind: "print" }>; files: ShopFileRef[]; missingFiles: string[] } | null {
  if (!isShopPrintQuote(quote) || !Array.isArray(printItems)) return null;
  const byKey = new Map(files.map((f) => [f.fileUrl, f]));
  const keptItems: number[] = [];
  const out: ShopFileRef[] = [];
  const missingFiles: string[] = [];
  quote.items.forEach((_, i) => {
    const rec: unknown = printItems[i];
    const key: unknown = isObj(rec) ? rec.fileKey : null;
    const f = typeof key === "string" ? byKey.get(key) : undefined;
    if (!f || f.metaStatus === "missing" || !f.fileUrl.startsWith(SHOP_ORDER_FILE_PREFIX)) {
      const name: unknown = isObj(rec) ? rec.fileName : null;
      missingFiles.push(typeof name === "string" ? name : (f?.fileName ?? `#${i + 1}`));
      return;
    }
    keptItems.push(i);
    out.push({ fileKey: f.fileUrl, fileName: f.fileName, ...(f.sizeBytes != null ? { sizeBytes: f.sizeBytes } : {}) });
  });
  if (keptItems.length === 0) return null;
  const items = keptItems.map((i) => quote.items[i]!);
  const next = { ...quote, items } as Extract<ShopQuoteLine, { kind: "print" }>;
  return { quote: next, files: out, missingFiles };
}
