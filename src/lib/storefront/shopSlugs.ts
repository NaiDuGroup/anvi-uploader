import { SHOP_BC_SLUG } from "./businessCards";
import { SHOP_CATEGORIES, SHOP_PRODUCTS } from "./catalogConfig";
import { SHOP_LF_CATEGORY_SLUG, SHOP_LF_SLUGS } from "./largeFormat";
import { SHOP_MAGNET_SLUG, SHOP_PRINT_SLUG } from "./printPrices";
import { PS_CATEGORY_SLUG, PS_PRODUCTS } from "./printShop/config";
import { SHOP_UV_STICKERS_SLUG } from "./printShop/uvStickers";
import { SHOP_LEGACY_REDIRECTS } from "./shopHost";

/**
 * Slugs a published stock item may not take: code products, the print shop
 * (its hidden products too — old orders name them), wide format, the service
 * pages, categories and retired paths.
 */
export function reservedShopSlugs(): Set<string> {
  return new Set<string>([
    ...SHOP_PRODUCTS.map((p) => p.slug),
    ...SHOP_CATEGORIES.map((c) => c.slug),
    ...PS_PRODUCTS.map((p) => p.slug),
    ...SHOP_LF_SLUGS,
    SHOP_BC_SLUG,
    SHOP_PRINT_SLUG,
    SHOP_MAGNET_SLUG,
    SHOP_UV_STICKERS_SLUG,
    PS_CATEGORY_SLUG,
    SHOP_LF_CATEGORY_SLUG,
    ...Object.entries(SHOP_LEGACY_REDIRECTS)
      .flat()
      .map((p) => p.replace(/^\//, "")),
  ]);
}
