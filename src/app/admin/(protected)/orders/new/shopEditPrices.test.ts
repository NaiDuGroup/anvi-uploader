import { describe, expect, it } from "vitest";
import { shopPriceSignature, shopRowPriceStr, shopRowPrices } from "./shopEditPrices";

describe("shopRowPriceStr", () => {
  it("is a price per piece for paper / mug / notebook / pen rows, else the line total", () => {
    expect(shopRowPriceStr("mug", 320, 2)).toBe("160");
    expect(shopRowPriceStr("paper_print", 10, 3)).toBe("3.33");
    expect(shopRowPriceStr("flyer", 150, 50)).toBe("150");
    expect(shopRowPriceStr("large_format_print", 210.5, 1)).toBe("210.5");
    expect(shopRowPriceStr("mug", 100, 0)).toBeNull();
  });
});

describe("shopRowPrices", () => {
  const files = [
    { id: "f1", fileName: "a.jpg", fileUrl: "shop-orders/1-a.jpg" },
    { id: "f2", fileName: "b.jpg", fileUrl: "shop-orders/2-b.jpg" },
  ];

  it("gives a one-row line the buyer's line price", () => {
    const line = { productType: "mug", shopLineData: { total: 160, quantity: 1 }, files: [files[0]!] };
    expect(shopRowPrices(line, [{ slotId: "s1", fileId: "f1", copies: 1 }])).toEqual(new Map([["s1", { price: "160", total: 160 }]]));
  });

  it("keeps the exact line total when the per-piece price does not divide it", () => {
    const line = { productType: "mug", shopLineData: { total: 250, quantity: 3 }, files: [files[0]!] };
    expect(shopRowPrices(line, [{ slotId: "s1", fileId: "f1", copies: 3 }]).get("s1")).toEqual({ price: "83.33", total: 250 });
  });

  it("gives each row of a photo set its own file's price", () => {
    const line = {
      productType: "paper_print",
      shopLineData: {
        kind: "print",
        total: 23,
        printItems: [
          { total: 15, fileKey: "shop-orders/2-b.jpg", fileName: "b.jpg" },
          { total: 8, fileKey: "shop-orders/1-a.jpg", fileName: "a.jpg" },
        ],
      },
      files,
    };
    const rows = [
      { slotId: "s1", fileId: "f1", copies: 1 },
      { slotId: "s2", fileId: "f2", copies: 1 },
    ];
    expect(shopRowPrices(line, rows)).toEqual(
      new Map([
        ["s1", { price: "8", total: 8 }],
        ["s2", { price: "15", total: 15 }],
      ]),
    );
  });

  it("prices no row when a file of the set has no price, and nothing for a studio line", () => {
    const rows = [
      { slotId: "s1", fileId: "f1", copies: 1 },
      { slotId: "s2", fileId: "f2", copies: 1 },
    ];
    const partial = { productType: "paper_print", shopLineData: { total: 23, printItems: [{ total: 8, fileKey: "shop-orders/1-a.jpg" }] }, files };
    expect(shopRowPrices(partial, rows).size).toBe(0);
    expect(shopRowPrices({ productType: "mug", shopLineData: null, files }, rows.slice(0, 1)).size).toBe(0);
  });
});

describe("shopPriceSignature", () => {
  it("ignores artwork, layouts and the price, not the quantity or the item", () => {
    const row = { productType: "mug", copiesStr: "1", linePriceStr: "160", mugLayoutData: { a: 1 }, mugPick: { type: "catalog", productId: "m" } };
    const base = shopPriceSignature(row);
    expect(shopPriceSignature({ ...row, linePriceStr: "", mugLayoutData: { a: 2 } })).toBe(base);
    expect(shopPriceSignature({ ...row, copiesStr: "2" })).not.toBe(base);
    expect(shopPriceSignature({ ...row, mugPick: { type: "catalog", productId: "n" } })).not.toBe(base);
  });
});
