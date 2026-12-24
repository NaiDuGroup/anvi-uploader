import type { DtfCatalogJson } from "@/lib/dtf/dtfDto";
import type { SublimationCatalogJson } from "@/lib/sublimation/dto";
import type { UvCatalogJson } from "@/lib/uv/dto";

/**
 * «When did this item first come to us»: the stock item picker shows new
 * arrivals first. The date is the item's FIRST receipt (a restock of an old
 * white mug does not make it new): the earliest positive RECEIPT movement of
 * any of its variants, dated by the receipt's purchase / arrival date
 * (`stock_receipts.purchased_at`, e.g. an import's arrival) and else by the
 * movement itself. Items never received (stock entered by a stocktake) fall
 * back to the date their card was created.
 */

/** One row of the grouped query. */
export interface FirstReceivedRow {
  itemId: string;
  /** Earliest receipt of the item; null = never received. */
  receivedAt: Date | null;
  /** When the stock card was created. */
  createdAt: Date | null;
}

/** ISO date per stock item id; items without any date are left out. */
export function firstReceivedAtByItem(rows: readonly FirstReceivedRow[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of rows) {
    const at: Date | null = r.receivedAt ?? r.createdAt;
    if (at && Number.isFinite(at.getTime())) out.set(r.itemId, at.toISOString());
  }
  return out;
}

/** The three print-method catalogs of the wizard bundle. */
export interface PrintCatalogs {
  uvCatalog: UvCatalogJson;
  sublimationCatalog: SublimationCatalogJson;
  dtfCatalog: DtfCatalogJson;
}

/** Stock item ids of the three print-method catalogs (each once). */
export function catalogStockItemIds(c: PrintCatalogs): string[] {
  return [
    ...new Set([
      ...c.uvCatalog.items.map((i) => i.itemId),
      ...c.sublimationCatalog.items.map((i) => i.itemId),
      ...c.dtfCatalog.garments.map((g) => g.stockItemId),
    ]),
  ];
}

/** The same catalogs with `firstReceivedAt` on every UV / sublimation item and DTF garment (null = unknown). */
export function withFirstReceivedAt(c: PrintCatalogs, dates: ReadonlyMap<string, string>): PrintCatalogs {
  const at = (itemId: string): string | null => dates.get(itemId) ?? null;
  return {
    uvCatalog: { ...c.uvCatalog, items: c.uvCatalog.items.map((i) => ({ ...i, firstReceivedAt: at(i.itemId) })) },
    sublimationCatalog: {
      ...c.sublimationCatalog,
      items: c.sublimationCatalog.items.map((i) => ({ ...i, firstReceivedAt: at(i.itemId) })),
    },
    dtfCatalog: {
      ...c.dtfCatalog,
      garments: c.dtfCatalog.garments.map((g) => ({ ...g, firstReceivedAt: at(g.stockItemId) })),
    },
  };
}
