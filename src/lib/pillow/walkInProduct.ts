import "server-only";
import { prisma } from "@/lib/prisma";
import { mapShopCatalog, type CatalogItemRow } from "@/lib/storefront/catalogConfig";
import { SHOP_LANGS, type ShopLang } from "@/lib/storefront/i18n";
import type { ShopProduct } from "@/lib/storefront/types";
import { PILLOWS_CATEGORY_CODE } from "@/lib/sublimation/sublimationConstants";
import { WALK_IN_PILLOW_PRODUCTS, WALK_IN_PILLOW_SLUG, walkInPillowItemSkus } from "./walkInPillow";

const num = (v: { toString(): string } | null): number | null => (v == null ? null : Number(v.toString()));

/**
 * The pillow as anvi.md shows it (covers, retail prices, print sizes), in the
 * three languages: the page switches language in place. Empty when it cannot be
 * ordered now. Short stock does not hide a cover — the order waits for
 * procurement, as for mugs and pens here. No costs, no internal names.
 */
export async function loadWalkInPillow(): Promise<Record<ShopLang, ShopProduct[]>> {
  const items = await prisma.stockItem.findMany({
    where: { sku: { in: walkInPillowItemSkus() }, category: { code: PILLOWS_CATEGORY_CODE, isActive: true } },
    select: {
      id: true,
      sku: true,
      isActive: true,
      imageUrl: true,
      galleryImages: true,
      attributes: true,
      variants: {
        select: { id: true, sku: true, imageUrl: true, isActive: true, options: true, sellPrice: true, priceTiers: true, secondSidePrice: true, sortOrder: true, label: true },
      },
    },
  });
  const rows: CatalogItemRow[] = items.map((i) => ({
    ...i,
    variants: i.variants.map((v) => ({ ...v, sellPrice: num(v.sellPrice), secondSidePrice: num(v.secondSidePrice), stockQuantity: null })),
  }));
  const of = (lang: ShopLang): ShopProduct | undefined =>
    mapShopCatalog(rows, [], lang, undefined, { products: WALK_IN_PILLOW_PRODUCTS }).products.find((p) => p.slug === WALK_IN_PILLOW_SLUG);
  const products = SHOP_LANGS.map((l) => [l, of(l)] as const);
  const ok: boolean = products.every(([, p]) => p?.available && p.variants.length > 0);
  return Object.fromEntries(products.map(([l, p]) => [l, ok ? [p!] : []])) as Record<ShopLang, ShopProduct[]>;
}
