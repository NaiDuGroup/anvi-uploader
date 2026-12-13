import { cache } from "react";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { DTF_PRINT_METHOD } from "@/lib/dtf/stockGarments";
import type { ShopProductConfig } from "./catalogConfig";
import type { AreaCm } from "./shopListing";
import { mergeShopProducts, type MergedShopProducts, type ShopListingRow } from "./shopPublished";

/**
 * Database side of «Показывать на сайте»: the listings of the stock items
 * merged with the code catalog, once per request. Nothing is cached across
 * requests, so a change on the card shows on the shop at once.
 */

export const SHOP_LISTING_ROW_SELECT = {
  id: true,
  sku: true,
  nameRo: true,
  nameRu: true,
  nameEn: true,
  isActive: true,
  imageUrl: true,
  galleryImages: true,
  attributes: true,
  printMethods: true,
  shopListing: true,
  category: {
    select: { code: true, kind: true, isActive: true, nameRo: true, nameRu: true, nameEn: true, printMethods: true },
  },
  variants: {
    select: { isActive: true, options: true, sellPrice: true, priceTiers: true },
    orderBy: { sortOrder: "asc" },
  },
} satisfies Prisma.StockItemSelect;

type SelectedRow = Prisma.StockItemGetPayload<{ select: typeof SHOP_LISTING_ROW_SELECT }>;

export function toShopListingRow(i: SelectedRow): ShopListingRow {
  return {
    ...i,
    variants: i.variants.map((v) => ({ ...v, sellPrice: v.sellPrice == null ? null : Number(v.sellPrice.toString()) })),
  };
}

/** Every stock item whose card says something about the site. */
export const loadShopListingRows = cache(async (): Promise<ShopListingRow[]> => {
  const rows = await prisma.stockItem.findMany({
    where: { shopListing: { not: Prisma.AnyNull } },
    select: SHOP_LISTING_ROW_SELECT,
  });
  return rows.map(toShopListingRow);
});

/** Sizes of the DTF price list (a published bag must take at least one). */
export const loadDtfFormats = cache(async (): Promise<AreaCm[]> => {
  const rows = await prisma.printPricePreset.findMany({
    where: { methodCode: DTF_PRINT_METHOD, isActive: true },
    select: { widthCm: true, heightCm: true },
  });
  return rows.map((p) => ({ widthCm: Number(p.widthCm.toString()), heightCm: Number(p.heightCm.toString()) }));
});

/** The merged catalog; `includeHidden`: names of past orders in the reports. */
export const loadShopConfig = cache(async (includeHidden = false): Promise<MergedShopProducts> => {
  const rows = await loadShopListingRows();
  return mergeShopProducts(rows, { includeHidden, dtfFormats: rows.length ? await loadDtfFormats() : [] });
});

export async function loadShopProductConfigs(): Promise<readonly ShopProductConfig[]> {
  return (await loadShopConfig()).products;
}
