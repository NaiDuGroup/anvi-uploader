import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import {
  fillStockLinePhotoKeys,
  pickStockLinePhotoKey,
  stockLineItemRef,
  stockLinePhotoKeyOf,
  type StockPhotoItemRow,
  type StockPhotoVariantRow,
} from "./stockLinePhoto";
import { toSublimationPublicSummary } from "@/lib/sublimation/sublimationPublicSummary";
import { toUvPublicSummary } from "@/lib/uv/uvPublicSummary";
import { toCabinetOrderLineView } from "@/lib/cabinetOrderLineView";

const names = { ro: "Cana", ru: "Кувшин", en: "Jug" };

function sublimationLine(item: { variantId: string; itemId: string; sku: string } | null) {
  return {
    productType: "sublimation_print",
    sublimationLineData: {
      version: 1,
      ...(item
        ? {
            source: "stock",
            item: { ...item, categoryCode: "jugs", name: "Кувшин ADAYA", names, categoryNames: names, variantLabel: null, colorHex: null },
          }
        : { source: "client", item: null, clientItem: { description: "коврик", notes: null, widthCm: 20, heightCm: 30 } }),
      quantity: 2,
      consumption: {},
      pricing: {},
      costs: {},
    },
  };
}

function uvLine(item: { variantId: string; itemId: string; sku: string } | null) {
  return {
    productType: "uv_print",
    uvLineData: {
      version: 1,
      source: item ? "stock" : "client",
      item: item
        ? { ...item, categoryCode: "thermoses", name: "Термос", names, categoryNames: names, variantLabel: "белый", colorHex: "#ffffff" }
        : null,
      clientItem: item ? null : { description: "бутылка", notes: null },
      quantity: 1,
      zones: [],
      consumption: {},
      pricing: {},
      costs: {},
    },
  };
}

const JUG = { variantId: "v-jug", itemId: "i-jug", sku: "JR3986S100" };
const THERMOS = { variantId: "v-th", itemId: "i-th", sku: "VALRIDI-W" };

describe("stockLineItemRef", () => {
  it("reads the stock item of sublimation and UV lines only", () => {
    expect(stockLineItemRef(sublimationLine(JUG))).toEqual(JUG);
    expect(stockLineItemRef(uvLine(THERMOS))).toEqual(THERMOS);
    expect(stockLineItemRef(sublimationLine(null))).toBeNull();
    expect(stockLineItemRef(uvLine(null))).toBeNull();
    expect(stockLineItemRef({ productType: "mug", uvLineData: uvLine(THERMOS).uvLineData })).toBeNull();
    expect(stockLineItemRef({ productType: "uv_print", uvLineData: { x: 1 } })).toBeNull();
  });
});

describe("pickStockLinePhotoKey", () => {
  const variants: StockPhotoVariantRow[] = [
    { id: "v-jug", sku: "JR3986S100", imageUrl: null, item: { imageUrl: "catalog/stock/jug.jpg" } },
    { id: "v-th", sku: "VALRIDI-W", imageUrl: "catalog/stock/thermos-white.jpg", item: { imageUrl: "catalog/stock/thermos.jpg" } },
  ];
  const items: StockPhotoItemRow[] = [{ id: "i-old", sku: "OLD-1", imageUrl: "catalog/stock/old.jpg" }];

  it("prefers the variant photo, then the item photo", () => {
    expect(pickStockLinePhotoKey(THERMOS, variants, items)).toBe("catalog/stock/thermos-white.jpg");
    expect(pickStockLinePhotoKey(JUG, variants, items)).toBe("catalog/stock/jug.jpg");
  });

  it("falls back to the SKU when the ids are gone (re-created card), then to the item", () => {
    expect(pickStockLinePhotoKey({ variantId: "gone", itemId: null, sku: "JR3986S100" }, variants, items)).toBe(
      "catalog/stock/jug.jpg",
    );
    expect(pickStockLinePhotoKey({ variantId: "gone", itemId: "i-old", sku: null }, variants, items)).toBe(
      "catalog/stock/old.jpg",
    );
    expect(pickStockLinePhotoKey({ variantId: null, itemId: null, sku: "OLD-1" }, variants, items)).toBe(
      "catalog/stock/old.jpg",
    );
  });

  it("null when nothing has a photo", () => {
    expect(pickStockLinePhotoKey({ variantId: "x", itemId: "y", sku: "z" }, variants, items)).toBeNull();
    expect(
      pickStockLinePhotoKey(JUG, [{ id: "v-jug", sku: "JR3986S100", imageUrl: "", item: { imageUrl: null } }], []),
    ).toBeNull();
  });
});

describe("fillStockLinePhotoKeys", () => {
  function db() {
    const stockVariant = {
      findMany: vi.fn(async () => [
        { id: "v-jug", sku: "JR3986S100", imageUrl: null, item: { imageUrl: "catalog/stock/jug.jpg" } },
      ]),
    };
    const stockItem = { findMany: vi.fn(async () => []) };
    return { stockVariant, stockItem, client: { stockVariant, stockItem } as unknown as PrismaClient };
  }

  it("writes the key on stock lines with one query per table", async () => {
    const { stockVariant, stockItem, client } = db();
    const lines = [sublimationLine(JUG), uvLine(THERMOS), uvLine(null), { productType: "mug" }];
    await fillStockLinePhotoKeys(client, lines);
    expect(stockVariant.findMany).toHaveBeenCalledTimes(1);
    expect(stockItem.findMany).toHaveBeenCalledTimes(1);
    expect(stockVariant.findMany.mock.calls[0]).toEqual([
      expect.objectContaining({
        where: { OR: [{ id: { in: ["v-jug", "v-th"] } }, { sku: { in: ["JR3986S100", "VALRIDI-W"] } }] },
      }),
    ]);
    expect(stockLinePhotoKeyOf(lines[0])).toBe("catalog/stock/jug.jpg");
    expect(lines[1]).toHaveProperty("stockItemPhotoKey", null);
    expect(lines[2]).not.toHaveProperty("stockItemPhotoKey");
    expect(lines[3]).not.toHaveProperty("stockItemPhotoKey");
  });

  it("no query when no line prints on a stock item", async () => {
    const { stockVariant, stockItem, client } = db();
    await fillStockLinePhotoKeys(client, [uvLine(null), sublimationLine(null)]);
    expect(stockVariant.findMany).not.toHaveBeenCalled();
    expect(stockItem.findMany).not.toHaveBeenCalled();
  });
});

describe("summaries carry the photo key", () => {
  it("staff and customer summaries of stock lines; never on client items", () => {
    expect(toSublimationPublicSummary(sublimationLine(JUG).sublimationLineData, { production: true, photoKey: "k.jpg" }))
      .toMatchObject({ sku: "JR3986S100", photoKey: "k.jpg" });
    expect(toSublimationPublicSummary(sublimationLine(null).sublimationLineData, { photoKey: "k.jpg" })).not.toHaveProperty(
      "photoKey",
    );
    expect(toUvPublicSummary(uvLine(THERMOS).uvLineData, { production: true, photoKey: "t.jpg" })).toMatchObject({
      sku: "VALRIDI-W",
      photoKey: "t.jpg",
    });
    expect(toUvPublicSummary(uvLine(null).uvLineData, { photoKey: "t.jpg" })).not.toHaveProperty("photoKey");
  });

  it("cabinet view: photo yes, SKU no", () => {
    const base = {
      id: "l1",
      mugProductSnapshot: null,
      notebookProductSnapshot: null,
      penProductSnapshot: null,
      largeFormatLineData: null,
      businessCardLineData: null,
      dtfLineData: null,
      sublimationLineData: null,
      stockItemPhotoKey: "catalog/stock/thermos-white.jpg",
    };
    const view = toCabinetOrderLineView({ ...base, ...uvLine(THERMOS) });
    expect(view.uvSummary).toMatchObject({ photoKey: "catalog/stock/thermos-white.jpg" });
    expect(view.uvSummary).not.toHaveProperty("sku");
    const subl = toCabinetOrderLineView({ ...base, uvLineData: null, ...sublimationLine(JUG) });
    expect(subl.sublimationSummary).toMatchObject({ photoKey: "catalog/stock/thermos-white.jpg" });
    expect(subl.sublimationSummary).not.toHaveProperty("sku");
  });
});
