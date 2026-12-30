import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import {
  EMPTY_ORDER_EXTRA_FILTERS,
  countOrderExtraFilters,
  normalizeOrderExtraFilters,
  normalizeTypesParam,
  orderExtraFiltersFromParams,
  orderExtraFiltersKey,
} from "./orderExtraFilterParams";
import { orderExtraFilterSql, orderTypesFilterSql } from "./orderExtraFilterSql";
import { uvDtfNotebookLineSql } from "./notebook/uvDtfNotebookSql";

const USER = "03c5febd-e391-4fa7-a4d1-779e8e7359aa";
const OTHER = "556BA21E-BCB5-4E33-B37E-3717055EBC7E";
const flat = (s: string) => s.replace(/\s+/g, " ").trim();

describe("orderExtraFilterParams", () => {
  it("types: known values only, deduped, stable order", () => {
    expect(normalizeTypesParam("uv_dtf,mug,bogus,mug, paper_print")).toEqual(["paper_print", "mug", "uv_dtf"]);
    expect(normalizeTypesParam(["set_box", "uv_print"])).toEqual(["set_box", "uv_print"]);
    expect(normalizeTypesParam("")).toEqual([]);
  });

  it("params → filters, junk ignored", () => {
    const f = orderExtraFiltersFromParams(
      new URLSearchParams(`types=mixed,mug&urgent=yes&paid=paid&delivery=drone&sentBy=${OTHER}`),
    );
    expect(f).toEqual({ types: ["mug"], urgent: false, paid: "paid", delivery: "", lab: "", sentBy: OTHER.toLowerCase() });
    expect(orderExtraFiltersFromParams(new URLSearchParams("urgent=true&sentBy=mine")).urgent).toBe(true);
    expect(orderExtraFiltersFromParams(new URLSearchParams("sentBy=root")).sentBy).toBe("");
  });

  it("saved JSON is normalised; garbage → empty", () => {
    expect(normalizeOrderExtraFilters(null)).toEqual(EMPTY_ORDER_EXTRA_FILTERS);
    expect(normalizeOrderExtraFilters("x")).toEqual(EMPTY_ORDER_EXTRA_FILTERS);
    expect(normalizeOrderExtraFilters({ types: ["mug", 5], urgent: true, paid: "x", delivery: "pickup" })).toEqual({
      types: ["mug"],
      urgent: true,
      paid: "",
      delivery: "pickup",
      lab: "",
      sentBy: "",
    });
  });

  it("count + key", () => {
    expect(countOrderExtraFilters(EMPTY_ORDER_EXTRA_FILTERS)).toBe(0);
    const f = { types: ["mug" as const, "pen" as const], urgent: true, paid: "unpaid" as const, delivery: "" as const, lab: "" as const, sentBy: "mine" };
    expect(countOrderExtraFilters(f)).toBe(4);
    expect(orderExtraFiltersKey(f)).not.toBe(orderExtraFiltersKey(EMPTY_ORDER_EXTRA_FILTERS));
  });
});

describe("orderExtraFilterSql", () => {
  it("nothing picked → empty SQL (default list query unchanged)", () => {
    const sql = orderExtraFilterSql(USER, EMPTY_ORDER_EXTRA_FILTERS);
    expect(sql.text).toBe("");
    expect(sql.values).toEqual([]);
  });

  it("can be glued after another fragment (`…${needsProcurementFilter}${extraFilter}`)", () => {
    const one = orderExtraFilterSql(USER, { ...EMPTY_ORDER_EXTRA_FILTERS, paid: "paid" });
    const two = orderExtraFilterSql(USER, { ...EMPTY_ORDER_EXTRA_FILTERS, urgent: true, paid: "paid" });
    const before = Prisma.sql`AND needs_procurement = true`;
    expect(Prisma.sql`${before}${one}`.sql).toBe("AND needs_procurement = true AND is_paid = true");
    expect(Prisma.sql`${before}${two}`.sql).toBe("AND needs_procurement = true AND is_prio = true AND is_paid = true");
  });

  it("plain types → one EXISTS over the lines", () => {
    const sql = orderTypesFilterSql(["mug", "notebook"]);
    expect(flat(sql.text)).toBe(
      "AND EXISTS (SELECT 1 FROM order_lines ol WHERE ol.order_id = orders.id AND (ol.product_type = ANY($1)))",
    );
    expect(sql.values).toEqual([["mug", "notebook"]]);
  });

  it("UV without UV-DTF, UV-DTF alone, and both", () => {
    const uv = flat(orderTypesFilterSql(["uv_print"]).text);
    expect(uv).toContain("ol.product_type = 'uv_print' AND NOT (COALESCE(ol.uv_line_data->>'technique', '') = 'transfer'");
    const dtf = flat(orderTypesFilterSql(["uv_dtf"]).text);
    expect(dtf).toContain("ol.product_type = 'uv_print' AND (COALESCE(ol.uv_line_data->>'technique', '') = 'transfer' OR COALESCE(ol.uv_line_data->>'source', '') = 'stickers')");
    const both = orderTypesFilterSql(["uv_print", "uv_dtf", "mug"]);
    expect(flat(both.text)).not.toContain("uv_line_data");
    expect(both.values).toEqual([["mug", "uv_print"]]);
    const mixed = orderTypesFilterSql(["mug", "uv_dtf"]);
    expect(flat(mixed.text)).toContain("(ol.product_type = ANY($1) OR (ol.product_type = 'uv_print' AND (");
  });

  it("UV-DTF also finds notebooks printed as UV-DTF; «Блокнот» still finds them", () => {
    const nb = "(ol.product_type = 'notebook' AND COALESCE(ol.notebook_product_snapshot->>'uvDtf', '') = 'true')";
    expect(flat(orderTypesFilterSql(["uv_dtf"]).text)).toContain(`OR ${nb}`);
    expect(flat(orderTypesFilterSql(["uv_print", "uv_dtf"]).text)).toContain(`ol.product_type = ANY($1) OR ${nb}`);
    // Direct UV alone and «Блокнот» alone do not add the notebook check (plain notebook type covers it).
    expect(flat(orderTypesFilterSql(["uv_print"]).text)).not.toContain("notebook_product_snapshot");
    const notebook = orderTypesFilterSql(["notebook"]);
    expect(flat(notebook.text)).not.toContain("notebook_product_snapshot");
    expect(notebook.values).toEqual([["notebook"]]);
  });

  it("urgent / paid / delivery / sentBy", () => {
    const sql = orderExtraFilterSql(USER, {
      types: [],
      urgent: true,
      paid: "unpaid",
      delivery: "courier_chisinau",
      lab: "",
      sentBy: "mine",
    });
    expect(flat(sql.text)).toBe("AND is_prio = true AND is_paid = false AND delivery_method = $1 AND sent_to_workshop_by = $2");
    expect(sql.values).toEqual(["courier_chisinau", USER]);
    const pickup = orderExtraFilterSql(USER, { ...EMPTY_ORDER_EXTRA_FILTERS, paid: "paid", delivery: "pickup", lab: "", sentBy: OTHER.toLowerCase() });
    expect(flat(pickup.text)).toBe(
      "AND is_paid = true AND (delivery_method IS NULL OR delivery_method NOT IN ('courier_chisinau', 'courier_moldova')) AND sent_to_workshop_by = $1",
    );
    expect(pickup.values).toEqual([OTHER.toLowerCase()]);
  });
});

describe("uvDtfNotebookLineSql", () => {
  it("uses the given alias and refuses unsafe ones", () => {
    expect(flat(uvDtfNotebookLineSql("nl").text)).toBe(
      "(nl.product_type = 'notebook' AND COALESCE(nl.notebook_product_snapshot->>'uvDtf', '') = 'true')",
    );
    expect(() => uvDtfNotebookLineSql("x; drop")).toThrow();
  });
});
