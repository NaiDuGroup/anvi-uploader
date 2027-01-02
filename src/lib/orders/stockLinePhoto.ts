import type { PrismaClient } from "@prisma/client";
import { parseSublimationLineData } from "@/lib/sublimation/parseSublimationLineData";
import { SUBLIMATION_PRODUCT_TYPE } from "@/lib/sublimation/sublimationConstants";
import { isStockItemProductType, parseStockItemLineData } from "@/lib/stockItem/stockItem";
import { parseUvLineData } from "@/lib/uv/parseUvLineData";
import { UV_PRODUCT_TYPE } from "@/lib/uv/uvConstants";

/**
 * Photo of the stock item on a sublimation / UV order line. Their frozen line
 * data keeps the variant, item and SKU but no photo, so the item plate of the
 * orders list, the workshop board and the cabinet looks it up on the stock
 * card (old orders included): the variant's own photo, else the item's.
 */

/** Stock item a line prints on; null for client items, stickers and other product types. */
export type StockLineItemRef = { variantId: string | null; itemId: string | null; sku: string | null };

type LineLike = {
  productType: string;
  uvLineData?: unknown;
  sublimationLineData?: unknown;
  /** «Товар со склада»: the variant is in the column, the SKU in the snapshot. */
  stockVariantId?: string | null;
  stockItemData?: unknown;
};

function nonEmpty(v: unknown): string | null {
  return typeof v === "string" && v.trim().length > 0 ? v : null;
}

export function stockLineItemRef(line: LineLike): StockLineItemRef | null {
  if (isStockItemProductType(line.productType)) {
    const goods: StockLineItemRef = {
      variantId: nonEmpty(line.stockVariantId),
      itemId: null,
      sku: nonEmpty(parseStockItemLineData(line.stockItemData)?.sku),
    };
    return goods.variantId || goods.sku ? goods : null;
  }
  const item =
    line.productType === SUBLIMATION_PRODUCT_TYPE
      ? parseSublimationLineData(line.sublimationLineData)?.item
      : line.productType === UV_PRODUCT_TYPE
        ? parseUvLineData(line.uvLineData)?.item
        : null;
  if (!item) return null;
  const ref: StockLineItemRef = {
    variantId: nonEmpty(item.variantId),
    itemId: nonEmpty(item.itemId),
    sku: nonEmpty(item.sku),
  };
  return ref.variantId || ref.itemId || ref.sku ? ref : null;
}

export type StockPhotoVariantRow = {
  id: string;
  sku: string;
  imageUrl: string | null;
  item: { imageUrl: string | null };
};
export type StockPhotoItemRow = { id: string; sku: string; imageUrl: string | null };

/** Storage key of the photo for one line: variant by id → variant by SKU → item by id → item by SKU. */
export function pickStockLinePhotoKey(
  ref: StockLineItemRef,
  variants: readonly StockPhotoVariantRow[],
  items: readonly StockPhotoItemRow[],
): string | null {
  const variantPhoto = (v: StockPhotoVariantRow | undefined): string | null =>
    v ? (nonEmpty(v.imageUrl) ?? nonEmpty(v.item.imageUrl)) : null;
  const itemPhoto = (i: StockPhotoItemRow | undefined): string | null => (i ? nonEmpty(i.imageUrl) : null);
  return (
    (ref.variantId ? variantPhoto(variants.find((v) => v.id === ref.variantId)) : null) ??
    (ref.sku ? variantPhoto(variants.find((v) => v.sku === ref.sku)) : null) ??
    (ref.itemId ? itemPhoto(items.find((i) => i.id === ref.itemId)) : null) ??
    (ref.sku ? itemPhoto(items.find((i) => i.sku === ref.sku)) : null)
  );
}

type PhotoDb = Pick<PrismaClient, "stockVariant" | "stockItem">;

function idOrSku(ids: string[], skus: string[]) {
  return [...(ids.length ? [{ id: { in: ids } }] : []), ...(skus.length ? [{ sku: { in: skus } }] : [])];
}

/**
 * Writes `stockItemPhotoKey` (storage key or null) on every sublimation / UV
 * line with a stock item, in place. Two queries for all lines; none when no
 * line prints on a stock item. Photos only — never prices, so workshop and
 * customer payloads may carry it.
 */
export async function fillStockLinePhotoKeys(
  db: PhotoDb,
  lines: readonly LineLike[],
): Promise<void> {
  const refs = new Map<LineLike, StockLineItemRef>();
  for (const line of lines) {
    const ref = stockLineItemRef(line);
    if (ref) refs.set(line, ref);
  }
  if (refs.size === 0) return;
  const all = [...refs.values()];
  const variantIds = [...new Set(all.map((r) => r.variantId).filter((v): v is string => !!v))];
  const itemIds = [...new Set(all.map((r) => r.itemId).filter((v): v is string => !!v))];
  const skus = [...new Set(all.map((r) => r.sku).filter((v): v is string => !!v))];
  const [variants, items] = await Promise.all([
    db.stockVariant.findMany({
      where: { OR: idOrSku(variantIds, skus) },
      select: { id: true, sku: true, imageUrl: true, item: { select: { imageUrl: true } } },
    }),
    db.stockItem.findMany({
      where: { OR: idOrSku(itemIds, skus) },
      select: { id: true, sku: true, imageUrl: true },
    }),
  ]);
  for (const [line, ref] of refs) {
    (line as LineLike & { stockItemPhotoKey?: string | null }).stockItemPhotoKey = pickStockLinePhotoKey(
      ref,
      variants,
      items,
    );
  }
}

/** The key `fillStockLinePhotoKeys` wrote on a line; null when none. */
export function stockLinePhotoKeyOf(line: object): string | null {
  const key: unknown = (line as { stockItemPhotoKey?: unknown }).stockItemPhotoKey;
  return typeof key === "string" && key.length > 0 ? key : null;
}
