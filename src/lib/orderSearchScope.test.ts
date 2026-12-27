import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { orderSearchSql } from "./orderSearchSql";
import {
  anyOrderFilterActive,
  mergePinnedPage,
  orderListSearchSql,
  orderNumberPinFromSearch,
  orderPinExclusionSql,
  orderPinLookupSql,
  orderSearchHiddenCountSql,
  pinnedPageWindow,
} from "./orderSearchScope";

describe("orderNumberPinFromSearch", () => {
  it("reads an order number: plain, «#», spaces around / inside", () => {
    expect(orderNumberPinFromSearch("10389")).toBe(10389);
    expect(orderNumberPinFromSearch("  10389 ")).toBe(10389);
    expect(orderNumberPinFromSearch("#10389")).toBe(10389);
    expect(orderNumberPinFromSearch("# 10389")).toBe(10389);
    expect(orderNumberPinFromSearch("10 389")).toBe(10389);
    expect(orderNumberPinFromSearch("7")).toBe(7);
  });

  it("is null for anything else", () => {
    expect(orderNumberPinFromSearch("")).toBeNull();
    expect(orderNumberPinFromSearch("   ")).toBeNull();
    expect(orderNumberPinFromSearch("#")).toBeNull();
    expect(orderNumberPinFromSearch("10389a")).toBeNull();
    expect(orderNumberPinFromSearch("+37369000101")).toBeNull();
    expect(orderNumberPinFromSearch("69-000-101")).toBeNull();
    expect(orderNumberPinFromSearch("##10389")).toBeNull();
    expect(orderNumberPinFromSearch("Иван")).toBeNull();
  });

  it("a leading 0 is a phone, not an order number", () => {
    expect(orderNumberPinFromSearch("069000101")).toBeNull();
    expect(orderNumberPinFromSearch("0")).toBeNull();
  });

  it("is null past the int4 column", () => {
    expect(orderNumberPinFromSearch("2147483647")).toBe(2_147_483_647);
    expect(orderNumberPinFromSearch("2147483648")).toBeNull();
    expect(orderNumberPinFromSearch("12345678901")).toBeNull();
  });
});

/** «Объединить в один заказ»: the order that number was merged into. */
const MERGED_INTO = "SELECT m.merged_into_id FROM orders m WHERE m.order_number = ? AND m.merged_into_id IS NOT NULL";

describe("pin SQL", () => {
  it("excludes the pinned order from the filtered rows", () => {
    const sql = orderPinExclusionSql(10389);
    expect(sql.sql).toBe(`AND order_number <> ? AND id NOT IN (${MERGED_INTO})`);
    expect(sql.values).toEqual([10389, 10389]);
  });

  it("looks the pinned order up by its unique number or the order it was merged into, live orders only", () => {
    const sql = orderPinLookupSql(10389);
    expect(sql.sql).toContain(`(order_number = ? OR id IN (${MERGED_INTO})) AND deleted_at IS NULL`);
    expect(sql.values).toEqual([10389, 10389]);
  });

  it("list search: unchanged without a pin, + exclusion with one", () => {
    expect(orderListSearchSql("069000101", null).sql).toBe(orderSearchSql("069000101").sql);
    const pinned = orderListSearchSql("10389", 10389);
    expect(pinned.sql).toBe(`${orderSearchSql("10389").sql} AND order_number <> ? AND id NOT IN (${MERGED_INTO})`);
    expect(pinned.values).toEqual([...orderSearchSql("10389").values, 10389, 10389]);
  });
});

describe("anyOrderFilterActive", () => {
  it("false when every fragment is empty", () => {
    expect(anyOrderFilterActive([])).toBe(false);
    expect(anyOrderFilterActive([Prisma.empty, Prisma.sql``, Prisma.sql`  `])).toBe(false);
  });
  it("true when one fragment says something", () => {
    expect(anyOrderFilterActive([Prisma.empty, Prisma.sql`AND is_paid = false`])).toBe(true);
  });
});

describe("orderSearchHiddenCountSql", () => {
  it("counts search matches minus those passing every filter, in one scan", () => {
    const search = orderListSearchSql("69000101", null);
    const sql = orderSearchHiddenCountSql(search, [
      Prisma.sql`AND created_by = ${"u1"}`,
      Prisma.empty,
      Prisma.sql`AND status != 'DELIVERED'`,
    ]);
    const text = sql.sql.replace(/\s+/g, " ");
    expect(text).toContain("COUNT(*) - COUNT(*) FILTER (WHERE true AND created_by = ? AND status != 'DELIVERED')");
    expect(text).toContain(`FROM orders WHERE deleted_at IS NULL ${search.sql}`);
    // Filter values first (they come first in the text), then the search ones.
    expect(sql.values).toEqual(["u1", ...search.values]);
  });
});

describe("pinned page window + merge", () => {
  /** The page `fetchOrdersData` returns for a filtered list + an optional pinned id. */
  function page(filtered: string[], pinned: string | null, pageNo: number, limit: number): string[] {
    const offset = (pageNo - 1) * limit;
    const w = pinnedPageWindow(offset, limit);
    const rows = filtered.slice(w.offset, w.offset + w.limit);
    return mergePinnedPage(rows, pinned, offset, limit);
  }
  const filtered = Array.from({ length: 23 }, (_, i) => `f${i}`);

  it("pinned order first, then the filtered rows, every row exactly once over all pages", () => {
    const limit = 10;
    const combined = ["P", ...filtered];
    for (let p = 1; p <= 3; p++) {
      expect(page(filtered, "P", p, limit)).toEqual(combined.slice((p - 1) * limit, p * limit));
    }
  });

  it("no such order: the plain filtered pages", () => {
    const limit = 10;
    for (let p = 1; p <= 3; p++) {
      expect(page(filtered, null, p, limit)).toEqual(filtered.slice((p - 1) * limit, p * limit));
    }
  });

  it("the pinned order alone (filters hide every other match)", () => {
    expect(page([], "P", 1, 15)).toEqual(["P"]);
    expect(page([], null, 1, 15)).toEqual([]);
  });

  it("window: page 1 as is, later pages one row earlier and one row more", () => {
    expect(pinnedPageWindow(0, 15)).toEqual({ offset: 0, limit: 15 });
    expect(pinnedPageWindow(30, 15)).toEqual({ offset: 29, limit: 16 });
  });
});
