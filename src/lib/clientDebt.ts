import { round2 } from "./money";

/**
 * Per-client order/debt aggregates for the admin clients registry.
 *
 * Debt is defined exactly like the client cabinet's "De plată" figure
 * (`OrdersListClient.tsx`): the sum of `Order.price` over non-deleted orders
 * with `isPaid = false`, excluding unpaid storefront orders (source 'shop',
 * `paymentStatus != 'paid'`: prepaid online, see `src/lib/shop/orderFlags.ts`). Orders without a price cannot contribute money but
 * are still counted so the admin can see they need attention.
 */
export interface ClientDebtTotals {
  /** All non-deleted orders of the client. */
  ordersCount: number;
  /** Non-deleted unpaid orders (including ones without a price). */
  unpaidCount: number;
  /** Sum of prices of unpaid orders, MDL. Matches the cabinet's "De plată". */
  unpaidTotalMdl: number;
}

export interface ClientOrdersCountRow {
  clientId: string | null;
  count: number;
}

export interface ClientUnpaidRow {
  clientId: string | null;
  count: number;
  /** SUM(price) over unpaid orders; null when every unpaid order has no price. */
  sumMdl: number | null;
}

export const EMPTY_CLIENT_DEBT: ClientDebtTotals = {
  ordersCount: 0,
  unpaidCount: 0,
  unpaidTotalMdl: 0,
};

/**
 * Merge the two `groupBy(clientId)` result sets (all orders / unpaid orders)
 * into a per-client totals map. Rows with a null clientId (orders not linked
 * to a registry client) are ignored.
 */
export function mergeClientOrderAggregates(
  totals: readonly ClientOrdersCountRow[],
  unpaid: readonly ClientUnpaidRow[],
): Map<string, ClientDebtTotals> {
  const out = new Map<string, ClientDebtTotals>();
  for (const row of totals) {
    if (row.clientId === null) continue;
    out.set(row.clientId, { ...EMPTY_CLIENT_DEBT, ordersCount: row.count });
  }
  for (const row of unpaid) {
    if (row.clientId === null) continue;
    const base = out.get(row.clientId) ?? { ...EMPTY_CLIENT_DEBT };
    out.set(row.clientId, {
      ...base,
      unpaidCount: row.count,
      unpaidTotalMdl: round2(row.sumMdl ?? 0),
    });
  }
  return out;
}

/** Extra per-client figures of the admin clients list (not part of the debt). */
export interface ClientOrderActivity {
  /** Sum of `Order.price` over non-deleted orders, MDL (unpaid storefront orders left out, like the debt). */
  turnoverMdl: number;
  /** Newest non-deleted order, ISO; null = no orders. */
  lastOrderAt: string | null;
}

export const EMPTY_CLIENT_ACTIVITY: ClientOrderActivity = { turnoverMdl: 0, lastOrderAt: null };

/**
 * Merge `groupBy(clientId)` rows (MAX(createdAt) over all non-deleted orders,
 * SUM(price) over the turnover orders) into a per-client map. Null clientIds are ignored.
 */
export function mergeClientOrderActivity(
  last: readonly { clientId: string | null; lastOrderAt: Date | null }[],
  turnover: readonly { clientId: string | null; sumMdl: number | null }[],
): Map<string, ClientOrderActivity> {
  const out = new Map<string, ClientOrderActivity>();
  for (const row of last) {
    if (row.clientId === null) continue;
    out.set(row.clientId, {
      ...EMPTY_CLIENT_ACTIVITY,
      lastOrderAt: row.lastOrderAt ? row.lastOrderAt.toISOString() : null,
    });
  }
  for (const row of turnover) {
    if (row.clientId === null) continue;
    const base = out.get(row.clientId) ?? { ...EMPTY_CLIENT_ACTIVITY };
    out.set(row.clientId, { ...base, turnoverMdl: round2(row.sumMdl ?? 0) });
  }
  return out;
}
