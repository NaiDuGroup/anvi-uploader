import { describe, expect, it } from "vitest";
import { stockItemPhotoKeys } from "@/lib/stock/stockItemPhotoKeys";
import {
  stockColourGroupKey,
  stockColourSiblings,
  stockModelCode,
  stockViewPhotos,
  wrapPhotoIndex,
} from "./stockItemView";

describe("stockItemPhotoKeys", () => {
  it("lists the variant photo, the item photo, then the gallery, each once", () => {
    expect(
      stockItemPhotoKeys({
        variantImage: " catalog/v.jpg ",
        itemImage: "catalog/i.jpg",
        gallery: ["catalog/g1.jpg", "catalog/i.jpg", "", null, "catalog/v.jpg", "catalog/g2.jpg"],
      }),
    ).toEqual(["catalog/v.jpg", "catalog/i.jpg", "catalog/g1.jpg", "catalog/g2.jpg"]);
  });

  it("is empty without photos", () => {
    expect(stockItemPhotoKeys({})).toEqual([]);
    expect(stockItemPhotoKeys({ variantImage: null, itemImage: "  ", gallery: null })).toEqual([]);
  });
});

describe("stockViewPhotos", () => {
  it("starts with the card photo and drops repeats and blanks", () => {
    expect(stockViewPhotos("https://cdn/a.jpg", ["https://cdn/a.jpg", "https://cdn/b.jpg", "", null, "https://cdn/b.jpg"])).toEqual([
      "https://cdn/a.jpg",
      "https://cdn/b.jpg",
    ]);
  });

  it("works before the extra photos load and without a card photo", () => {
    expect(stockViewPhotos("https://cdn/a.jpg", [])).toEqual(["https://cdn/a.jpg"]);
    expect(stockViewPhotos(null, ["https://cdn/b.jpg"])).toEqual(["https://cdn/b.jpg"]);
    expect(stockViewPhotos(null, [])).toEqual([]);
  });
});

describe("wrapPhotoIndex", () => {
  it("wraps at both ends", () => {
    expect(wrapPhotoIndex(0, -1, 3)).toBe(2);
    expect(wrapPhotoIndex(2, 1, 3)).toBe(0);
    expect(wrapPhotoIndex(1, 1, 3)).toBe(2);
    expect(wrapPhotoIndex(0, 1, 0)).toBe(0);
  });
});

describe("colour siblings", () => {
  const nb = (id: string, sku: string, categoryCode = "notebooks", itemId = `it-${id}`) => ({ id, sku, categoryCode, itemId });

  it("reads the supplier model code", () => {
    expect(stockModelCode("NB8051S102")).toBe("NB8051");
    expect(stockModelCode("po6632-01")).toBe("PO6632");
    expect(stockModelCode("CAG-320")).toBeNull();
    expect(stockModelCode("S3-CBL-A5")).toBeNull();
    expect(stockModelCode(null)).toBeNull();
  });

  it("groups colours of one model (each its own stock item) in list order", () => {
    const list = [
      nb("a", "NB8051S102"),
      nb("b", "NB8071S102"),
      nb("c", "NB8051S131"),
      nb("d", "NB8051S105"),
      // Same model code in another category is another product.
      nb("e", "NB8051S160", "bags"),
    ];
    expect(stockColourSiblings(list[2]!, list).map((i) => i.id)).toEqual(["a", "c", "d"]);
    expect(stockColourSiblings(list[1]!, list)).toEqual([]);
  });

  it("groups variants of one stock item when the SKU has no model code", () => {
    const list = [nb("a", "QA-FIX-A", "keychains", "qa"), nb("b", "QA-FIX-B", "keychains", "qa"), nb("c", "CAG-320", "mugs", "mug")];
    expect(stockColourSiblings(list[0]!, list).map((i) => i.id)).toEqual(["a", "b"]);
    expect(stockColourSiblings(list[2]!, list)).toEqual([]);
  });

  it("uses the item SKU of a garment (its card SKU lists sizes)", () => {
    const white = { id: "i1:white", sku: "M · L · XL", itemSku: "PO6632-01", categoryCode: "apparel", itemId: "i1" };
    const black = { id: "i2:black", sku: "M · L", itemSku: "PO6632-02", categoryCode: "apparel", itemId: "i2" };
    expect(stockColourGroupKey(white)).toBe("model:apparel:PO6632");
    expect(stockColourSiblings(white, [white, black]).map((i) => i.id)).toEqual(["i1:white", "i2:black"]);
  });

  it("has no group without a model code or an item id", () => {
    expect(stockColourGroupKey({ id: "x", sku: "CAG-320", categoryCode: "mugs" })).toBeNull();
  });
});
