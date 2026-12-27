import { Prisma } from "@prisma/client";
import { mergedIntoByNumberSql, orderSearchSql } from "./orderSearchSql";

export { orderNumberPinFromSearch } from "./orderNumberPin";

/** The pinned order is not repeated among the filtered rows: the one with that number, or the one it was merged into. */
export function orderPinExclusionSql(pin: number): Prisma.Sql {
  return Prisma.sql`AND order_number <> ${pin} AND id NOT IN (${mergedIntoByNumberSql(pin)})`;
}

/**
 * Id of the live order that number leads to (unique index, one row at most):
 * the order itself, or the one it was merged into (`mergedIntoId`).
 */
export function orderPinLookupSql(pin: number): Prisma.Sql {
  return Prisma.sql`SELECT id FROM orders WHERE (order_number = ${pin} OR id IN (${mergedIntoByNumberSql(pin)})) AND deleted_at IS NULL LIMIT 1`;
}

/** Any list filter (`AND …` fragment) is on. */
export function anyOrderFilterActive(filters: readonly Prisma.Sql[]): boolean {
  return filters.some((f) => f.sql.trim() !== "");
}

/**
 * Search matches the list filters hide: rows matching the search minus those
 * that also pass every filter. One scan of the search matches; `FILTER` treats
 * a NULL filter result as «hidden», like the list's WHERE does. Asked apart
 * from the list (`/api/orders/search-hidden-count`), so the list is not slower.
 */
export function orderSearchHiddenCountSql(
  searchFilter: Prisma.Sql,
  filters: readonly Prisma.Sql[],
): Prisma.Sql {
  return Prisma.sql`SELECT (COUNT(*) - COUNT(*) FILTER (WHERE true ${Prisma.join(filters, " ")}))::bigint AS hidden
    FROM orders
    WHERE deleted_at IS NULL ${searchFilter}`;
}

/** The list search filter: `orderSearchSql`, minus the pinned order when the text is an order number. */
export function orderListSearchSql(search: string, pin: number | null): Prisma.Sql {
  return pin == null ? orderSearchSql(search) : Prisma.sql`${orderSearchSql(search)} ${orderPinExclusionSql(pin)}`;
}

/**
 * Rows to read from the filtered list (pinned order excluded) for one page of
 * «pinned order + filtered rows». When the pin exists, combined row i is
 * filtered row i-1, so a page past the first starts one row earlier. Whether it
 * exists is only known after the (parallel) lookup, so one extra row is read
 * past page 1 and `mergePinnedPage` drops whichever end is not needed.
 */
export function pinnedPageWindow(offset: number, limit: number): { offset: number; limit: number } {
  return offset > 0 ? { offset: offset - 1, limit: limit + 1 } : { offset: 0, limit };
}

/** Ids of one page from the `pinnedPageWindow` rows and the pinned id (null = no such order). */
export function mergePinnedPage(
  rows: readonly string[],
  pinnedId: string | null,
  offset: number,
  limit: number,
): string[] {
  if (pinnedId) {
    return offset === 0 ? [pinnedId, ...rows.slice(0, limit - 1)] : rows.slice(0, limit);
  }
  return offset === 0 ? rows.slice(0, limit) : rows.slice(1, limit + 1);
}
