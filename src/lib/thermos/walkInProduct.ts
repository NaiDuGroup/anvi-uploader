import "server-only";
import { prisma } from "@/lib/prisma";
import { mapShopCatalog, type CatalogItemRow } from "@/lib/storefront/catalogConfig";
import { SHOP_LANGS, type ShopLang } from "@/lib/storefront/i18n";
import type { ShopProduct } from "@/lib/storefront/types";
import { THERMOS_CATEGORY_CODE } from "@/lib/orderTypeHint/orderTypeHint";
import { WALK_IN_THERMOS_PRODUCTS, WALK_IN_THERMOS_SLUG, walkInThermosItemSkus } from "./walkInThermos";

const num = (v: { toString(): string } | null): number | null => (v == null ? null : Number(v.toString()));

/**
 * The thermos as anvi.md shows it (names, colours, retail price, print size),
 * in the three languages: the page switches language in place. Null when it
 * cannot be ordered now. Short stock does not hide a colour — the order waits
 * for procurement, as for mugs and pens here. No costs, no internal names.
 */
export async function loadWalkInThermos(): Promise<Record<ShopLang, ShopProduct> | null> {
  const items = await prisma.stockItem.findMany({
    where: { sku: { in: walkInThermosItemSkus() }, category: { code: THERMOS_CATEGORY_CODE, isActive: true } },
    select: {
      id: true,
      sku: true,
      isActive: true,
      imageUrl: true,
      galleryImages: true,
      attributes: true,
      variants: { select: { id: true, sku: true, imageUrl: true, isActive: true, options: true, sellPrice: true, priceTiers: true, sortOrder: true, label: true } },
    },
  });
  const rows: CatalogItemRow[] = items.map((i) => ({ ...i, variants: i.variants.map((v) => ({ ...v, sellPrice: num(v.sellPrice), stockQuantity: null })) }));
  const of = (lang: ShopLang): ShopProduct | undefined => mapShopCatalog(rows, [], lang, undefined, { products: WALK_IN_THERMOS_PRODUCTS }).products.find((p) => p.slug === WALK_IN_THERMOS_SLUG);
  const out = Object.fromEntries(SHOP_LANGS.map((l) => [l, of(l)])) as Record<ShopLang, ShopProduct | undefined>;
  return SHOP_LANGS.every((l) => out[l]?.available && out[l]!.variants.length > 0) ? (out as Record<ShopLang, ShopProduct>) : null;
}
