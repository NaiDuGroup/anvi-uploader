import type { OrderStatus } from "./validations";

/**
 * How the admin orders list picks one page (see `fetchOrdersData`).
 *
 * The list order is: 🔥 first, then unread comments (live orders only), then
 * the status bucket (NEW / IN_PROGRESS → other live → DELIVERED), then newest
 * first, then `id` (a stable tie-break). A DELIVERED order is never unread and
 * always in the last bucket, so among DELIVERED orders the order is simply
 * «🔥 first, then newest». That lets the page come from a small candidate set:
 *
 * - every filtered live (non-DELIVERED) order — a few hundred at most;
 * - the newest filtered DELIVERED orders with 🔥, at least `offset + limit`;
 * - the newest filtered DELIVERED orders without 🔥, at least `offset + limit`;
 *
 * sorted with the full key and cut at `offset` / `limit`. Any DELIVERED order
 * on the page is within the first `offset + limit` of its own (🔥 or not)
 * group, so the result is the same as sorting every filtered order, while the
 * DELIVERED part is read newest-first from an index and stops early.
 * When the filter matches at most `orderCountCap` DELIVERED orders,
 * `fetchOrdersData` takes all of them instead (read once, in any order — that
 * read is also the capped count).
 */
export interface OrderListPagePlan {
  /** Read non-DELIVERED orders (false when the status filter is only DELIVERED). */
  live: boolean;
  /** Read DELIVERED orders (false for «hide delivered» or a status filter without DELIVERED). */
  delivered: boolean;
  /** How many DELIVERED orders per 🔥 group the page can need: offset + limit. */
  topK: number;
  offset: number;
}

export function orderListPagePlan(input: {
  page: number;
  limit: number;
  statuses: readonly OrderStatus[];
  hideDelivered: boolean;
}): OrderListPagePlan {
  const page = Math.max(1, Math.floor(input.page));
  const offset = (page - 1) * input.limit;
  const { statuses } = input;
  const live = statuses.length === 0 || statuses.some((s) => s !== "DELIVERED");
  const delivered = !input.hideDelivered && (statuses.length === 0 || statuses.includes("DELIVERED"));
  return { live, delivered, topK: offset + input.limit, offset };
}

/** Counts above this show as «1000+» in the orders list. */
export const ORDER_COUNT_CAP = 1000;

/**
 * How far the DELIVERED orders are counted: {@link ORDER_COUNT_CAP}, or the
 * next multiple of it that reaches the end of the current page (deep pages say
 * «2000+», «3000+», …), so «next page» is always known.
 */
export function orderCountCap(plan: Pick<OrderListPagePlan, "topK">): number {
  return Math.max(1, Math.ceil(plan.topK / ORDER_COUNT_CAP)) * ORDER_COUNT_CAP;
}
