import { describe, expect, it } from "vitest";
import { catalogStockItemIds, firstReceivedAtByItem, withFirstReceivedAt, type PrintCatalogs } from "./firstReceivedAt";

describe("firstReceivedAtByItem", () => {
  it("uses the first receipt, else the card date, and skips items without either", () => {
    const map = firstReceivedAtByItem([
      { itemId: "a", receivedAt: new Date("2026-11-17T00:00:00Z"), createdAt: new Date("2026-10-28T10:00:00Z") },
      { itemId: "b", receivedAt: null, createdAt: new Date("2026-12-01T12:00:00Z") },
      { itemId: "c", receivedAt: null, createdAt: null },
    ]);
    expect(Object.fromEntries(map)).toEqual({
      a: "2026-11-17T00:00:00.000Z",
      b: "2026-12-01T12:00:00.000Z",
    });
  });
});

describe("withFirstReceivedAt", () => {
  const catalogs = {
    uvCatalog: { items: [{ id: "v1", itemId: "i1" }], settings: {}, inkCosts: {} },
    sublimationCatalog: { items: [{ id: "v2", itemId: "i2" }], settings: {}, consumableCosts: {} },
    dtfCatalog: { garments: [{ id: "i3:white", stockItemId: "i3" }], presets: [], settings: {}, unitCosts: {} },
  } as unknown as PrintCatalogs;

  it("lists every stock item once", () => {
    expect(catalogStockItemIds(catalogs)).toEqual(["i1", "i2", "i3"]);
  });

  it("puts the date on UV / sublimation items and DTF garments, null when unknown", () => {
    const out = withFirstReceivedAt(catalogs, new Map([["i1", "2026-12-20T00:00:00.000Z"], ["i3", "2026-11-01T00:00:00.000Z"]]));
    expect(out.uvCatalog.items[0]!.firstReceivedAt).toBe("2026-12-20T00:00:00.000Z");
    expect(out.sublimationCatalog.items[0]!.firstReceivedAt).toBeNull();
    expect(out.dtfCatalog.garments[0]!.firstReceivedAt).toBe("2026-11-01T00:00:00.000Z");
    expect(catalogs.uvCatalog.items[0]!.firstReceivedAt).toBeUndefined();
  });
});
