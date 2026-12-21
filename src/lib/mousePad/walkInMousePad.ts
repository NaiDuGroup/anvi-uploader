import { SHOP_PRODUCTS, type ShopProductConfig } from "@/lib/storefront/catalogConfig";
import { parseShopListing } from "@/lib/storefront/shopListing";

/**
 * The mouse pad of the walk-in page (`/mousepad`): the same product and
 * constructor as on anvi.md. Unlike `/puzzle` it also follows «Показывать на
 * сайте» of the stock card: switched off, neither site sells it. Another pad
 * of the stock is never offered here. Pure.
 */

export const WALK_IN_MOUSE_PAD_SLUG = "mousepad-cu-fotografie";
/** `productType` of the public order body; stored as an ordinary `sublimation_print` line. */
export const WALK_IN_MOUSE_PAD_TYPE = "mousepad";

const product = SHOP_PRODUCTS.find((p) => p.slug === WALK_IN_MOUSE_PAD_SLUG);
/** For `mapShopCatalog`: the product with its run-size prices, if any. */
export const WALK_IN_MOUSE_PAD_PRODUCTS: readonly ShopProductConfig[] = product?.mode === "simple" ? [{ ...product, showTiers: true }] : [];

export function walkInMousePadItemSkus(): string[] {
  return (product?.options ?? []).map((o) => o.sku);
}

/** The product's own pad, switched on for the site. */
export function isMousePadOnSale(item: { sku: string; shopListing: unknown }): boolean {
  return walkInMousePadItemSkus().includes(item.sku) && parseShopListing(item.shopListing)?.visible === true;
}
