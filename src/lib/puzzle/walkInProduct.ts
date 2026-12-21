import "server-only";
import { prisma } from "@/lib/prisma";
import { mapShopCatalog, type CatalogItemRow, type ShopProductConfig } from "@/lib/storefront/catalogConfig";
import { SHOP_LANGS, type ShopLang } from "@/lib/storefront/i18n";
import type { ShopProduct } from "@/lib/storefront/types";
import { MOUSE_PADS_CATEGORY_CODE, PUZZLES_CATEGORY_CODE } from "@/lib/sublimation/sublimationConstants";
import { WALK_IN_MOUSE_PAD_PRODUCTS, WALK_IN_MOUSE_PAD_SLUG, isMousePadOnSale, walkInMousePadItemSkus } from "@/lib/mousePad/walkInMousePad";
import { WALK_IN_PUZZLE_PRODUCTS, WALK_IN_PUZZLE_SLUG, walkInPuzzleItemSkus } from "./walkInPuzzle";

const num = (v: { toString(): string } | null): number | null => (v == null ? null : Number(v.toString()));

interface WalkInFlatProduct {
  categoryCode: string;
  slug: string;
  skus: string[];
  products: readonly ShopProductConfig[];
  /** Also asked of the card (the mouse pad's «Показывать на сайте»). */
  onSale?: (item: { sku: string; shopListing: unknown }) => boolean;
}

/**
 * The product as anvi.md shows it (retail price, print file, blank), in the
 * three languages: the page switches language in place. Empty when it cannot be
 * ordered now. Short stock does not hide it — the order waits for procurement,
 * as for the pillow here. No costs, no internal names.
 */
async function loadWalkInFlatProduct(p: WalkInFlatProduct): Promise<Record<ShopLang, ShopProduct[]>> {
  const items = await prisma.stockItem.findMany({
    where: { sku: { in: p.skus }, category: { code: p.categoryCode, isActive: true } },
    select: {
      id: true,
      sku: true,
      isActive: true,
      imageUrl: true,
      galleryImages: true,
      attributes: true,
      shopListing: true,
      variants: {
        select: { id: true, sku: true, imageUrl: true, isActive: true, options: true, sellPrice: true, priceTiers: true, sortOrder: true, label: true },
      },
    },
  });
  const rows: CatalogItemRow[] = items
    .filter((i) => p.onSale?.(i) !== false)
    .map(({ shopListing: _listing, ...i }) => {
      void _listing;
      return { ...i, variants: i.variants.map((v) => ({ ...v, sellPrice: num(v.sellPrice), stockQuantity: null })) };
    });
  const of = (lang: ShopLang): ShopProduct | undefined =>
    mapShopCatalog(rows, [], lang, undefined, { products: p.products }).products.find((x) => x.slug === p.slug);
  const products = SHOP_LANGS.map((l) => [l, of(l)] as const);
  const ok: boolean = products.every(([, x]) => x?.available && x.variants.length > 0);
  return Object.fromEntries(products.map(([l, x]) => [l, ok ? [x!] : []])) as Record<ShopLang, ShopProduct[]>;
}

export function loadWalkInPuzzle(): Promise<Record<ShopLang, ShopProduct[]>> {
  return loadWalkInFlatProduct({ categoryCode: PUZZLES_CATEGORY_CODE, slug: WALK_IN_PUZZLE_SLUG, skus: walkInPuzzleItemSkus(), products: WALK_IN_PUZZLE_PRODUCTS });
}

/** The mouse pad: only while its card is switched on for the site. */
export function loadWalkInMousePad(): Promise<Record<ShopLang, ShopProduct[]>> {
  return loadWalkInFlatProduct({ categoryCode: MOUSE_PADS_CATEGORY_CODE, slug: WALK_IN_MOUSE_PAD_SLUG, skus: walkInMousePadItemSkus(), products: WALK_IN_MOUSE_PAD_PRODUCTS, onSale: isMousePadOnSale });
}

/** The «Коврик» tile of the home page: the pad can be ordered now. */
export async function walkInMousePadAvailable(): Promise<boolean> {
  return (await loadWalkInMousePad()).ro.length > 0;
}
