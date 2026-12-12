import { Prisma } from "@prisma/client";
import { orderSearchSql } from "./orderSearchSql";

/**
 * «Search by exact order number always finds the order» (Заказы list + ЦЕХ panel).
 *
 * A search box text that is an order number («10389», «#10389», «10 389») pins
 * that order: it is shown first, whatever the list filters say (owner, «Ещё
 * фильтры», status, dates, «В работе», …). Board / invoice links
 * (`?q=<number>`, `?search=<number>`) therefore never land on an empty list.
 * Other matches of the same text (phones containing the digits) still respect
 * the filters.
 */

/** Largest value of the int4 `orders.order_number` column. */
const MAX_ORDER_NUMBER = 2_147_483_647;

/**
 * Order number the search text names, or null. Trimmed, one leading «#» and
 * all spaces dropped, then 1–10 digits. A leading 0 is a phone («069…»), not
 * an order number.
 */
export function orderNumberPinFromSearch(search: string): number | null {
  const s = search.trim().replace(/^#/, "").replace(/\s+/g, "");
  if (!/^[1-9]\d{0,9}$/.test(s)) return null;
  const n = Number(s);
  return n <= MAX_ORDER_NUMBER ? n : null;
}

/** `AND order_number <> N`: the pinned order is not repeated among the filtered rows. */
export function orderPinExclusionSql(pin: number): Prisma.Sql {
  return Prisma.sql`AND order_number <> ${pin}`;
}

/** Id of the live order with that number (unique index, one row at most). */
export function orderPinLookupSql(pin: number): Prisma.Sql {
  return Prisma.sql`SELECT id FROM orders WHERE order_number = ${pin} AND deleted_at IS NULL LIMIT 1`;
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
