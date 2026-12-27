// Pure: also used in the browser (`OrderSearchNotice`), so no Prisma here.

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
