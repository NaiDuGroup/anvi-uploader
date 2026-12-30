import { describe, expect, it } from "vitest";
import type { DtfGarmentJson } from "@/lib/dtf/dtfDto";
import { PEN, uuid } from "@/lib/uv/uvTestFixtures";
import type { UvStockItemJson } from "@/lib/uv/dto";
import { stockPickerPrice } from "@/app/admin/_components/uv/StockItemPickerModal";
import {
  buildStockMenuEntries,
  bulkPickTargetIds,
  rowMenuState,
  stockEntryLineId,
  stockEntryMethodKey,
  stockMenuCategories,
} from "./stockMenu";

const names = (ru: string) => ({ ro: ru, ru, en: ru });

const UV_MUG: UvStockItemJson = {
  ...PEN,
  id: uuid(20),
  itemId: uuid(21),
  categoryCode: "mugs",
  categoryNames: names("Кружки"),
  itemNames: names("Кружка AKEBIA"),
  imageUrl: "/akebia.png",
};
const SUBL_MUG: UvStockItemJson = { ...UV_MUG, id: uuid(30), itemId: uuid(31), itemNames: names("Кружка белая"), imageUrl: null };
const PILLOW: UvStockItemJson = { ...UV_MUG, id: uuid(40), categoryCode: "pillows", categoryNames: names("Подушки") };
const TEE: DtfGarmentJson = {
  id: `${uuid(50)}:black`,
  stockItemId: uuid(50),
  categoryCode: "tshirts",
  categoryNames: names("Одежда"),
  itemNames: names("Футболка"),
  kind: "tshirt",
  name: "Футболка",
  colorName: "black",
  colorHex: "#000000",
  imageUrl: "/tee.png",
  variants: [
    { id: uuid(51), size: "M", sortOrder: 0, stockQuantity: 3, unitCostMdl: 50, priceTiers: [{ minQty: 1, priceMdl: 150 }] },
    { id: uuid(52), size: "L", sortOrder: 1, stockQuantity: 2, unitCostMdl: 50, priceTiers: [{ minQty: 1, priceMdl: 160 }] },
  ],
};

describe("stock menu", () => {
  const entries = buildStockMenuEntries({ uv: [PEN, UV_MUG], sublimation: [SUBL_MUG, PILLOW], dtf: [TEE] });

  it("keeps one category together across print methods and tags each item with its method", () => {
    expect(entries.map((e) => [e.categoryCode, e.methods])).toEqual([
      ["mugs", ["sublimation_print"]],
      ["mugs", ["uv_print"]],
      ["pillows", ["sublimation_print"]],
      ["pens", ["uv_print"]],
      ["tshirts", ["dtf_apparel"]],
    ]);
    const tee = entries.find((e) => e.id === TEE.id)!;
    expect(tee).toMatchObject({ stockQuantity: 5, sku: "M · L", variantLabel: "black", priceTiers: [{ minQty: 1, priceMdl: 150 }] });
  });

  it("a mug printed by sublimation carries its print size to the picker", () => {
    const area = { widthCm: 21, heightCm: 9.6 };
    const [mug, bottle] = buildStockMenuEntries({
      uv: [],
      sublimation: [{ ...SUBL_MUG, printArea: area }, { ...PEN, categoryCode: "bottles", printArea: area }],
      dtf: [],
    });
    expect([mug!.printArea, bottle!.printArea]).toEqual([area, null]);
  });

  it("lists categories with counts and the first photo", () => {
    expect(stockMenuCategories(entries).map((c) => [c.code, c.count, c.imageUrl])).toEqual([
      ["mugs", 2, "/akebia.png"],
      ["pillows", 1, "/akebia.png"],
      ["pens", 1, null],
      ["tshirts", 1, "/tee.png"],
    ]);
  });

  it("merges a variant printable with UV and sublimation into one entry", () => {
    const both = buildStockMenuEntries({ uv: [UV_MUG], sublimation: [UV_MUG], dtf: [] });
    expect(both).toHaveLength(1);
    expect(both[0]!.methods).toEqual(["sublimation_print", "uv_print"]);
  });

  it("merges a one-size DTF garment into its UV entry (a purse printable with DTF and UV)", () => {
    const PURSE: UvStockItemJson = { ...UV_MUG, id: uuid(60), itemId: uuid(61), categoryCode: "misc", categoryNames: names("Разное") };
    const purseGarment: DtfGarmentJson = {
      ...TEE,
      id: `${uuid(61)}:silver`,
      stockItemId: uuid(61),
      categoryCode: "misc",
      variants: [{ id: uuid(60), size: "", sortOrder: 0, stockQuantity: 5, unitCostMdl: 20, priceTiers: [] }],
    };
    const merged = buildStockMenuEntries({ uv: [PURSE], sublimation: [], dtf: [purseGarment, TEE] });
    expect(merged.map((e) => e.id)).toEqual([PURSE.id, TEE.id]);
    const purse = merged[0]!;
    expect(purse.methods).toEqual(["uv_print", "dtf_apparel"]);
    expect(stockEntryLineId(purse, "uv_print")).toBe(PURSE.id);
    expect(stockEntryLineId(purse, "dtf_apparel")).toBe(purseGarment.id);
    expect(rowMenuState({ productType: "uv_print", uv: { source: "stock", variantId: PURSE.id } }, merged)).toMatchObject({
      kind: "stock",
      method: "uv_print",
      entry: { id: PURSE.id },
    });
    expect(
      rowMenuState({ productType: "dtf_apparel", dtf: { garmentSource: "stock", garmentProductId: purseGarment.id } }, merged),
    ).toMatchObject({ kind: "stock", method: "dtf_apparel", entry: { id: PURSE.id } });
  });

  it("reads a row as a stock item, a client service or something else", () => {
    expect(rowMenuState({ productType: "uv_print", uv: { source: "stock", variantId: UV_MUG.id } }, entries)).toMatchObject({
      kind: "stock",
      method: "uv_print",
      entry: { id: UV_MUG.id },
    });
    expect(rowMenuState({ productType: "sublimation_print", sublimation: { source: "client", variantId: null } }, entries)).toEqual({
      kind: "client",
      method: "sublimation_print",
    });
    expect(rowMenuState({ productType: "dtf_apparel", dtf: { garmentSource: "stock", garmentProductId: TEE.id } }, entries)).toMatchObject({
      kind: "stock",
      method: "dtf_apparel",
    });
    expect(rowMenuState({ productType: "pen", designerVariantId: PEN.id }, entries)).toMatchObject({ kind: "stock", method: "uv_print" });
    expect(rowMenuState({ productType: "paper_print" }, entries)).toEqual({ kind: "other" });
  });

  it("prices a cap card like the DTF line: dealers see the fixed dealer price, the logo is in the price", () => {
    const cap: DtfGarmentJson = {
      ...TEE,
      id: `${uuid(60)}:navy`,
      stockItemId: uuid(60),
      categoryCode: "caps",
      kind: "cap",
      includedPrint: { widthCm: 5, heightCm: 9 },
      variants: [
        {
          id: uuid(61),
          size: "—",
          sortOrder: 0,
          stockQuantity: 9,
          unitCostMdl: 40,
          priceTiers: [
            { minQty: 1, priceMdl: 180 },
            { minQty: 10, priceMdl: 118 },
          ],
          dealerPriceMdl: 100,
        },
      ],
    };
    const [entry] = buildStockMenuEntries({ uv: [], sublimation: [], dtf: [cap] });
    expect(entry!.includedPrint).toEqual({ widthCm: 5, heightCm: 9 });
    expect(stockPickerPrice(entry!, "retail")).toEqual({ minMdl: 180, maxMdl: 180, bulk: null });
    expect(stockPickerPrice(entry!, "dealer")).toEqual({ minMdl: 100, maxMdl: 100, bulk: null });
    // A size without a dealer price falls back to its 1-piece price, like the line.
    const tee = entries.find((e) => e.id === TEE.id)!;
    expect(stockPickerPrice(tee, "dealer")).toEqual({ minMdl: 150, maxMdl: 160, bulk: null });
    expect(tee.includedPrint).toBeNull();
  });
});

describe("bulkPickTargetIds", () => {
  it("keeps selected rows in table order, skips set rows and rows without settings", () => {
    const assign = { a: {}, b: { giftSet: { groupId: "g" } }, c: {}, d: { giftSet: null } };
    expect(bulkPickTargetIds(["d", "a", "b", "c", "e"], new Set(["a", "b", "d", "e"]), assign)).toEqual(["d", "a"]);
  });
  it("returns nothing when no row is selected", () => {
    expect(bulkPickTargetIds(["a"], new Set(), { a: {} })).toEqual([]);
  });
});

describe("UV-DTF notebooks in the stock menu", () => {
  const NB_UV: UvStockItemJson = {
    ...PEN,
    id: uuid(60),
    itemId: uuid(61),
    categoryCode: "notebooks",
    categoryNames: names("Блокноты"),
    itemNames: names("Блокнот A5"),
  };
  const NB_SPIRAL: UvStockItemJson = {
    ...NB_UV,
    id: uuid(62),
    itemId: uuid(63),
    itemNames: names("Блокнот LEYNAX"),
    printNorms: { ...PEN.printNorms, transfer: true },
  };
  const entries = buildStockMenuEntries({ uv: [NB_UV, NB_SPIRAL], sublimation: [], dtf: [] });

  it("marks only the item with «UV-DTF» on its card and keeps both in the notebooks tile", () => {
    const plain = entries.find((e) => e.id === NB_UV.id)!;
    const spiral = entries.find((e) => e.id === NB_SPIRAL.id)!;
    expect(plain.uvDtf).toBeUndefined();
    expect(spiral.uvDtf).toBe(true);
    expect(spiral.methods).toEqual(["uv_print"]);
    expect(stockMethodKeys(plain)).toEqual(["uv_print"]);
    expect(stockMethodKeys(spiral)).toEqual(["uv_dtf"]);
    expect(stockMenuCategories(entries).map((c) => [c.code, c.count])).toEqual([["notebooks", 2]]);
  });

  it("picking a UV-DTF notebook makes the same notebook row (line id = variant id)", () => {
    const spiral = entries.find((e) => e.id === NB_SPIRAL.id)!;
    expect(stockEntryLineId(spiral, "uv_print")).toBe(NB_SPIRAL.id);
    expect(rowMenuState({ productType: "notebook", designerVariantId: NB_SPIRAL.id }, entries)).toMatchObject({
      kind: "stock",
      method: "uv_print",
      entry: { id: NB_SPIRAL.id, uvDtf: true },
    });
  });

  it("keeps «UV-DTF» when the item is also a sublimation item, and only for its UV method", () => {
    const both = buildStockMenuEntries({ uv: [NB_SPIRAL], sublimation: [NB_SPIRAL], dtf: [] });
    expect(both).toHaveLength(1);
    expect(both[0]!.methods).toEqual(["sublimation_print", "uv_print"]);
    expect(stockMethodKeys(both[0]!)).toEqual(["sublimation_print", "uv_dtf"]);
  });

  function stockMethodKeys(e: (typeof entries)[number]): string[] {
    return e.methods.map((m) => stockEntryMethodKey(e, m));
  }
});
