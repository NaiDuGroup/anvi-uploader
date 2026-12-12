import { describe, expect, it } from "vitest";
import {
  EXTRA_CONTACTS_PHONE_SEPARATORS_RE,
  clientIdsByExtraContactsDigitsSql,
  clientsOrderedPageSql,
  orderRowsByIds,
} from "./clientsListSql";

describe("clientsOrderedPageSql", () => {
  it("orders the given ids with NULLS LAST and an id tie-break, page via LIMIT/OFFSET", () => {
    const q = clientsOrderedPageSql({ ids: ["a", "b"], sort: "lastOrder", dir: "desc", take: 50, skip: 100 });
    const sql = q.sql.replace(/\s+/g, " ");
    expect(sql).toContain("ORDER BY agg.last_order_at DESC NULLS LAST, c.id ASC");
    expect(sql).toContain("LIMIT ? OFFSET ?");
    expect(q.values).toContain(50);
    expect(q.values).toContain(100);
    expect(q.values).toContainEqual(["a", "b"]);
  });

  it("counts debt like the list: unpaid, not an unpaid storefront order", () => {
    const q = clientsOrderedPageSql({ ids: ["a"], sort: "debt", dir: "asc", take: 10, skip: 0 });
    const sql = q.sql.replace(/\s+/g, " ");
    expect(sql).toContain("FILTER (WHERE o.is_paid = false AND NOT (o.source = 'shop'");
    expect(sql).toContain("o.deleted_at IS NULL");
    expect(sql).toContain("ORDER BY COALESCE(agg.debt, 0) ASC NULLS LAST, (COALESCE(agg.unpaid_count, 0) > 0) ASC, c.id ASC");
    const desc = clientsOrderedPageSql({ ids: ["a"], sort: "debt", dir: "desc", take: 10, skip: 0 }).sql.replace(/\s+/g, " ");
    expect(desc).toContain("COALESCE(agg.debt, 0) DESC NULLS LAST, (COALESCE(agg.unpaid_count, 0) > 0) DESC, c.id ASC");
    // other sorts: no second key
    const orders = clientsOrderedPageSql({ ids: ["a"], sort: "orders", dir: "desc", take: 10, skip: 0 }).sql.replace(/\s+/g, " ");
    expect(orders).toContain("COALESCE(agg.orders_count, 0) DESC NULLS LAST, c.id ASC");
    expect(q.values).toContain("on_delivery");
  });

  it("sorts names by the main name of the kind", () => {
    const sql = clientsOrderedPageSql({ ids: ["a"], sort: "name", dir: "asc", take: 10, skip: 0 }).sql;
    expect(sql).toContain("CASE WHEN UPPER(c.kind) = 'LEGAL' THEN c.company_name ELSE c.person_name END");
    expect(sql).toContain("LOWER(TRANSLATE(REGEXP_REPLACE(");
  });
});

describe("orderRowsByIds", () => {
  it("keeps the id order and drops unknown ids", () => {
    const rows = [{ id: "b" }, { id: "a" }, { id: "c" }];
    expect(orderRowsByIds(["c", "x", "a", "b"], rows).map((r) => r.id)).toEqual(["c", "a", "b"]);
  });
});

describe("clientIdsByExtraContactsDigitsSql", () => {
  it("matches each digit variant against the text with phone separators removed", () => {
    const q = clientIdsByExtraContactsDigitsSql(["022755786", "22755786"]);
    const sql = q.sql.replace(/\s+/g, " ");
    expect(sql).toContain("FROM clients c WHERE c.extra_contacts IS NOT NULL");
    expect(sql).toContain("STRPOS(REGEXP_REPLACE(c.extra_contacts, ?, '', 'g'), ?) > 0 OR STRPOS(");
    expect(q.values).toEqual([EXTRA_CONTACTS_PHONE_SEPARATORS_RE, "022755786", EXTRA_CONTACTS_PHONE_SEPARATORS_RE, "22755786"]);
  });
});
