import "server-only";
import { prisma } from "@/lib/prisma";
import { mapShopCatalog, type CatalogItemRow } from "@/lib/storefront/catalogConfig";
import { SHOP_LANGS, type ShopLang } from "@/lib/storefront/i18n";
import type { ShopProduct } from "@/lib/storefront/types";
import { PUZZLES_CATEGORY_CODE } from "@/lib/sublimation/sublimationConstants";
import { WALK_IN_PUZZLE_PRODUCTS, WALK_IN_PUZZLE_SLUG, walkInPuzzleItemSkus } from "./walkInPuzzle";

const num = (v: { toString(): string } | null): number | null => (v == null ? null : Number(v.toString()));

/**
 * The puzzle as anvi.md shows it (retail price, print file, blank), in the
 * three languages: the page switches language in place. Empty when it cannot be
 * ordered now. Short stock does not hide it — the order waits for procurement,
 * as for the pillow here. No costs, no internal names.
 */
export async function loadWalkInPuzzle(): Promise<Record<ShopLang, ShopProduct[]>> {
  const items = await prisma.stockItem.findMany({
    where: { sku: { in: walkInPuzzleItemSkus() }, category: { code: PUZZLES_CATEGORY_CODE, isActive: true } },
    select: {
      id: true,
      sku: true,
      isActive: true,
      imageUrl: true,
      galleryImages: true,
      attributes: true,
      variants: {
        select: { id: true, sku: true, imageUrl: true, isActive: true, options: true, sellPrice: true, priceTiers: true, sortOrder: true, label: true },
      },
    },
  });
  const rows: CatalogItemRow[] = items.map((i) => ({
    ...i,
    variants: i.variants.map((v) => ({ ...v, sellPrice: num(v.sellPrice), stockQuantity: null })),
  }));
  const of = (lang: ShopLang): ShopProduct | undefined =>
    mapShopCatalog(rows, [], lang, undefined, { products: WALK_IN_PUZZLE_PRODUCTS }).products.find((p) => p.slug === WALK_IN_PUZZLE_SLUG);
  const products = SHOP_LANGS.map((l) => [l, of(l)] as const);
  const ok: boolean = products.every(([, p]) => p?.available && p.variants.length > 0);
  return Object.fromEntries(products.map(([l, p]) => [l, ok ? [p!] : []])) as Record<ShopLang, ShopProduct[]>;
}
