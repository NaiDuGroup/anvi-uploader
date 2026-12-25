import { stockItemPhotoKeys } from "@/lib/stock/stockItemPhotoKeys";
import { dtfVariantPriceTiers, localizedDtfName } from "@/lib/dtf/stockGarments";
import { DEFAULT_LOCALE } from "@/lib/i18n/types";
import { publicAssetUrlFromStorageKey } from "@/lib/mug/publicAssetUrl";
import { coerceNotebookPaperKind, type NotebookPaperKind } from "@/lib/notebook/notebookPaperKind";
import { NOTEBOOKS_CATEGORY_CODE } from "@/lib/notebook/notebookVariant";
import { itemPrintsWith } from "@/lib/stock/unified/printMethods";
import { shopFallbackPrintAreaCm } from "@/lib/storefront/catalogStock";
import { UV_PRINT_HEIGHT_KEY, UV_PRINT_METHOD, UV_PRINT_SIZE_EDITABLE_KEY, UV_PRINT_WIDTH_KEY } from "@/lib/uv/uvConstants";
import type { UvLocalizedNames, UvStockItemJson } from "@/lib/uv/dto";
import type { UvItemSnapshot } from "@/lib/uv/types";
import type { UvPrintArea } from "@/lib/uv/uvLineCalc";
import { parseUvPrintNorms, type UvPrintNorms } from "@/lib/uv/uvPrintNorms";

/**
 * UV stock items from the unified stock: every active variant of an active item
 * in a category printable with UV (`printMethods` contains "uv"). Pure — the
 * DB loaders map Prisma rows into {@link UvStockItemRow} first.
 */

export type DecimalLike = number | { toString(): string } | null | undefined;

export interface UvStockVariantRow {
  id: string;
  sku: string;
  label: string | null;
  options: unknown;
  sortOrder: number;
  isActive: boolean;
  stockQuantity: DecimalLike;
  avgCost: DecimalLike;
  purchaseCost: DecimalLike;
  sellPrice: DecimalLike;
  priceTiers: unknown;
  /** Dealer price per piece (print included); null = dealers pay the retail tier. */
  dealerPrice?: DecimalLike;
  /** Print on the second side (notebook back cover), per piece: retail / dealer surcharge; null = not offered / not set. */
  secondSidePrice?: DecimalLike;
  secondSideDealerPrice?: DecimalLike;
  /** Storage key of the variant's own photo (colour shot); null = the item photo. */
  imageUrl?: string | null;
}

export interface UvStockItemRow {
  id: string;
  sku: string;
  nameRo: string;
  nameRu: string;
  nameEn: string;
  sortOrder: number;
  isActive: boolean;
  /** Storage key of the item photo (catalog/stock/...). */
  imageUrl?: string | null;
  /** Item's own print methods; empty = the category's. */
  printMethods?: readonly string[] | null;
  /** Extra photos (storage keys); only counted here, the product view loads them. */
  galleryImages?: readonly string[] | null;
  /** Category details; pens / notebooks keep their print area here (`printWidthCm`, `printHeightCm`). */
  attributes?: unknown;
  category: {
    code: string;
    nameRo: string;
    nameRu: string;
    nameEn: string;
    sortOrder: number;
    isActive: boolean;
    printMethods: readonly string[];
  };
  variants: readonly UvStockVariantRow[];
}

export function toNumber(value: DecimalLike): number | null {
  if (value == null) return null;
  const n: number = typeof value === "number" ? value : Number(value.toString());
  return Number.isFinite(n) ? n : null;
}

function optionString(options: unknown, key: "color" | "colorHex" | "size"): string {
  if (options == null || typeof options !== "object" || Array.isArray(options)) return "";
  const v: unknown = (options as Record<string, unknown>)[key];
  return typeof v === "string" ? v.trim() : "";
}

function attributeNumber(attributes: unknown, key: string): number | null {
  if (attributes == null || typeof attributes !== "object" || Array.isArray(attributes)) return null;
  const v: unknown = (attributes as Record<string, unknown>)[key];
  const n: number = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** «Параметры печати» of a stock item: print width × height in cm, or null when either is missing. */
export function stockItemPrintArea(attributes: unknown): UvPrintArea | null {
  const widthCm: number | null = attributeNumber(attributes, UV_PRINT_WIDTH_KEY);
  const heightCm: number | null = attributeNumber(attributes, UV_PRINT_HEIGHT_KEY);
  return widthCm != null && heightCm != null ? { widthCm, heightCm } : null;
}

/** The card's print size is a starting value the order may change (`attributes.printSizeEditable`). */
export function stockItemPrintSizeEditable(attributes: unknown): boolean {
  if (attributes == null || typeof attributes !== "object" || Array.isArray(attributes)) return false;
  return (attributes as Record<string, unknown>)[UV_PRINT_SIZE_EDITABLE_KEY] === true;
}

function namesOf(row: { nameRo: string; nameRu: string; nameEn: string }): UvLocalizedNames {
  return { ro: row.nameRo, ru: row.nameRu, en: row.nameEn };
}

export function isUvPrintableCategory(category: { isActive: boolean; printMethods: readonly string[] }): boolean {
  return isPrintableCategory(category, UV_PRINT_METHOD);
}

/** Active category marked with the print method (`printMethods` contains it). */
export function isPrintableCategory(
  category: { isActive: boolean; printMethods: readonly string[] },
  method: string,
): boolean {
  return category.isActive && category.printMethods.includes(method);
}

/** «Красный / M», the variant label, or null for a single unnamed variant. */
export function uvVariantLabel(v: Pick<UvStockVariantRow, "label" | "options">): string | null {
  const parts: string[] = [optionString(v.options, "color"), optionString(v.options, "size")].filter((p) => p);
  if (parts.length > 0) return parts.join(" / ");
  return v.label?.trim() || null;
}

/** Photo storage key of a variant: its own photo, else the item photo; null without either. */
export function stockVariantImageKey(
  variant: { imageUrl?: string | null },
  item: { imageUrl?: string | null },
): string | null {
  return variant.imageUrl?.trim() || item.imageUrl?.trim() || null;
}

/** Notebooks: paper kind of the item (same default as the «Блокноты» page); null for other categories. */
function notebookPaperKindOf(item: Pick<UvStockItemRow, "attributes" | "category">): NotebookPaperKind | null {
  if (item.category.code !== NOTEBOOKS_CATEGORY_CODE) return null;
  const attrs: unknown = item.attributes;
  const raw: unknown =
    attrs != null && typeof attrs === "object" && !Array.isArray(attrs) ? (attrs as Record<string, unknown>).paperKind : undefined;
  return coerceNotebookPaperKind(raw);
}

/** Active variants of one stock item; empty when the item or its category is not printable. */
export function uvStockItemsFromStockItem(item: UvStockItemRow): UvStockItemJson[] {
  return printableStockItemsFromStockItem(item, UV_PRINT_METHOD);
}

/** Active variants of one stock item printable with `method` (UV, sublimation). */
export function printableStockItemsFromStockItem(item: UvStockItemRow, method: string): UvStockItemJson[] {
  if (!itemPrintsWith(item, method)) return [];
  const itemNames: UvLocalizedNames = namesOf(item);
  const categoryNames: UvLocalizedNames = namesOf(item.category);
  const cardArea: UvPrintArea | null = stockItemPrintArea(item.attributes);
  const sizeEditable: boolean = cardArea != null && stockItemPrintSizeEditable(item.attributes);
  const printArea: UvPrintArea | null = sizeEditable ? null : cardArea;
  const fallback = sizeEditable ? cardArea : printArea ? null : shopFallbackPrintAreaCm(item.sku);
  const printNorms: UvPrintNorms = parseUvPrintNorms(item.attributes);
  const paperKind: NotebookPaperKind | null = notebookPaperKindOf(item);
  return item.variants
    .filter((v) => v.isActive)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((v): UvStockItemJson => {
      const unit: number | null = toNumber(v.avgCost) ?? toNumber(v.purchaseCost);
      const dealer: number | null = toNumber(v.dealerPrice);
      const second: number | null = toNumber(v.secondSidePrice);
      const secondDealer: number | null = toNumber(v.secondSideDealerPrice);
      const photoCount: number = stockItemPhotoKeys({
        variantImage: v.imageUrl,
        itemImage: item.imageUrl,
        gallery: item.galleryImages,
      }).length;
      return {
        id: v.id,
        itemId: item.id,
        categoryCode: item.category.code,
        categoryNames,
        itemNames,
        name: localizedDtfName(itemNames, DEFAULT_LOCALE),
        sku: v.sku,
        variantLabel: uvVariantLabel(v),
        colorHex: optionString(v.options, "colorHex") || null,
        imageUrl: publicAssetUrlFromStorageKey(stockVariantImageKey(v, item)),
        stockQuantity: toNumber(v.stockQuantity) ?? 0,
        unitCostMdl: unit == null ? null : Math.round(unit * 100) / 100,
        priceTiers: dtfVariantPriceTiers(v.priceTiers, v.sellPrice),
        dealerPriceMdl: dealer != null && dealer >= 0 ? dealer : null,
        printArea,
        ...(fallback ? { fallbackPrintArea: fallback } : {}),
        ...(sizeEditable ? { printSizeEditable: true } : {}),
        printNorms,
        ...(second != null && second >= 0 ? { secondSidePriceMdl: second } : {}),
        ...(secondDealer != null && secondDealer >= 0 ? { secondSideDealerPriceMdl: secondDealer } : {}),
        ...(paperKind ? { paperKind } : {}),
        ...(photoCount > 1 ? { photoCount } : {}),
      };
    });
}

/** Every UV stock item, by category, item and variant order. */
export function uvStockItemsFromStockItems(items: readonly UvStockItemRow[]): UvStockItemJson[] {
  return printableStockItemsFromStockItems(items, UV_PRINT_METHOD);
}

/** Every stock item printable with `method`, by category, item and variant order. */
export function printableStockItemsFromStockItems(items: readonly UvStockItemRow[], method: string): UvStockItemJson[] {
  return [...items]
    .sort(
      (a, b) =>
        a.category.sortOrder - b.category.sortOrder ||
        a.category.code.localeCompare(b.category.code) ||
        a.sortOrder - b.sortOrder ||
        a.nameRo.localeCompare(b.nameRo),
    )
    .flatMap((item) => printableStockItemsFromStockItem(item, method));
}

export function uvItemSnapshot(item: UvStockItemJson): UvItemSnapshot {
  return {
    variantId: item.id,
    itemId: item.itemId,
    categoryCode: item.categoryCode,
    name: item.name,
    names: item.itemNames,
    categoryNames: item.categoryNames,
    sku: item.sku,
    variantLabel: item.variantLabel,
    colorHex: item.colorHex,
  };
}

/** Item name in the UI language with the variant, e.g. «Ручка белая · Красный». */
export function uvItemDisplayName(
  item: Pick<UvItemSnapshot, "name" | "names" | "variantLabel">,
  locale: string,
): string {
  const name: string = localizedDtfName(item.names, locale) || item.name;
  return [name, item.variantLabel].filter((p) => p).join(" · ");
}
