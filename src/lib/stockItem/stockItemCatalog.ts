import { Prisma, type PrismaClient } from "@prisma/client";
import { dtfVariantPriceTiers } from "@/lib/dtf/stockGarments";
import { publicAssetUrlFromStorageKey } from "@/lib/mug/publicAssetUrl";
import { effectiveUnitCost } from "@/lib/stock/effectiveUnitCost";
import { stockItemPhotoKeys } from "@/lib/stock/stockItemPhotoKeys";
import { StockCategoryKind, StockUnit } from "@/lib/stock/unified/kinds";
import type { UvStockItemJson } from "@/lib/uv/dto";
import { stockVariantImageKey, toNumber, uvVariantLabel } from "@/lib/uv/stockItems";
import type { StockItemLineData, StockItemLineInput } from "./stockItem";

/**
 * Stock goods offered on a «Товар со склада» line (server).
 *
 * What may be sold without printing: everything counted in pieces in a category
 * marked «Товары» (`kind = product`), so a new goods category appears without
 * any code. Ink, toner, film and powder are consumables, rolls, sheet paper and
 * pillow inserts are materials: never offered. The exception is named by code:
 * «Упаковка» is kept as a consumable, yet its boxes are sold; toner is counted
 * in pieces too, so kind and unit cannot tell them apart.
 */
export const SELLABLE_CONSUMABLE_CATEGORY_CODES: readonly string[] = ["packaging"];

/** The one rule of both the picker ({@link loadStockGoods}) and the server ({@link resolveStockItemLine}). */
export const SELLABLE_GOODS_WHERE = {
  isActive: true,
  item: {
    isActive: true,
    category: {
      isActive: true,
      unit: StockUnit.Pieces,
      OR: [{ kind: StockCategoryKind.Product }, { code: { in: [...SELLABLE_CONSUMABLE_CATEGORY_CODES] } }],
    },
  },
} satisfies Prisma.StockVariantWhereInput;

const GOODS_SELECT = {
  id: true,
  sku: true,
  label: true,
  options: true,
  sortOrder: true,
  stockQuantity: true,
  sellPrice: true,
  dealerPrice: true,
  priceTiers: true,
  imageUrl: true,
  item: {
    select: {
      id: true,
      sku: true,
      nameRu: true,
      nameRo: true,
      nameEn: true,
      sortOrder: true,
      imageUrl: true,
      galleryImages: true,
      category: { select: { code: true, nameRu: true, nameRo: true, nameEn: true, sortOrder: true } },
    },
  },
} satisfies Prisma.StockVariantSelect;

/** One goods variant in the wizard: what the shared stock picker shows, no costs. */
export type StockGoodsJson = Pick<
  UvStockItemJson,
  | "id"
  | "itemId"
  | "categoryCode"
  | "categoryNames"
  | "itemNames"
  | "variantLabel"
  | "colorHex"
  | "imageUrl"
  | "sku"
  | "stockQuantity"
  | "priceTiers"
  | "dealerPriceMdl"
  | "printArea"
  | "firstReceivedAt"
  | "photoCount"
>;

function colorHexOf(options: unknown): string | null {
  const v: unknown = options != null && typeof options === "object" ? (options as Record<string, unknown>).colorHex : null;
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

/** Every goods variant, in the order of the stock pages (category, item, variant). */
export async function loadStockGoods(db: Pick<PrismaClient, "stockVariant">): Promise<StockGoodsJson[]> {
  const rows = await db.stockVariant.findMany({
    where: SELLABLE_GOODS_WHERE,
    select: GOODS_SELECT,
    orderBy: [
      { item: { category: { sortOrder: "asc" } } },
      { item: { category: { code: "asc" } } },
      { item: { sortOrder: "asc" } },
      { item: { nameRo: "asc" } },
      { sortOrder: "asc" },
    ],
  });
  return rows.map((v) => {
    const dealer: number | null = toNumber(v.dealerPrice);
    const c = v.item.category;
    const photoCount: number = stockItemPhotoKeys({
      variantImage: v.imageUrl,
      itemImage: v.item.imageUrl,
      gallery: v.item.galleryImages,
    }).length;
    return {
      id: v.id,
      itemId: v.item.id,
      categoryCode: c.code,
      categoryNames: { ru: c.nameRu, ro: c.nameRo, en: c.nameEn },
      itemNames: { ru: v.item.nameRu, ro: v.item.nameRo, en: v.item.nameEn },
      variantLabel: uvVariantLabel(v),
      colorHex: colorHexOf(v.options),
      imageUrl: publicAssetUrlFromStorageKey(stockVariantImageKey(v, v.item)),
      sku: v.sku,
      stockQuantity: toNumber(v.stockQuantity) ?? 0,
      priceTiers: dtfVariantPriceTiers(v.priceTiers, v.sellPrice),
      dealerPriceMdl: dealer != null && dealer >= 0 ? dealer : null,
      printArea: null,
      ...(photoCount > 1 ? { photoCount } : {}),
    };
  });
}

export class StockItemLineError extends Error {
  constructor(readonly code: "stock_item_not_found") {
    super(code);
    this.name = "StockItemLineError";
  }
}

/**
 * The line's snapshot from the stock card. `stored`: the same line before an
 * edit — goods no longer offered (archived) may stay on it, and its frozen
 * purchase cost is kept while the goods are the same.
 */
export async function resolveStockItemLine(
  db: Pick<PrismaClient, "stockVariant">,
  input: StockItemLineInput,
  quantity: number,
  stored?: { variantId: string | null; data: StockItemLineData | null } | null,
): Promise<{ stockVariantId: string; stockItemData: StockItemLineData }> {
  const same: boolean = stored?.variantId === input.variantId;
  const v = await db.stockVariant.findFirst({
    where: same ? { id: input.variantId } : { id: input.variantId, ...SELLABLE_GOODS_WHERE },
    select: {
      sku: true,
      label: true,
      options: true,
      avgCost: true,
      purchaseCost: true,
      item: { select: { nameRu: true, nameRo: true, nameEn: true } },
    },
  });
  if (!v) throw new StockItemLineError("stock_item_not_found");
  const comment: string = input.comment?.trim() ?? "";
  return {
    stockVariantId: input.variantId,
    stockItemData: {
      names: { ru: v.item.nameRu, ro: v.item.nameRo, en: v.item.nameEn },
      variantLabel: uvVariantLabel(v),
      sku: v.sku,
      quantity: Math.max(1, Math.floor(quantity)),
      ...(comment ? { comment } : {}),
      purchaseCost: (same ? stored?.data?.purchaseCost : null) ?? effectiveUnitCost(toNumber(v.avgCost), toNumber(v.purchaseCost)),
    },
  };
}
