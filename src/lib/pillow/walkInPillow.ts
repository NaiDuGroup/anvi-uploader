import { SHOP_PRODUCTS, type ShopProductConfig } from "@/lib/storefront/catalogConfig";
import { pillowFabricOfSku } from "./pillowFabric";

/**
 * The pillow of the walk-in page («Загрузка на печать» → «Подушка», `/pillow`):
 * the same three covers and print as on anvi.md. It is the studio's own
 * service: like `/thermos` it follows the stock card (active item and
 * variant), not «Показывать на сайте», which is about anvi.md only. Pure.
 */

export const WALK_IN_PILLOW_SLUG = "perna-cu-fotografie";
/** `productType` of the public order body; stored as an ordinary `sublimation_print` line. */
export const WALK_IN_PILLOW_TYPE = "pillow";

const product = SHOP_PRODUCTS.find((p) => p.slug === WALK_IN_PILLOW_SLUG);
/** For `mapShopCatalog`: the product with its run-size prices, if any. */
export const WALK_IN_PILLOW_PRODUCTS: readonly ShopProductConfig[] = product?.mode === "simple" ? [{ ...product, showTiers: true }] : [];

export function walkInPillowItemSkus(): string[] {
  return (product?.options ?? []).map((o) => o.sku);
}

/** One of the product's covers: another pillow of the stock (an old card) cannot be ordered here. */
export function isWalkInPillowItem(itemSku: string): boolean {
  return pillowFabricOfSku(itemSku) != null && walkInPillowItemSkus().includes(itemSku);
}
