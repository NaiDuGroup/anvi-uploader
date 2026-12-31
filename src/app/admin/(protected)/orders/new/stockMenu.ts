/**
 * Admin order editor: the product menu lists stock categories (Кружки,
 * Блокноты, Одежда, …) next to the printing services, so the operator picks
 * «what» and the print method follows from the item. Pure — the editor and the
 * tests share it.
 *
 * Under the hood the rows stay the same order lines: a UV item → `uv_print`
 * (or the pen / notebook designer line), a sublimation blank → `sublimation_print`
 * (or the mug line), a DTF garment → `dtf_apparel`.
 */
import { isFlatSheetCategory } from "@/lib/sublimation/flatSheet";
import { MUGS_CATEGORY_CODE } from "@/lib/sublimation/sublimationConstants";
import type { DtfCatalogJson, DtfGarmentJson } from "@/lib/dtf/dtfDto";
import { localizedDtfName } from "@/lib/dtf/stockGarments";
import type { UvLocalizedNames, UvStockItemJson } from "@/lib/uv/dto";
import type { StockPickerItem } from "@/app/admin/_components/uv/StockItemPickerModal";

/** Menu tile of UV-DTF stickers (a `uv_print` line without an item). */
export const UV_DTF_STICKERS_SERVICE = "uv_dtf_stickers";

/** Print method name of a UV item printed on film (same in every language, as on order cards). */
export const UV_DTF_METHOD_LABEL = "UV-DTF";

/** Print-method order lines a stock item can become. */
export type StockMethod = "uv_print" | "sublimation_print" | "dtf_apparel";

export const STOCK_METHODS: readonly StockMethod[] = ["uv_print", "sublimation_print", "dtf_apparel"];

/** One pickable stock item with every print method it can be printed with (first = default). */
export interface StockMenuEntry extends StockPickerItem {
  methods: StockMethod[];
  /**
   * DTF garment id (`<stockItemId>:<colour>`) when a one-size garment was merged
   * into its UV / sublimation entry (id = variant id); the DTF line uses this id.
   */
  dtfGarmentId?: string;
  /** UV item printed as UV-DTF (stock card «UV-DTF», e.g. spiral notebooks): its UV method is shown as «UV-DTF». */
  uvDtf?: boolean;
}

/** How a menu entry is printed with a method: «uv_dtf» for a UV-DTF item on its UV line, else the method itself. */
export function stockEntryMethodKey(entry: Pick<StockMenuEntry, "uvDtf">, method: StockMethod): StockMethod | "uv_dtf" {
  return method === "uv_print" && entry.uvDtf ? "uv_dtf" : method;
}

/** Id the row's print-method line stores for this entry and method. */
export function stockEntryLineId(entry: StockMenuEntry, method: StockMethod): string {
  return method === "dtf_apparel" ? (entry.dtfGarmentId ?? entry.id) : entry.id;
}

export interface StockMenuCategory {
  code: string;
  names: UvLocalizedNames;
  count: number;
  /** Photo of the first item that has one (menu tile preview). */
  imageUrl: string | null;
}

function oneSizePrice(v: DtfGarmentJson["variants"][number]): number | undefined {
  return [...v.priceTiers].sort((a, b) => a.minQty - b.minQty)[0]?.priceMdl;
}

function garmentEntry(g: DtfGarmentJson): StockMenuEntry {
  const sizes: string[] = g.variants.map((v) => v.size);
  const stock: number = g.variants.reduce((s, v) => s + Math.max(0, v.stockQuantity), 0);
  const tiers = [...g.variants]
    .map((v) => v.priceTiers)
    .filter((t) => t.length > 0)
    .sort((a, b) => (a[0]?.priceMdl ?? 0) - (b[0]?.priceMdl ?? 0))[0];
  return {
    id: g.id,
    categoryCode: g.categoryCode,
    categoryNames: g.categoryNames,
    itemNames: g.itemNames,
    // «Свитшот ESTAMBUL чёрный» already names its colour.
    variantLabel:
      g.colorName && !g.itemNames.ru.toLowerCase().includes(g.colorName.toLowerCase()) ? g.colorName : null,
    colorHex: g.colorHex,
    imageUrl: g.imageUrl ?? null,
    itemId: g.stockItemId,
    ...(g.itemSku ? { itemSku: g.itemSku } : {}),
    ...(g.photoCount ? { photoCount: g.photoCount } : {}),
    sku: sizes.join(" · "),
    stockQuantity: stock,
    priceTiers: tiers ?? [],
    // One-piece price of every size: the card shows «150–190 MDL».
    sizePricesMdl: g.variants.map(oneSizePrice).filter((n): n is number => n != null),
    // Dealers pay the size's fixed dealer price, without run steps (`buildDtfLineData`).
    sizeDealerPricesMdl: g.variants
      .map((v) => v.dealerPriceMdl ?? oneSizePrice(v))
      .filter((n): n is number => n != null),
    includedPrint: g.includedPrint ?? null,
    printArea: null,
    methods: ["dtf_apparel"],
    ...(g.firstReceivedAt !== undefined ? { firstReceivedAt: g.firstReceivedAt } : {}),
  };
}

function itemEntry(item: UvStockItemJson, method: StockMethod): StockMenuEntry {
  return {
    id: item.id,
    categoryCode: item.categoryCode,
    categoryNames: item.categoryNames,
    itemNames: item.itemNames,
    variantLabel: item.variantLabel,
    colorHex: item.colorHex,
    imageUrl: item.imageUrl,
    itemId: item.itemId,
    ...(item.photoCount ? { photoCount: item.photoCount } : {}),
    sku: item.sku,
    stockQuantity: item.stockQuantity,
    priceTiers: item.priceTiers,
    dealerPriceMdl: item.dealerPriceMdl,
    ...("component" in item && item.component ? { component: item.component } : {}),
    ...("dealerPriceRequired" in item && item.dealerPriceRequired ? { dealerPriceRequired: true } : {}),
    printArea:
      method === "uv_print"
        ? (item.printArea ?? (item.printSizeEditable ? (item.fallbackPrintArea ?? null) : null))
        : // Sublimation print sizes matter on flat sheets (pillows, puzzles) and mugs.
          isFlatSheetCategory(item.categoryCode) || item.categoryCode === MUGS_CATEGORY_CODE
          ? item.printArea
          : null,
    methods: [method],
    ...(item.paperKind ? { paperKind: item.paperKind } : {}),
    ...(method === "uv_print" && item.printNorms?.transfer ? { uvDtf: true } : {}),
    ...(item.firstReceivedAt !== undefined ? { firstReceivedAt: item.firstReceivedAt } : {}),
  };
}

/**
 * Every stock item of the three print methods, in category order (sublimation,
 * UV, then DTF within the catalogs' own order). A variant printable with both
 * UV and sublimation appears once, with both methods; so does a one-size DTF
 * garment whose variant is also a UV / sublimation item (a purse, a bag).
 */
export function buildStockMenuEntries(catalogs: {
  uv: readonly UvStockItemJson[];
  sublimation: readonly UvStockItemJson[];
  dtf: DtfCatalogJson["garments"];
}): StockMenuEntry[] {
  const byId = new Map<string, StockMenuEntry>();
  const order: StockMenuEntry[] = [];
  const add = (entry: StockMenuEntry): void => {
    const seen = byId.get(entry.id);
    if (seen) {
      for (const m of entry.methods) if (!seen.methods.includes(m)) seen.methods.push(m);
      if (entry.uvDtf) seen.uvDtf = true;
      return;
    }
    byId.set(entry.id, entry);
    order.push(entry);
  };
  for (const item of catalogs.sublimation) add(itemEntry(item, "sublimation_print"));
  for (const item of catalogs.uv) add(itemEntry(item, "uv_print"));
  for (const g of catalogs.dtf) {
    const only = g.variants.length === 1 ? byId.get(g.variants[0]!.id) : undefined;
    if (only && !only.dtfGarmentId) {
      if (!only.methods.includes("dtf_apparel")) only.methods.push("dtf_apparel");
      only.dtfGarmentId = g.id;
      continue;
    }
    add(garmentEntry(g));
  }
  // Keep one category together even when its items come from several catalogs (UV mugs in «Кружки»).
  const categoryRank = new Map<string, number>();
  order.forEach((e) => {
    if (!categoryRank.has(e.categoryCode)) categoryRank.set(e.categoryCode, categoryRank.size);
  });
  return order
    .map((e, i) => ({ e, i }))
    .sort((a, b) => categoryRank.get(a.e.categoryCode)! - categoryRank.get(b.e.categoryCode)! || a.i - b.i)
    .map(({ e }) => e);
}

/** Menu tiles: one per category that has items, in entry order. */
export function stockMenuCategories(entries: readonly StockMenuEntry[]): StockMenuCategory[] {
  const byCode = new Map<string, StockMenuCategory>();
  for (const e of entries) {
    const c = byCode.get(e.categoryCode);
    if (c) {
      c.count += 1;
      c.imageUrl ??= e.imageUrl;
    } else {
      byCode.set(e.categoryCode, { code: e.categoryCode, names: e.categoryNames, count: 1, imageUrl: e.imageUrl });
    }
  }
  return [...byCode.values()];
}

export function stockCategoryName(category: Pick<StockMenuCategory, "names">, locale: string): string {
  return localizedDtfName(category.names, locale);
}

/** What a row currently is, in menu terms. */
export type RowMenuState =
  | { kind: "stock"; entry: StockMenuEntry; method: StockMethod }
  /** `service`: menu tile id when one print method has several (UV-DTF stickers on `uv_print`). */
  | { kind: "client"; method: StockMethod; service?: string }
  | { kind: "other" };

/** Menu id of «Фотомагнит» (a `paper_print` row with a magnet); goes through the client-service picks. */
export const PHOTO_MAGNET_SERVICE = "photo_magnet";

/** The minimal row shape the menu reads. */
export interface RowMenuInput {
  productType: string;
  uv?: { source: "stock" | "client" | "stickers"; variantId: string | null } | null;
  sublimation?: { source?: "stock" | "client"; variantId: string | null } | null;
  dtf?: { garmentSource: "stock" | "client"; garmentProductId: string | null } | null;
  /** Stock variant of a pen / notebook / mug designer row. */
  designerVariantId?: string | null;
}

const DESIGNER_METHOD: Readonly<Record<string, StockMethod>> = {
  pen: "uv_print",
  notebook: "uv_print",
  mug: "sublimation_print",
};

export function rowMenuState(a: RowMenuInput, entries: readonly StockMenuEntry[]): RowMenuState {
  const find = (id: string | null | undefined): StockMenuEntry | undefined =>
    id ? entries.find((e) => e.id === id || e.dtfGarmentId === id) : undefined;
  const stock = (id: string | null | undefined, method: StockMethod): RowMenuState => {
    const entry = find(id);
    return entry ? { kind: "stock", entry, method } : { kind: "other" };
  };
  switch (a.productType) {
    case "uv_print":
      if (a.uv?.source === "stickers") return { kind: "client", method: "uv_print", service: UV_DTF_STICKERS_SERVICE };
      return a.uv?.source === "client" ? { kind: "client", method: "uv_print" } : stock(a.uv?.variantId, "uv_print");
    case "sublimation_print":
      return a.sublimation?.source === "client"
        ? { kind: "client", method: "sublimation_print" }
        : stock(a.sublimation?.variantId, "sublimation_print");
    case "dtf_apparel":
      return a.dtf?.garmentSource === "client"
        ? { kind: "client", method: "dtf_apparel" }
        : stock(a.dtf?.garmentProductId, "dtf_apparel");
    default: {
      const method: StockMethod | undefined = DESIGNER_METHOD[a.productType];
      return method ? stock(a.designerVariantId, method) : { kind: "other" };
    }
  }
}

/** What «Тип для выбранных» applies besides a printing product type: a stock item or a client service. */
export type BulkMenuPick =
  | { kind: "stock"; entryId: string }
  | { kind: "client"; service: string };

/**
 * Rows a bulk stock item / client service goes to: the selected rows in table
 * order that have their settings; rows of a «Набор» keep their type (change
 * the set instead), as with the bulk product type.
 */
export function bulkPickTargetIds(
  slotIds: readonly string[],
  selected: ReadonlySet<string>,
  assignBySlot: Readonly<Record<string, { giftSet?: unknown; cardPackLocked?: boolean } | undefined>>,
): string[] {
  return slotIds.filter(
    (id) => selected.has(id) && assignBySlot[id] != null && !assignBySlot[id]!.giftSet && !assignBySlot[id]!.cardPackLocked,
  );
}
