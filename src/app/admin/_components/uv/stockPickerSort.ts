/**
 * Order of the stock picker cards (owner 2026-12-24: show new arrivals first).
 * «Сначала новые» (default): items in stock first, newest first arrival on top
 * (`firstReceivedAt` = the item's first receipt, not its latest restock), then
 * the items without stock in the same order. «По названию»: by the item name
 * in the UI language, as the list used to be. Pure — the dialog and the tests share it.
 */
import { localizedDtfName } from "@/lib/dtf/stockGarments";
import type { UvLocalizedNames } from "@/lib/uv/dto";

export type StockPickerSortMode = "newest" | "name";

export const STOCK_PICKER_SORT_MODES: readonly StockPickerSortMode[] = ["newest", "name"];

/** localStorage key of the chosen order. */
export const STOCK_PICKER_SORT_STORAGE_KEY = "stock-picker-sort";

/** «Новинка» while the first arrival is at most this many days old. */
export const STOCK_PICKER_NEW_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface SortablePickerItem {
  itemNames: UvLocalizedNames;
  stockQuantity: number;
  firstReceivedAt?: string | null;
}

/** Saved order from localStorage; anything else = the default «Сначала новые». */
export function parseStockPickerSortMode(raw: unknown): StockPickerSortMode {
  return raw === "name" ? "name" : "newest";
}

function timeOf(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const t: number = Date.parse(iso);
  return Number.isFinite(t) ? t : null;
}

/** In stock and first received within the last {@link STOCK_PICKER_NEW_DAYS} days (the card's «Новинка»). */
export function isNewArrival(item: Pick<SortablePickerItem, "stockQuantity" | "firstReceivedAt">, now: Date): boolean {
  if (item.stockQuantity <= 0) return false;
  const t: number | null = timeOf(item.firstReceivedAt);
  if (t == null) return false;
  const age: number = now.getTime() - t;
  return age <= STOCK_PICKER_NEW_DAYS * DAY_MS;
}

/**
 * The cards in picker order (a new array; equal items keep their catalog
 * order, so the colours of one item stay in their usual order).
 */
export function sortPickerItems<T extends SortablePickerItem>(
  items: readonly T[],
  mode: StockPickerSortMode,
  locale: string,
): T[] {
  const collator = new Intl.Collator(locale, { numeric: true, sensitivity: "base" });
  const byName = (a: T, b: T): number =>
    collator.compare(localizedDtfName(a.itemNames, locale), localizedDtfName(b.itemNames, locale));
  if (mode === "name") return [...items].sort(byName);
  return [...items].sort((a, b) => {
    const stockA: number = a.stockQuantity > 0 ? 0 : 1;
    const stockB: number = b.stockQuantity > 0 ? 0 : 1;
    if (stockA !== stockB) return stockA - stockB;
    const ta: number | null = timeOf(a.firstReceivedAt);
    const tb: number | null = timeOf(b.firstReceivedAt);
    if (ta !== tb) {
      if (ta == null) return 1;
      if (tb == null) return -1;
      return tb - ta;
    }
    return byName(a, b);
  });
}
