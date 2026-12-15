import "server-only";
import { SHOP_PRODUCTS } from "./catalogConfig";
import { parseShopListing } from "./shopListing";
import { loadShopListingRows } from "./shopConfigServer";

/**
 * The product a slug of «Показывать на сайте» now belongs to: a card published
 * on its own (`/p/puzzle-a3-…`) whose SKU the code catalog sells since (the
 * PROMO puzzle → `/p/puzzle-cu-fotografie`). Null for any other slug.
 */
export async function movedShopSlug(slug: string): Promise<string | null> {
  if (!slug) return null;
  const rows = await loadShopListingRows();
  const row = rows.find((r) => parseShopListing(r.shopListing)?.slug === slug);
  if (!row) return null;
  return SHOP_PRODUCTS.find((p) => p.options.some((o) => o.sku === row.sku))?.slug ?? null;
}
