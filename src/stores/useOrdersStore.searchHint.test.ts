import { afterEach, describe, expect, it, vi } from "vitest";
import { EMPTY_ORDER_EXTRA_FILTERS } from "@/lib/orderExtraFilterParams";
import type { OrderStatus } from "@/lib/validations";
import { searchHiddenCountQuery, useOrdersStore } from "./useOrdersStore";
import { ru } from "@/lib/i18n/ru";
import { ro } from "@/lib/i18n/ro";
import { en } from "@/lib/i18n/en";

const NONE = {
  search: "",
  createdBy: "",
  client: "",
  hideDelivered: false,
  needsProcurementOnly: false,
  needsLayoutOnly: false,
  noPriceOnly: false,
  statuses: [] as OrderStatus[],
  dateFrom: "",
  dateTo: "",
  extra: EMPTY_ORDER_EXTRA_FILTERS,
};

describe("searchHiddenCountQuery", () => {
  it("null without a search or without a filter (no request)", () => {
    expect(searchHiddenCountQuery(NONE)).toBeNull();
    expect(searchHiddenCountQuery({ ...NONE, search: "  " , createdBy: "mine" })).toBeNull();
    expect(searchHiddenCountQuery({ ...NONE, search: "69000101" })).toBeNull();
  });

  it("search + every active filter, same keys as /api/orders", () => {
    const q = searchHiddenCountQuery({
      ...NONE,
      search: " 69000101 ",
      createdBy: "mine",
      client: "dealers",
      hideDelivered: true,
      statuses: ["NEW", "IN_PROGRESS"],
      dateFrom: "2026-12-01",
      extra: { ...EMPTY_ORDER_EXTRA_FILTERS, paid: "unpaid", types: ["mug"] },
    });
    const p = new URLSearchParams(q ?? "");
    expect(p.get("search")).toBe("69000101");
    expect(p.get("createdBy")).toBe("mine");
    expect(p.get("client")).toBe("dealers");
    expect(p.get("hideDelivered")).toBe("true");
    expect(p.get("statuses")).toBe("NEW,IN_PROGRESS");
    expect(p.get("dateFrom")).toBe("2026-12-01");
    expect(p.get("paid")).toBe("unpaid");
    expect(p.get("types")).toBe("mug");
  });

  it("one boolean filter is enough", () => {
    expect(searchHiddenCountQuery({ ...NONE, search: "a", needsLayoutOnly: true })).toBe("search=a&needsLayout=true");
    expect(searchHiddenCountQuery({ ...NONE, search: "a", noPriceOnly: true })).toBe("search=a&noPrice=true");
  });
});

describe("hint texts", () => {
  it("Russian plurals", () => {
    const f = ru.admin.searchHiddenByFilters;
    expect(f(1)).toBe("Ещё 1 заказ по этому поиску скрыт фильтрами");
    expect(f(3)).toBe("Ещё 3 заказа по этому поиску скрыты фильтрами");
    expect(f(5)).toBe("Ещё 5 заказов по этому поиску скрыты фильтрами");
    expect(f(11)).toBe("Ещё 11 заказов по этому поиску скрыты фильтрами");
    expect(f(21)).toBe("Ещё 21 заказ по этому поиску скрыт фильтрами");
    expect(f(22)).toBe("Ещё 22 заказа по этому поиску скрыты фильтрами");
    expect(f(112)).toBe("Ещё 112 заказов по этому поиску скрыты фильтрами");
  });
  it("Romanian and English plurals", () => {
    expect(ro.admin.searchHiddenByFilters(1)).toBe("Încă 1 comandă pentru această căutare este ascunsă de filtre");
    expect(ro.admin.searchHiddenByFilters(3)).toBe("Încă 3 comenzi pentru această căutare sunt ascunse de filtre");
    expect(ro.admin.searchHiddenByFilters(20)).toBe("Încă 20 de comenzi pentru această căutare sunt ascunse de filtre");
    expect(en.admin.searchHiddenByFilters(1)).toBe("1 more order for this search is hidden by filters");
    expect(en.admin.searchHiddenByFilters(4)).toBe("4 more orders for this search are hidden by filters");
  });
  it("pinned note names the order", () => {
    expect(ru.admin.searchPinnedNote(10389)).toBe("Заказ #10389 найден по номеру — фильтры к нему не применяются");
    expect(ro.admin.searchPinnedNote(10389)).toContain("#10389");
    expect(en.admin.searchPinnedNote(10389)).toContain("#10389");
  });
});

describe("refreshSearchHiddenCount", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    useOrdersStore.setState({ ...NONE, hiddenByFilters: 0, hiddenByFiltersQuery: null });
  });
  const json = (body: unknown) =>
    new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

  it("asks once per search + filters, not again for the same ones", async () => {
    const fetchMock = vi.fn(async () => json({ hiddenByFilters: 4 }));
    vi.stubGlobal("fetch", fetchMock);
    useOrdersStore.setState({ ...NONE, search: "9123456", createdBy: "mine" });
    await useOrdersStore.getState().refreshSearchHiddenCount();
    expect(useOrdersStore.getState().hiddenByFilters).toBe(4);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0 as never])).toBe(
      "/api/orders/search-hidden-count?search=9123456&createdBy=mine",
    );
    await useOrdersStore.getState().refreshSearchHiddenCount();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("no request and 0 without filters; an answer for older filters is dropped", async () => {
    let release!: (r: Response) => void;
    const fetchMock = vi.fn(() => new Promise<Response>((r) => (release = r)));
    vi.stubGlobal("fetch", fetchMock);
    useOrdersStore.setState({ ...NONE, search: "9123456", createdBy: "mine" });
    const pending = useOrdersStore.getState().refreshSearchHiddenCount();
    // «показать»: the filters are cleared before the count arrives.
    useOrdersStore.setState({ createdBy: "" });
    await useOrdersStore.getState().refreshSearchHiddenCount();
    release(json({ hiddenByFilters: 4 }));
    await pending;
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(useOrdersStore.getState().hiddenByFilters).toBe(0);
    expect(useOrdersStore.getState().hiddenByFiltersQuery).toBeNull();
  });
});
