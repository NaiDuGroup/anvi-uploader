import { afterEach, describe, expect, it, vi } from "vitest";
import { useOrdersStore, workshopSidebarQuery } from "./useOrdersStore";
import { EMPTY_ORDER_EXTRA_FILTERS } from "@/lib/orderExtraFilterParams";

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function sidebarResponse(ids: string[]): Response {
  return new Response(JSON.stringify({ workshopOrders: ids.map((id) => ({ id, status: "SENT_TO_WORKSHOP" })) }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

describe("fetchWorkshopSidebar", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    useOrdersStore.setState({ createdBy: "", workshopOrders: [], includeWorkshopOrders: true });
  });

  it("builds the sidebar query from the filters", () => {
    expect(
      workshopSidebarQuery({
        search: "",
        createdBy: "dealers",
        client: "",
        needsProcurementOnly: false,
        statuses: ["NEW"],
        dateFrom: "",
        dateTo: "",
        extra: EMPTY_ORDER_EXTRA_FILTERS,
      }),
    ).toBe("createdBy=dealers&statuses=NEW");
  });

  it("puts «Ещё фильтры» into the sidebar query", () => {
    expect(
      workshopSidebarQuery({
        search: "",
        createdBy: "",
        client: "",
        needsProcurementOnly: false,
        statuses: [],
        dateFrom: "",
        dateTo: "",
        extra: { types: ["mug", "uv_dtf"], urgent: true, paid: "unpaid", delivery: "pickup", lab: "", sentBy: "mine" },
      }),
    ).toBe("types=mug%2Cuv_dtf&urgent=1&paid=unpaid&delivery=pickup&sentBy=mine");
  });

  it("drops an older answer that arrives after the filters changed", async () => {
    const slow = deferred<Response>();
    const fast = deferred<Response>();
    const fetchMock = vi.fn((url: string) => (url.includes("createdBy=dealers") ? fast.promise : slow.promise));
    vi.stubGlobal("fetch", fetchMock);

    useOrdersStore.setState({ createdBy: "", includeWorkshopOrders: true, workshopOrders: [] });
    const first = useOrdersStore.getState().fetchWorkshopSidebar(); // «Все» — slow
    useOrdersStore.setState({ createdBy: "dealers" });
    const second = useOrdersStore.getState().fetchWorkshopSidebar(); // «Дилеры» — fast

    fast.resolve(sidebarResponse(["d1"]));
    await second;
    slow.resolve(sidebarResponse(["a1", "a2", "a3"]));
    await first;
    // startTransition outside React applies synchronously; give microtasks a tick anyway.
    await Promise.resolve();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(useOrdersStore.getState().workshopOrders.map((o) => o.id)).toEqual(["d1"]);
  });

  it("shares one request when the same filters ask again while it is in flight", async () => {
    const answer = deferred<Response>();
    const fetchMock = vi.fn<(url: string) => Promise<Response>>(() => answer.promise);
    vi.stubGlobal("fetch", fetchMock);

    useOrdersStore.setState({ createdBy: "dealers", includeWorkshopOrders: true, workshopOrders: [] });
    const first = useOrdersStore.getState().fetchWorkshopSidebar();
    const second = useOrdersStore.getState().fetchWorkshopSidebar();
    answer.resolve(sidebarResponse(["d1"]));
    expect(await first).toBe(true);
    expect(await second).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(useOrdersStore.getState().workshopOrders.map((o) => o.id)).toEqual(["d1"]);

    // Done → the next call (30 s poll) asks the server again.
    fetchMock.mockImplementation(() => Promise.resolve(sidebarResponse(["d1", "d2"])));
    await useOrdersStore.getState().fetchWorkshopSidebar();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(useOrdersStore.getState().workshopOrders.map((o) => o.id)).toEqual(["d1", "d2"]);
  });
});
