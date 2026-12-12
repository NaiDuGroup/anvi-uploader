import { prisma } from "./prisma";
import { orderListFilterSql, type OrderListFilterParams } from "./orderListFilterSql";
import {
  anyOrderFilterActive,
  orderListSearchSql,
  orderNumberPinFromSearch,
  orderSearchHiddenCountSql,
} from "./orderSearchScope";

/**
 * «Ещё N заказов по этому поиску скрыты фильтрами»: search matches of the
 * orders list that its filters hide (the order pinned by number is shown
 * anyway, so it is not counted). 0 without a search or without a filter, with
 * no query. The admin page asks for it after the list arrived, on a search /
 * filter change only (not on polls), so the list itself is never slower.
 */
export async function fetchOrderSearchHiddenCount(
  user: { id: string },
  params: OrderListFilterParams & { search?: string },
): Promise<number> {
  const search = params.search?.trim() ?? "";
  if (!search) return 0;
  const { all: filters } = await orderListFilterSql(user.id, params);
  if (!anyOrderFilterActive(filters)) return 0;
  const searchFilter = orderListSearchSql(search, orderNumberPinFromSearch(search));
  const rows = await prisma.$queryRaw<Array<{ hidden: bigint }>>(orderSearchHiddenCountSql(searchFilter, filters));
  return Math.max(0, Number(rows[0]?.hidden ?? 0));
}
