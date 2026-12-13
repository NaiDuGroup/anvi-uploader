import type { UvPrintNorms } from "@/lib/uv/uvPrintNorms";
import { SHOP_PRODUCTS, type ShopProductConfig } from "@/lib/storefront/catalogConfig";

/**
 * The thermos of the walk-in page («Загрузка на печать» → «Термос», `/thermos`):
 * the same product, colours and print as on anvi.md. It is the studio's own
 * service: like `/mug` and `/pen` it follows the stock card (active item and
 * variant), not «Показывать на сайте», which is about anvi.md only. So it reads
 * the code product, never the merged shop catalog, and does not ask the public
 * quote (it refuses hidden items). Pure.
 */

export const WALK_IN_THERMOS_SLUG = "termos-afisaj-temperatura";
/** `productType` of the public order body; stored as an ordinary `uv_print` line. */
export const WALK_IN_THERMOS_TYPE = "thermos";
/** The print file, 17 × 2.5 cm with its left edge at the lid (`thermosPrint.ts`). */
export const WALK_IN_THERMOS_PRINT = { widthCm: 17, heightCm: 2.5 } as const;

const product = SHOP_PRODUCTS.find((p) => p.slug === WALK_IN_THERMOS_SLUG);
/** For `mapShopCatalog`: the product with its run-size prices. */
export const WALK_IN_THERMOS_PRODUCTS: readonly ShopProductConfig[] = product?.mode === "simple" ? [{ ...product, showTiers: true }] : [];

/** SKUs of the stock items the product is sold from. */
export function walkInThermosItemSkus(): string[] {
  return [...new Set((product?.options ?? []).map((o) => o.sku))];
}

/** One of the product's colours: a variant outside them (hidden, another thermos) cannot be ordered here. */
export function isWalkInThermosVariant(itemSku: string, variantSku: string): boolean {
  return product?.mode === "simple" && product.options.some((o) => o.sku === itemSku && (o.variantSku ?? itemSku) === variantSku);
}

/** The one print zone of the line, as the item card says (the visitor chooses none of it). */
export function walkInThermosZone(print: { widthCm: number; heightCm: number } | null, norms: UvPrintNorms) {
  return {
    id: "main",
    placement: "front" as const,
    widthCm: (print ?? WALK_IN_THERMOS_PRINT).widthCm,
    heightCm: (print ?? WALK_IN_THERMOS_PRINT).heightCm,
    whiteLayers: norms.whiteLayers,
    varnish: norms.varnish,
    primer: norms.primer,
  };
}
