import { Prisma } from "@prisma/client";
import { SHOP_ON_DELIVERY_PROVIDER } from "@/lib/shop/orderFlags";
import type { ClientsSort, ClientsSortDir } from "@/lib/clientsListParams";

/**
 * Raw SQL of the admin clients list sorting (orders count / debt / last order /
 * name). The filters stay in Prisma: the route resolves the filtered client ids
 * first, then this query orders that id set and cuts the page.
 */

/**
 * SQL twin of `UNPAID_SHOP_ORDER_WHERE` (alias `o`): an unpaid storefront order
 * (prepaid online) — not the client's debt. Pay-on-delivery orders are not
 * matched; `payment_provider` NULL is kept in explicitly.
 */
export const UNPAID_SHOP_ORDER_SQL = Prisma.sql`(o.source = 'shop' AND o.payment_status <> 'paid' AND (o.payment_provider IS NULL OR o.payment_provider <> ${SHOP_ON_DELIVERY_PROVIDER}))`;

/** Leading quotes, punctuation and spaces ignored by the name sort (POSIX regex for REGEXP_REPLACE). */
export const NAME_LEADING_PUNCT_RE = "^[[:space:]\"'«»„“”‟‘’‚`.,;:()\\[\\]–—-]+";
/** Romanian letters folded for the name sort (TRANSLATE: same length). */
export const RO_LETTERS_FROM = "ĂăÂâÎîȘșŞşȚțŢţ";
export const RO_LETTERS_TO = "AaAaIiSsSsTtTt";

/** Sort expression per column (the joined aggregate is `agg`, the client `c`). */
function sortExpression(sort: Exclude<ClientsSort, "updated">): Prisma.Sql {
  switch (sort) {
    case "orders":
      return Prisma.sql`COALESCE(agg.orders_count, 0)`;
    case "debt":
      return Prisma.sql`COALESCE(agg.debt, 0)`;
    case "lastOrder":
      return Prisma.sql`agg.last_order_at`;
    case "name": {
      // Main name: company for a legal entity, person for an individual (kind in any case); empty names go last.
      const raw = Prisma.sql`COALESCE(
        NULLIF(BTRIM(CASE WHEN UPPER(c.kind) = 'LEGAL' THEN c.company_name ELSE c.person_name END), ''),
        NULLIF(BTRIM(c.company_name), ''),
        NULLIF(BTRIM(c.person_name), '')
      )`;
      // «"PROSPECT-UZ" S.R.L.» sorts under P, «Î.I. STRUC» under I: leading quotes / punctuation dropped,
      // Romanian letters folded to their base letter, case ignored.
      return Prisma.sql`NULLIF(LOWER(TRANSLATE(REGEXP_REPLACE(${raw}, ${NAME_LEADING_PUNCT_RE}, ''), ${RO_LETTERS_FROM}, ${RO_LETTERS_TO})), '')`;
    }
  }
}

/**
 * Debt sort, second key: among equal amounts, clients with unpaid orders («Без суммы» —
 * unpaid orders without a price) are told apart from clients without any. It follows the main
 * direction, so asc is the exact reverse of desc:
 *   desc: amount high → low, then «has unpaid» before «no unpaid» (Без суммы right above Нет долга);
 *   asc:  «no unpaid» (Нет долга) first, then «Без суммы», then amounts low → high.
 */
function secondaryKey(sort: Exclude<ClientsSort, "updated">, dir: Prisma.Sql): Prisma.Sql {
  if (sort !== "debt") return Prisma.empty;
  return Prisma.sql` (COALESCE(agg.unpaid_count, 0) > 0) ${dir},`;
}

/**
 * One page of `ids`, ordered by `sort`. Ties (and equal figures) break on
 * `c.id` so pages never repeat or skip a row. NULLs (no orders for
 * «Последний заказ», no name) always go last.
 */
export function clientsOrderedPageSql(opts: {
  ids: readonly string[];
  sort: Exclude<ClientsSort, "updated">;
  dir: ClientsSortDir;
  take: number;
  skip: number;
}): Prisma.Sql {
  const dir = opts.dir === "asc" ? Prisma.raw("ASC") : Prisma.raw("DESC");
  const ids = [...opts.ids];
  return Prisma.sql`
    SELECT c.id
    FROM clients c
    LEFT JOIN (
      SELECT o.client_id,
             COUNT(*)::int AS orders_count,
             MAX(o.created_at) AS last_order_at,
             SUM(o.price) FILTER (WHERE o.is_paid = false AND NOT ${UNPAID_SHOP_ORDER_SQL}) AS debt,
             COUNT(*) FILTER (WHERE o.is_paid = false AND NOT ${UNPAID_SHOP_ORDER_SQL})::int AS unpaid_count
      FROM orders o
      WHERE o.deleted_at IS NULL AND o.client_id = ANY(${ids}::text[])
      GROUP BY o.client_id
    ) agg ON agg.client_id = c.id
    WHERE c.id = ANY(${ids}::text[])
    ORDER BY ${sortExpression(opts.sort)} ${dir} NULLS LAST,${secondaryKey(opts.sort, dir)} c.id ASC
    LIMIT ${opts.take} OFFSET ${opts.skip}
  `;
}

/** Keep `rows` in the order of `ids` (rows missing from `ids` are dropped). */
export function orderRowsByIds<T extends { id: string }>(ids: readonly string[], rows: readonly T[]): T[] {
  const byId = new Map(rows.map((r) => [r.id, r] as const));
  return ids.flatMap((id) => {
    const row = byId.get(id);
    return row ? [row] : [];
  });
}

/**
 * Phone separators dropped from «Доп. контакты» before a digit search (POSIX
 * class for REGEXP_REPLACE): spaces, `+`, `(`, `)`, `.`, `-`. Commas, letters
 * and line breaks stay, so two phones in one text do not run together.
 * Mirrors {@link extraContactsSearchText}.
 */
export const EXTRA_CONTACTS_PHONE_SEPARATORS_RE = "[[:space:]+().-]";

/** JS twin of the SQL normalization in {@link clientIdsByExtraContactsDigitsSql}. */
export function extraContactsSearchText(text: string): string {
  return text.replace(/[\s+().-]/g, "");
}

/**
 * Client ids whose «Доп. контакты» contain one of the digit forms of a
 * phone-like query (`phoneSearchDigitVariants`), separators ignored:
 * «022755786» and «22755786» both find «Arsenii L., 022 755 786».
 */
export function clientIdsByExtraContactsDigitsSql(variants: string[]): Prisma.Sql {
  const matches = variants.map(
    (d) =>
      Prisma.sql`STRPOS(REGEXP_REPLACE(c.extra_contacts, ${EXTRA_CONTACTS_PHONE_SEPARATORS_RE}, '', 'g'), ${d}) > 0`,
  );
  return Prisma.sql`SELECT c.id FROM clients c WHERE c.extra_contacts IS NOT NULL AND (${Prisma.join(matches, " OR ")})`;
}
