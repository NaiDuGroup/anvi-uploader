import { describe, expect, it } from "vitest";
import { EMPTY_ORDER_EXTRA_FILTERS } from "./orderExtraFilterParams";
import {
  DEFAULT_ORDERS_URL_FILTERS,
  ordersFiltersFromUrl,
  ordersFiltersToQuery,
} from "./ordersFilterUrl";

const UID = "556ba21e-bcb5-4e33-b37e-3717055ebc7e";

describe("ordersFiltersFromUrl", () => {
  it("search only (?q= / ?search=) keeps the saved filters", () => {
    expect(ordersFiltersFromUrl(new URLSearchParams("q=10389"))).toEqual({ search: "10389", filters: null });
    expect(ordersFiltersFromUrl(new URLSearchParams("search=77"))).toEqual({ search: "77", filters: null });
    expect(ordersFiltersFromUrl(new URLSearchParams(""))).toEqual({ search: null, filters: null });
  });

  it("any filter key → the URL defines every filter", () => {
    const r = ordersFiltersFromUrl(
      new URLSearchParams(`status=NEW,BOGUS,NEW,DELIVERED&from=2026-12-01&to=junk&createdBy=${UID}&client=dealers&needsLayout=1`),
    );
    expect(r.search).toBeNull();
    expect(r.filters).toEqual({
      statuses: ["NEW", "DELIVERED"],
      dateFrom: "2026-12-01",
      dateTo: "",
      createdBy: UID,
      client: "dealers",
      hideDelivered: false,
      needsProcurementOnly: false,
      needsLayoutOnly: true,
      noPriceOnly: false,
      extra: EMPTY_ORDER_EXTRA_FILTERS,
    });
  });

  it("«Ещё фильтры» alone define the filters; junk values are dropped", () => {
    const r = ordersFiltersFromUrl(
      new URLSearchParams(`types=uv_dtf,bogus,mug,mug&urgent=1&paid=maybe&delivery=courier_moldova&sentBy=${UID.toUpperCase()}`),
    );
    expect(r.filters?.statuses).toEqual([]);
    expect(r.filters?.extra).toEqual({
      types: ["mug", "uv_dtf"],
      urgent: true,
      paid: "",
      delivery: "courier_moldova",
      lab: "",
      sentBy: UID,
    });
  });

  it("«Без цены» round-trips as noPrice=1", () => {
    expect(ordersFiltersFromUrl(new URLSearchParams("noPrice=1")).filters?.noPriceOnly).toBe(true);
    expect(ordersFiltersToQuery({ ...DEFAULT_ORDERS_URL_FILTERS, noPriceOnly: true }, "")).toBe("noPrice=1");
  });

  it("drops invalid createdBy / client values", () => {
    const r = ordersFiltersFromUrl(new URLSearchParams("createdBy=root&client=1"));
    expect(r.filters?.createdBy).toBe("");
    expect(r.filters?.client).toBe("");
  });
});

describe("ordersFiltersToQuery", () => {
  it("defaults → no filter keys; unrelated keys survive", () => {
    expect(ordersFiltersToQuery(DEFAULT_ORDERS_URL_FILTERS, "status=NEW&x=1&search=5")).toBe("x=1");
  });

  it("round-trips", () => {
    const filters = {
      ...DEFAULT_ORDERS_URL_FILTERS,
      search: "069",
      statuses: ["NEW" as const, "IN_PROGRESS" as const],
      dateFrom: "2026-11-01",
      createdBy: "dealers",
      client: UID,
      hideDelivered: true,
      needsProcurementOnly: true,
      extra: { types: ["paper_print" as const, "uv_print" as const], urgent: true, paid: "unpaid" as const, delivery: "pickup" as const, lab: "" as const, sentBy: "mine" },
    };
    const q = ordersFiltersToQuery(filters, "");
    expect(q).toContain("status=NEW,IN_PROGRESS");
    expect(q).toContain("types=paper_print,uv_print&urgent=1&paid=unpaid&delivery=pickup&sentBy=mine");
    const back = ordersFiltersFromUrl(new URLSearchParams(q));
    expect({ search: back.search, ...back.filters }).toEqual(filters);
  });
});
