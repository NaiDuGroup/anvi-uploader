import { Prisma } from "@prisma/client";
import { PHONE_LOCAL_SQL_PREFIX, phoneQueryDigits, stripMoldovaPrefix } from "./phoneNormalize";

/** Largest value of the int4 `orders.order_number` column. */
const MAX_ORDER_NUMBER = 2_147_483_647;

/**
 * Order number a search box query names: «10300» or «#10300». Null for
 * anything else (or a number too big for the column).
 */
export function orderNumberFromSearch(search: string): number | null {
  const m = /^#?\s*(\d{1,10})$/.exec(search.trim());
  if (!m) return null;
  const n = parseInt(m[1], 10);
  return n <= MAX_ORDER_NUMBER ? n : null;
}

/** Id of the order that number was merged into («Объединить в один заказ»); no row for any other number. */
export function mergedIntoByNumberSql(orderNumber: number): Prisma.Sql {
  return Prisma.sql`SELECT m.merged_into_id FROM orders m WHERE m.order_number = ${orderNumber} AND m.merged_into_id IS NOT NULL`;
}

/** `orders.phone` with every non-digit removed. */
const PHONE_DIGITS = Prisma.sql`regexp_replace(phone, '[^0-9]', '', 'g')`;
/** …and without a leading Moldova `373` / `0` (see `stripMoldovaPrefix`). */
const PHONE_LOCAL = Prisma.sql`regexp_replace(${PHONE_DIGITS}, ${PHONE_LOCAL_SQL_PREFIX}, '')`;

/**
 * `AND (…)` filter on `orders` for the staff search box (Заказы, Цех board +
 * sidebar). Always the old plain `phone LIKE %q%`, plus:
 * - a phone-like query (digits after dropping spaces, `+ - ( ) .`, ≥ 3) is
 *   matched format-insensitively: digits vs the phone's digits, and the local
 *   part vs the phone's local part, so «+373 68 900999», «068900999» and
 *   «900999» all find «+373 68 900 999»;
 * - «10300» / «#10300» also matches the order number, and the order that number was merged into.
 * Empty SQL for an empty query.
 *
 * Indexes (migration `20261212120000_orders_list_perf`): a trigram GIN on
 * `phone` serves the plain branch of a text query, one on the phone's digits
 * serves a phone-like query, the unique `order_number` index the number. For a
 * phone-like query every phone branch implies «the phone's digits contain the
 * local part» (the query has only digits and `+ - ( ) .` / spaces, so a
 * substring of the phone keeps its digits together; the local part is a suffix
 * of the digits; the phone's local part is a suffix of its digits), so that
 * guard is ANDed in front: same rows, but the planner can answer the phone part
 * from the digits index and OR it with the order-number index (BitmapOr)
 * instead of reading every order.
 */
export function orderSearchSql(rawSearch: string): Prisma.Sql {
  const search = rawSearch.trim();
  if (!search) return Prisma.empty;

  const plain = Prisma.sql`phone LIKE ${"%" + search + "%"}`;
  const orderNumber = orderNumberFromSearch(search);
  const numberCond =
    orderNumber != null
      ? Prisma.sql`order_number = ${orderNumber} OR id IN (${mergedIntoByNumberSql(orderNumber)})`
      : null;
  const digits = phoneQueryDigits(search);
  if (!digits) {
    const conds = numberCond ? [plain, numberCond] : [plain];
    return Prisma.sql`AND (${Prisma.join(conds, " OR ")})`;
  }

  const phoneConds: Prisma.Sql[] = [plain, Prisma.sql`${PHONE_DIGITS} LIKE ${"%" + digits + "%"}`];
  const local = stripMoldovaPrefix(digits);
  const useLocal = local !== digits && local.length >= 3;
  if (useLocal) phoneConds.push(Prisma.sql`${PHONE_LOCAL} LIKE ${"%" + local + "%"}`);
  const guard = Prisma.sql`${PHONE_DIGITS} LIKE ${"%" + (useLocal ? local : digits) + "%"}`;
  const phoneMatch = Prisma.sql`(${guard} AND (${Prisma.join(phoneConds, " OR ")}))`;
  return numberCond
    ? Prisma.sql`AND (${phoneMatch} OR ${numberCond})`
    : Prisma.sql`AND ${phoneMatch}`;
}
