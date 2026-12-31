import "server-only";
import { cache } from "react";
import { prisma } from "@/lib/prisma";
import { DTF_PRINT_METHOD } from "@/lib/dtf/stockGarments";
import { loadDtfSettings } from "@/lib/dtf/resolveDtfLine";
import type { DtfSettings } from "@/lib/dtf/dtfSettings";
import { finishedStock } from "@/lib/stock/unified/variantComponent";
import { loadFirstReceivedAtByItem } from "@/lib/stock/unified/firstReceivedAtDb";
import { shopStockCheckEnabled } from "@/lib/shop/stockSwitch";
import {
  allShopSkus,
  mapShopCatalog,
  type CatalogDtfPricing,
  type CatalogItemRow,
  type CatalogPresetRow,
} from "./catalogConfig";
import type { ShopLang } from "./i18n";
import { loadShopConfig } from "./shopConfigServer";
import type { ShopCatalog, ShopProduct } from "./types";

function num(v: { toString(): string } | number | null | undefined): number | null {
  if (v == null) return null;
  const n: number = typeof v === "number" ? v : Number(v.toString());
  return Number.isFinite(n) ? n : null;
}

/** DTF settings → what the product pages show about print prices (run discount, press fee). */
export function shopDtfPricing(settings: DtfSettings): CatalogDtfPricing {
  const steps = (
    [
      [settings.runDiscount1MinQty, settings.runDiscount1Pct],
      [settings.runDiscount2MinQty, settings.runDiscount2Pct],
      [settings.runDiscount3MinQty, settings.runDiscount3Pct],
    ] as const
  )
    .filter(([minQty, pct]) => minQty > 0 && pct > 0)
    .map(([minQty, pct]) => ({ minQty, pct }))
    .sort((a, b) => a.minQty - b.minQty);
  return {
    printDiscount: steps.length ? { steps, roundTo: settings.runDiscountRoundToMdl } : null,
    pressFeeMdl: settings.pressFeePerZoneMdl,
  };
}

/**
 * Live storefront catalog (prices, photos, variant ids) in the visitor's language; once per request.
 * `includeHidden`: also the items switched off on their stock card (names of past orders, never a shop page).
 */
export const loadShopCatalog = cache(async (lang: ShopLang, includeHidden = false): Promise<ShopCatalog> => {
  const { products } = await loadShopConfig(includeHidden);
  // A real promise: awaited twice below (the rows and their dates).
  const itemsQuery = Promise.resolve(
    prisma.stockItem.findMany({
      where: { sku: { in: allShopSkus(products) }, category: { isActive: true } },
      select: {
        id: true,
        sku: true,
        isActive: true,
        imageUrl: true,
        galleryImages: true,
        attributes: true,
        category: { select: { code: true } },
        variants: {
          select: {
            id: true,
            sku: true,
            imageUrl: true,
            isActive: true,
            options: true,
            sellPrice: true,
            priceTiers: true,
            secondSidePrice: true,
            sortOrder: true,
            label: true,
            stockQuantity: true,
            componentQuantity: true,
            component: { select: { stockQuantity: true } },
          },
        },
      },
    }),
  );
  // «Nou» and the new-first listings: first arrival of every item in one grouped query; a failure only drops the badge.
  const datesQuery = itemsQuery.then((rows) =>
    loadFirstReceivedAtByItem(prisma, rows.map((r) => r.id)).catch((error: unknown) => {
      console.error("[shop] first arrival dates failed:", error);
      return new Map<string, string>();
    }),
  );
  const [items, firstReceived, presets, dtfSettings] = await Promise.all([
    itemsQuery,
    datesQuery,
    prisma.printPricePreset.findMany({
      where: { methodCode: DTF_PRINT_METHOD, isActive: true },
      orderBy: { sortOrder: "asc" },
      select: { id: true, label: true, widthCm: true, heightCm: true, retailPrice: true },
    }),
    loadDtfSettings().catch((error: unknown) => {
      console.error("[shop] dtf settings failed:", error);
      return null;
    }),
  ]);

  const itemRows: CatalogItemRow[] = items.map((i) => ({
    id: i.id,
    sku: i.sku,
    isActive: i.isActive,
    imageUrl: i.imageUrl,
    galleryImages: i.galleryImages,
    attributes: i.attributes,
    categoryCode: i.category.code,
    firstReceivedAt: firstReceived.get(i.id) ?? null,
    variants: i.variants.map((v) => ({
      id: v.id,
      sku: v.sku,
      imageUrl: v.imageUrl,
      isActive: v.isActive,
      options: v.options,
      sellPrice: num(v.sellPrice),
      priceTiers: v.priceTiers,
      secondSidePrice: num(v.secondSidePrice),
      sortOrder: v.sortOrder,
      label: v.label,
      // A pillow is in stock only with its insert.
      stockQuantity: finishedStock(
        num(v.stockQuantity),
        v.component ? { stock: num(v.component.stockQuantity), perPiece: v.componentQuantity } : null,
      ),
    })),
  }));
  const presetRows: CatalogPresetRow[] = presets.map((p) => ({
    id: p.id,
    label: p.label,
    widthCm: num(p.widthCm) ?? 0,
    heightCm: num(p.heightCm) ?? 0,
    retailPrice: num(p.retailPrice) ?? 0,
  }));
  return mapShopCatalog(itemRows, presetRows, lang, dtfSettings ? shopDtfPricing(dtfSettings) : undefined, {
    stockCheck: shopStockCheckEnabled(),
    products,
  });
});

/** The catalog, or null when the database cannot be reached (pages show an error state). */
export async function tryLoadShopCatalog(
  lang: ShopLang,
  opts: { includeHidden?: boolean } = {},
): Promise<ShopCatalog | null> {
  try {
    return await loadShopCatalog(lang, opts.includeHidden === true);
  } catch (error) {
    console.error("[shop] catalog failed:", error);
    return null;
  }
}

export async function findShopProduct(lang: ShopLang, slug: string): Promise<{ product: ShopProduct | null; catalog: ShopCatalog } | null> {
  const catalog = await tryLoadShopCatalog(lang);
  if (!catalog) return null;
  return { product: catalog.products.find((p) => p.slug === slug) ?? null, catalog };
}
