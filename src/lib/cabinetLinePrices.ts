import "server-only";
import { dealerStoredLineTotalsMdl, type StoredDealerPriceLine } from "@/lib/orderCreate/dealerLinePrices";

/**
 * Cabinet: which lines of a dealer's unpriced order still wait for the studio
 * («Цену назначит студия» per line). Only orders without a price (and not
 * cancelled) are priced line by line; for the others the map has no entry.
 * Order id → dealer price of each line by line id (null = unpriced).
 */
export async function cabinetUnpricedLineTotals(
  orders: readonly {
    id: string;
    price: unknown;
    cancelledAt: Date | null;
    files: { orderLineId: string | null; fileName: string; fileUrl: string; copies: number; color: string; paperType: string | null; pageCount: number | null }[];
    orderLines: (Omit<StoredDealerPriceLine, "files"> & { id: string })[];
  }[],
  isDealer: boolean,
): Promise<Map<string, Map<string, number | null>>> {
  const out = new Map<string, Map<string, number | null>>();
  if (!isDealer) return out;
  for (const o of orders) {
    if (o.price != null || o.cancelledAt || o.orderLines.length === 0) continue;
    try {
      const totals = await dealerStoredLineTotalsMdl(
        o.orderLines.map((l) => ({ ...l, files: o.files.filter((f) => f.orderLineId === l.id) })),
      );
      out.set(o.id, new Map(o.orderLines.map((l, i) => [l.id, totals[i] ?? null])));
    } catch (error) {
      // A display hint only: never break the cabinet over it.
      console.error("cabinet line prices failed:", error);
    }
  }
  return out;
}
