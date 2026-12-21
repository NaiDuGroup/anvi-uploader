import {
  printableStockItemsFromStockItem,
  printableStockItemsFromStockItems,
  toNumber,
  uvItemDisplayName,
  uvVariantLabel,
  type DecimalLike,
  type UvStockItemRow,
  type UvStockVariantRow,
} from "@/lib/uv/stockItems";
import type { UvStockItemJson } from "@/lib/uv/dto";
import { assemblableQuantity } from "@/lib/stock/unified/variantComponent";
import type { SublimationComponentJson, SublimationStockItemJson } from "@/lib/sublimation/dto";
import { SUBLIMATION_PRINT_METHOD } from "@/lib/sublimation/sublimationConstants";
import { flatSheetCardSpec, flatSheetProfile, isExactFlatSheetCategory } from "@/lib/sublimation/flatSheet";
import type { SublimationComponentSnapshot, SublimationItemSnapshot } from "@/lib/sublimation/types";

/**
 * Sublimation blanks from the unified stock: every active variant of an active
 * item in a category marked «sublimation» (mugs, pillows, puzzles, …). Pure —
 * same row shape as the UV loaders, plus the variant dealer price, its
 * component (pillow insert) and the second-side prices.
 */

/** A variant as the loaders select it. */
export interface SublimationStockVariantRow extends UvStockVariantRow {
  componentQuantity?: number;
  component?: {
    id: string;
    sku: string;
    label: string | null;
    options: unknown;
    stockQuantity: DecimalLike;
    avgCost: DecimalLike;
    purchaseCost: DecimalLike;
    item: { nameRo: string; nameRu: string; nameEn: string };
  } | null;
  secondSidePrice?: DecimalLike;
  secondSideDealerPrice?: DecimalLike;
}

export interface SublimationStockItemRow extends UvStockItemRow {
  variants: readonly SublimationStockVariantRow[];
}

function nonNegative(value: DecimalLike): number | null {
  const n: number | null = toNumber(value);
  return n != null && n >= 0 ? n : null;
}

function componentJson(variant: SublimationStockVariantRow, ownStock: number): SublimationComponentJson | null {
  const c = variant.component;
  if (!c) return null;
  return {
    variantId: c.id,
    sku: c.sku,
    names: { ro: c.item.nameRo, ru: c.item.nameRu, en: c.item.nameEn },
    variantLabel: uvVariantLabel(c),
    quantity: variant.componentQuantity ?? 1,
    stockQuantity: toNumber(c.stockQuantity) ?? 0,
    unitCostMdl: toNumber(c.avgCost) ?? toNumber(c.purchaseCost),
    ownStockQuantity: ownStock,
  };
}

function withSublimationFields(item: SublimationStockItemRow, json: UvStockItemJson): SublimationStockItemJson {
  const variant = item.variants.find((v) => v.id === json.id);
  const out: SublimationStockItemJson = {
    ...json,
    dealerPriceMdl: nonNegative(variant?.dealerPrice),
    secondSidePriceMdl: nonNegative(variant?.secondSidePrice),
    secondSideDealerPriceMdl: nonNegative(variant?.secondSideDealerPrice),
    ...(flatSheetProfile(json.categoryCode)?.dealerPriceRequired ? { dealerPriceRequired: true } : {}),
    ...(isExactFlatSheetCategory(json.categoryCode) ? { puzzle: flatSheetCardSpec(item.attributes) } : {}),
  };
  const component = variant ? componentJson(variant, json.stockQuantity) : null;
  if (!component) return out;
  const componentCost: number | null =
    component.unitCostMdl == null ? null : component.unitCostMdl * component.quantity;
  return {
    ...out,
    component,
    stockQuantity: assemblableQuantity(json.stockQuantity, component.stockQuantity, component.quantity),
    unitCostMdl:
      json.unitCostMdl == null && componentCost == null
        ? null
        : Math.round(((json.unitCostMdl ?? 0) + (componentCost ?? 0)) * 100) / 100,
  };
}

/**
 * A puzzle (a Christmas ball, a mouse pad) is printed at its exact file size: a card without a print size
 * (the old «Пазл» / «Пазл магнитный» of the first migration) is never offered.
 */
function offered(j: { categoryCode: string; printArea: unknown }): boolean {
  return !isExactFlatSheetCategory(j.categoryCode) || j.printArea != null;
}

export function sublimationStockItemsFromStockItem(item: SublimationStockItemRow): SublimationStockItemJson[] {
  return printableStockItemsFromStockItem(item, SUBLIMATION_PRINT_METHOD)
    .filter(offered)
    .map((j) => withSublimationFields(item, j));
}

export function sublimationStockItemsFromStockItems(
  items: readonly SublimationStockItemRow[],
): SublimationStockItemJson[] {
  const byId = new Map<string, SublimationStockItemRow>(items.map((i) => [i.id, i]));
  return printableStockItemsFromStockItems(items, SUBLIMATION_PRINT_METHOD).filter(offered).map((j) =>
    withSublimationFields(byId.get(j.itemId)!, j),
  );
}

export function sublimationItemSnapshot(item: SublimationStockItemJson): SublimationItemSnapshot {
  const c = item.component;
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
    ...(c
      ? {
          component: {
            variantId: c.variantId,
            sku: c.sku,
            names: c.names,
            variantLabel: c.variantLabel,
            quantity: c.quantity,
          },
        }
      : {}),
  };
}

/** «Подушка · Сатин» in the UI language. */
export const sublimationItemDisplayName = uvItemDisplayName;

/** «Наполнитель 40×40 см» in the UI language. */
export function sublimationComponentName(
  c: Pick<SublimationComponentSnapshot, "names" | "variantLabel">,
  locale: string,
): string {
  return uvItemDisplayName({ name: c.names.ro, names: c.names, variantLabel: c.variantLabel }, locale);
}
