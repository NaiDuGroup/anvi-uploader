/**
 * «Товар со склада» rows of the order wizard (pure; the page and the tests share it).
 */
import { stockPickerPrice, type StockPickerCustomerType } from "@/app/admin/_components/uv/StockItemPickerModal";
import type { StockGoodsJson } from "@/lib/stockItem/stockItemCatalog";
import { isStockItemProductType, parseStockItemLineData, type ClientStockItemLineData } from "@/lib/stockItem/stockItem";

/** The goods chosen on a row. `stored`: the goods as saved on the line (shown when the card is archived, and to dealers). */
export interface StockGoodsDraft {
  variantId: string;
  comment: string;
  stored?: { variantId: string; data: ClientStockItemLineData & { sku?: string } } | null;
}

/** `stockItem` of the request line. */
export function stockGoodsLineInput(draft: StockGoodsDraft | null | undefined): { variantId: string; comment?: string } {
  if (!draft?.variantId) throw new Error("stock_item_variant_required");
  const comment = draft.comment.trim();
  return { variantId: draft.variantId, ...(comment ? { comment } : {}) };
}

/** Price per piece the row starts with: one piece from the stock card, for the order's price type; null = the card has none. */
export function stockGoodsUnitPriceMdl(item: StockGoodsJson | undefined, customerType: StockPickerCustomerType): number | null {
  const price = item ? stockPickerPrice(item, customerType) : null;
  return price && price.minMdl > 0 ? price.minMdl : null;
}

/**
 * Pieces per variant the saved order already holds for its «Товар со склада»
 * lines: an edit gives them back first, so they count as available. A line that
 * waits for a purchase holds nothing.
 */
export function savedGoodsHeld(
  lines: readonly { id: string; productType: string; stockVariantId?: string | null; stockItemData?: unknown }[],
  procurement: { needsProcurement?: boolean; procurementMeta?: unknown },
): Map<string, number> {
  const meta = procurement.needsProcurement ? procurement.procurementMeta : null;
  const entries = (Array.isArray(meta) ? meta : [meta]).filter((e): e is Record<string, unknown> => e != null && typeof e === "object");
  const waiting = new Set(entries.map((e) => e.orderLineId).filter((v): v is string => typeof v === "string"));
  const out = new Map<string, number>();
  for (const l of lines) {
    if (!isStockItemProductType(l.productType) || !l.stockVariantId || waiting.has(l.id)) continue;
    const quantity = parseStockItemLineData(l.stockItemData)?.quantity ?? 0;
    out.set(l.stockVariantId, (out.get(l.stockVariantId) ?? 0) + quantity);
  }
  return out;
}

/** Pieces left for one row: on the shelf + held by the saved order − the other goods rows of this order. Never below zero. */
export function stockGoodsLeft(
  rowId: string,
  variantId: string,
  onShelf: number,
  held: ReadonlyMap<string, number>,
  rows: readonly { id: string; variantId: string | null; quantity: number }[],
): number {
  const others = rows.reduce((sum, r) => (r.id !== rowId && r.variantId === variantId ? sum + r.quantity : sum), 0);
  return Math.max(0, Math.max(0, onShelf) + (held.get(variantId) ?? 0) - others);
}
