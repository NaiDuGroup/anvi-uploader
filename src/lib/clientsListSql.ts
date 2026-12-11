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

/** Sort expression per column (the joined aggregate is `agg`, the client `c`). */
function sortExpression(sort: Exclude<ClientsSort, "updated">): Prisma.Sql {
  switch (sort) {
    case "orders":
      return Prisma.sql`COALESCE(agg.orders_count, 0)`;
    case "debt":
      return Prisma.sql`COALESCE(agg.debt, 0)`;
    case "lastOrder":
      return Prisma.sql`agg.last_order_at`;
    case "name":
      // Main name: company for a legal entity, person for an individual; empty names go last.
      return Prisma.sql`LOWER(COALESCE(
        NULLIF(BTRIM(CASE WHEN c.kind = 'LEGAL' THEN c.company_name ELSE c.person_name END), ''),
        NULLIF(BTRIM(c.company_name), ''),
        NULLIF(BTRIM(c.person_name), '')
      ))`;
  }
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
             SUM(o.price) FILTER (WHERE o.is_paid = false AND NOT ${UNPAID_SHOP_ORDER_SQL}) AS debt
      FROM orders o
      WHERE o.deleted_at IS NULL AND o.client_id = ANY(${ids}::text[])
      GROUP BY o.client_id
    ) agg ON agg.client_id = c.id
    WHERE c.id = ANY(${ids}::text[])
    ORDER BY ${sortExpression(opts.sort)} ${dir} NULLS LAST, c.id ASC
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
