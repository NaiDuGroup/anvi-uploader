/**
 * New arrivals on the anvi.md shop (owner 2026-12-24, «как в подборе изделий»).
 *
 * A product's first arrival is the earliest first receipt of its stock items
 * (`firstReceivedAt.ts`): a new colour of an old product does not make the
 * product new. It is «Nou» while that date is at most `NEW_ARRIVAL_DAYS` old
 * and it can be bought from stock (not «made to order»).
 *
 * Listings put the new products first (newest on top), then the rest in their
 * usual hand-made order, then the made-to-order ones. The usual order is kept
 * on purpose: most cards share one stocktake date (2026-10-25…28), so sorting
 * old products by date would only shuffle the shop.
 *
 * Pure, client-safe. Editor / print products have no date and keep their place.
 */
import { arrivalTime, earliestArrival, isRecentArrival } from "@/lib/stock/newArrival";
import type { CatalogItemRow, ShopProductConfig } from "./catalogConfig";
import type { ShopProduct } from "./types";

/** First arrival of a configured product: the earliest of its active items' dates. */
export function productFirstArrival(
  config: Pick<ShopProductConfig, "options">,
  itemsBySku: ReadonlyMap<string, Pick<CatalogItemRow, "isActive" | "firstReceivedAt">>,
): string | null {
  return earliestArrival(
    config.options.map((o) => {
      const item = itemsBySku.get(o.sku);
      return item?.isActive ? item.firstReceivedAt : null;
    }),
  );
}

/** In stock for the badge: listed and not «made to order» (some option has a balance). */
function fromStock(p: Pick<ShopProduct, "available" | "madeToOrder">): boolean {
  return p.available && p.madeToOrder !== true;
}

/** The product with its first arrival and «Nou» flag (no new keys when the date is unknown). */
export function withArrival(product: ShopProduct, firstArrivedAt: string | null, now: Date): ShopProduct {
  if (!firstArrivedAt) return product;
  const isNew: boolean = fromStock(product) && isRecentArrival(firstArrivedAt, now);
  return { ...product, firstArrivedAt, ...(isNew ? { isNew: true as const } : {}) };
}

/**
 * Listing order: «Nou» products first, newest first arrival on top; then the
 * others in the given order; products made to order last. A new array; ties keep the given order.
 */
export function sortNewArrivalsFirst<T extends Pick<ShopProduct, "isNew" | "firstArrivedAt" | "madeToOrder">>(
  products: readonly T[],
): T[] {
  const rank = (p: T): number => (p.isNew ? 0 : p.madeToOrder === true ? 2 : 1);
  return products
    .map((p, i) => ({ p, i }))
    .sort((a, b) => {
      const ra: number = rank(a.p);
      const rb: number = rank(b.p);
      if (ra !== rb) return ra - rb;
      if (ra === 0) {
        const ta: number = arrivalTime(a.p.firstArrivedAt) ?? 0;
        const tb: number = arrivalTime(b.p.firstArrivedAt) ?? 0;
        if (ta !== tb) return tb - ta;
      }
      return a.i - b.i;
    })
    .map(({ p }) => p);
}

/**
 * Chips of a card / product page: the automatic «Nou» and the product's own
 * badge. «Nou» follows the stock data only: a hand-written «Nou» badge (some
 * products of the code catalog: marble mug, 2027 planner, pillow, puzzle,
 * mouse pad, thermos with display) is never shown — neither twice next to the
 * automatic one nor on a product that is no longer new or is made to order.
 */
export function productChips(
  product: Pick<ShopProduct, "isNew" | "badge">,
  newLabel: string,
): { isNew: boolean; badge: string | null } {
  const isNew: boolean = product.isNew === true;
  const same: boolean = product.badge != null && product.badge.trim().toLowerCase() === newLabel.trim().toLowerCase();
  return { isNew, badge: same ? null : product.badge };
}
