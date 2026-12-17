import { SHOP_PRODUCTS, type ShopProductConfig } from "@/lib/storefront/catalogConfig";

/**
 * The puzzle of the walk-in page («Загрузка на печать» → «Пазл», `/puzzle`):
 * the same formats (classic PROMO, heart, magnetic) and constructor as on anvi.md. Like `/pillow` it is the
 * studio's own service: it follows the stock card (active item and variant),
 * not «Показывать на сайте», which is about anvi.md only. The other puzzle
 * cards (staff and dealers) are never offered here. Pure.
 */

export const WALK_IN_PUZZLE_SLUG = "puzzle-cu-fotografie";
/** `productType` of the public order body; stored as an ordinary `sublimation_print` line. */
export const WALK_IN_PUZZLE_TYPE = "puzzle";

const product = SHOP_PRODUCTS.find((p) => p.slug === WALK_IN_PUZZLE_SLUG);
/** For `mapShopCatalog`: the product with its run-size prices, if any. */
export const WALK_IN_PUZZLE_PRODUCTS: readonly ShopProductConfig[] = product?.mode === "simple" ? [{ ...product, showTiers: true }] : [];

export function walkInPuzzleItemSkus(): string[] {
  return (product?.options ?? []).map((o) => o.sku);
}

/** The product's own puzzle: another puzzle of the stock (a staff / dealer format) cannot be ordered here. */
export function isWalkInPuzzleItem(itemSku: string): boolean {
  return walkInPuzzleItemSkus().includes(itemSku);
}
