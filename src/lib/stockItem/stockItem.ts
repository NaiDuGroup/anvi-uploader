import { z } from "zod";
import { CUSTOM_ITEM_COMMENT_MAX } from "@/lib/customItem";
import { localizedDtfName } from "@/lib/dtf/stockGarments";

/**
 * «Товар со склада»: goods sold from stock as they are, without printing (boxes,
 * mugs, notebooks…). The line points at the stock variant
 * (`OrderLine.stockVariantId`) and takes its pieces through the unified ledger
 * (`stockItemOrderStock.ts`); there is no file and no layout. The price per piece
 * is `OrderLine.manualUnitPriceMdl`, prefilled from the stock card.
 *
 * Staff only: dealers and clients see such a line, they never order it.
 *
 * Client-safe (no server imports).
 */
export const STOCK_ITEM_PRODUCT_TYPE = "stock_item" as const;

/** Pieces of one line at most. */
export const STOCK_ITEM_MAX_QUANTITY = 100_000;

export function isStockItemProductType(pt: unknown): pt is typeof STOCK_ITEM_PRODUCT_TYPE {
  return pt === STOCK_ITEM_PRODUCT_TYPE;
}

/** `stockItem` of a staff wizard line; the pieces are the line's `quantity`. */
export const stockItemLineInputSchema = z.object({
  variantId: z.string().uuid("stock_item_variant_required"),
  comment: z.string().trim().max(CUSTOM_ITEM_COMMENT_MAX).optional(),
});
export type StockItemLineInput = z.infer<typeof stockItemLineInputSchema>;

export interface StockItemNames {
  ru: string;
  ro: string;
  en: string;
}

/** `OrderLine.stockItemData`: the goods as they were when sold. */
export interface StockItemLineData {
  names: StockItemNames;
  /** «чёрный / M»; null for a plain item. */
  variantLabel: string | null;
  sku: string;
  quantity: number;
  comment?: string;
  /**
   * Purchase cost per piece when the line was saved (average, else the card's),
   * with or without VAT like every stock cost. Staff only. Null = not known then:
   * the profit takes the live cost of the variant.
   */
  purchaseCost: number | null;
}

/** What the orders list and the workshop may see: no purchase cost. */
export type PublicStockItemLineData = Omit<StockItemLineData, "purchaseCost">;

/** What dealers and clients may see: the goods and the pieces, no cost, catalog code or staff comment. */
export type ClientStockItemLineData = Pick<StockItemLineData, "names" | "variantLabel" | "quantity">;

function text(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

export function parseStockItemLineData(raw: unknown): StockItemLineData | null {
  if (raw == null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const n = o.names != null && typeof o.names === "object" ? (o.names as Record<string, unknown>) : {};
  const any: string = text(n.ru) || text(n.ro) || text(n.en);
  const quantity: number = typeof o.quantity === "number" ? Math.floor(o.quantity) : NaN;
  if (!any || !(quantity >= 1)) return null;
  const comment: string = text(o.comment);
  return {
    names: { ru: text(n.ru) || any, ro: text(n.ro) || any, en: text(n.en) || any },
    variantLabel: text(o.variantLabel) || null,
    sku: text(o.sku),
    quantity,
    ...(comment ? { comment } : {}),
    purchaseCost: typeof o.purchaseCost === "number" && o.purchaseCost >= 0 ? o.purchaseCost : null,
  };
}

export function publicStockItemLineData(raw: unknown): PublicStockItemLineData | null {
  const data = parseStockItemLineData(raw);
  if (!data) return null;
  const { purchaseCost: _cost, ...rest } = data;
  void _cost;
  return rest;
}

export function clientStockItemLineData(raw: unknown): ClientStockItemLineData | null {
  const data = parseStockItemLineData(raw);
  return data && { names: data.names, variantLabel: data.variantLabel, quantity: data.quantity };
}

/** An order line for the orders list / workshop: «Товар со склада» without its purchase cost, other lines as they are. */
export function withoutStockItemCost<L extends { stockItemData?: unknown }>(line: L): L {
  return line.stockItemData == null ? line : { ...line, stockItemData: publicStockItemLineData(line.stockItemData) };
}

/** «Коробка 30×23×8,5 · крафт» in the given language. */
export function stockItemDisplayName(
  data: Pick<StockItemLineData, "names" | "variantLabel">,
  locale: string,
): string {
  return [localizedDtfName(data.names, locale), data.variantLabel].filter(Boolean).join(" · ");
}

/** The goods' name in the three languages, variant included. */
export function stockItemDisplayNames(data: Pick<StockItemLineData, "names" | "variantLabel">): StockItemNames {
  return {
    ru: stockItemDisplayName(data, "ru"),
    ro: stockItemDisplayName(data, "ro"),
    en: stockItemDisplayName(data, "en"),
  };
}
