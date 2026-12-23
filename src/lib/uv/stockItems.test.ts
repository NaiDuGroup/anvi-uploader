import { describe, expect, it } from "vitest";
import { emptyUvDraft, quoteUvDraft, withUvItem, uvConfirmItemText, uvDraftFromLineData } from "./uvDraft";
import { INK_COSTS, SETTINGS, uuid } from "./uvTestFixtures";
import { uvEn } from "@/lib/i18n/uv/en";
import { uvRo } from "@/lib/i18n/uv/ro";
import { uvRu } from "@/lib/i18n/uv/ru";
import { uvInputFromLineData, withSavedMainZone } from "./uvInputFromLineData";
import { uvLineInputSchema } from "./uvLineInput";
import { stockVariantImageKey, uvItemDisplayName, uvStockItemsFromStockItems, uvVariantLabel, type UvStockItemRow } from "./stockItems";

const category = (code: string, printMethods: string[], sortOrder = 0) => ({
  code,
  nameRo: code,
  nameRu: code === "pens" ? "Ручки" : "Блокноты",
  nameEn: code,
  sortOrder,
  isActive: true,
  printMethods,
});

const variant = (id: string, over: Partial<UvStockItemRow["variants"][number]> = {}) => ({
  id,
  sku: `SKU-${id}`,
  label: null,
  options: {},
  sortOrder: 0,
  isActive: true,
  stockQuantity: "5",
  avgCost: null,
  purchaseCost: "4.04",
  sellPrice: "100",
  priceTiers: null,
  ...over,
});

const item = (id: string, cat: ReturnType<typeof category>, variants: UvStockItemRow["variants"], over: Partial<UvStockItemRow> = {}): UvStockItemRow => ({
  id,
  sku: id,
  nameRo: `Ro ${id}`,
  nameRu: `Ру ${id}`,
  nameEn: "",
  sortOrder: 0,
  isActive: true,
  category: cat,
  variants,
  ...over,
});

describe("uvStockItemsFromStockItems", () => {
  it("passes the notebook paper kind (default «Линейка») and only for notebooks", () => {
    const rows = [
      item("sq", category("notebooks", ["uv"], 2), [variant("n1")], { attributes: { paperKind: "squared" } }),
      item("old", category("notebooks", ["uv"], 2), [variant("n2")], { attributes: {} }),
      item("pen", category("pens", ["uv"], 1), [variant("p1")], { attributes: { paperKind: "dated" } }),
    ];
    const out = uvStockItemsFromStockItems(rows);
    expect(Object.fromEntries(out.map((i) => [i.id, i.paperKind]))).toEqual({ p1: undefined, n1: "squared", n2: "ruled" });
    expect("paperKind" in out.find((i) => i.id === "p1")!).toBe(false);
  });


  it("lists active variants of active items in UV categories, by category order", () => {
    const rows = [
      item("nb", category("notebooks", ["uv"], 2), [variant("n1", { options: { color: "Синий", size: "A5" }, priceTiers: [{ minQty: 1, priceMdl: 150 }, { minQty: 10, priceMdl: 120 }] })]),
      item("pen", category("pens", ["uv"], 1), [variant("p1"), variant("p2", { isActive: false })]),
      item("shirt", category("tshirts", ["dtf"]), [variant("s1")]),
      item("off", category("pens", ["uv"], 1), [variant("o1")], { isActive: false }),
    ];
    const out = uvStockItemsFromStockItems(rows);
    expect(out.map((i) => i.id)).toEqual(["p1", "n1"]);
    expect(out[0]).toMatchObject({
      itemId: "pen",
      categoryCode: "pens",
      sku: "SKU-p1",
      name: "Ro pen",
      variantLabel: null,
      stockQuantity: 5,
      unitCostMdl: 4.04,
      priceTiers: [{ minQty: 1, priceMdl: 100 }],
    });
    expect(out[1]).toMatchObject({ variantLabel: "Синий / A5", priceTiers: [{ minQty: 1, priceMdl: 150 }, { minQty: 10, priceMdl: 120 }] });
  });

  it("prefers avg cost and falls back to the variant label", () => {
    const [v] = uvStockItemsFromStockItems([item("pen", category("pens", ["uv"]), [variant("p", { avgCost: "3.333", label: "Gold" })])]);
    expect(v).toMatchObject({ unitCostMdl: 3.33, variantLabel: "Gold" });
    expect(uvVariantLabel({ label: "  ", options: null })).toBeNull();
  });

  it("display name uses the UI language with the variant", () => {
    const names = { ro: "Pix", ru: "Ручка", en: "" };
    expect(uvItemDisplayName({ name: "Pix", names, variantLabel: "Красный" }, "ru")).toBe("Ручка · Красный");
    expect(uvItemDisplayName({ name: "Pix", names, variantLabel: null }, "en")).toBe("Pix");
  });
});

describe("variant photos", () => {
  it("uses the variant's own photo first, the item photo as fallback", () => {
    const rows = [
      item(
        "set",
        category("pens", ["uv"]),
        [
          variant("black", { imageUrl: "catalog/stock/set-black.jpg", sortOrder: 0 }),
          variant("red", { imageUrl: null, sortOrder: 1 }),
          variant("blue", { imageUrl: "  ", sortOrder: 2 }),
        ],
        { imageUrl: "catalog/stock/set.jpg" },
      ),
    ];
    const out = uvStockItemsFromStockItems(rows);
    expect(out.map((i) => i.imageUrl)).toEqual([
      expect.stringContaining("set-black.jpg"),
      expect.stringContaining("set.jpg"),
      expect.stringContaining("set.jpg"),
    ]);
    expect(out[1].imageUrl).not.toContain("set-black");
  });

  it("stays null when neither the variant nor the item has a photo", () => {
    const out = uvStockItemsFromStockItems([item("p", category("pens", ["uv"]), [variant("p1")])]);
    expect(out[0].imageUrl).toBeNull();
  });

  it("stockVariantImageKey picks the variant key, then the item key", () => {
    expect(stockVariantImageKey({ imageUrl: "catalog/stock/v.jpg" }, { imageUrl: "catalog/stock/i.jpg" })).toBe("catalog/stock/v.jpg");
    expect(stockVariantImageKey({ imageUrl: null }, { imageUrl: "catalog/stock/i.jpg" })).toBe("catalog/stock/i.jpg");
    expect(stockVariantImageKey({}, {})).toBeNull();
  });
});

describe("print size changed per order (thermoses)", () => {
  const thermos = (attributes: Record<string, unknown>) =>
    uvStockItemsFromStockItems([
      item("t", category("thermoses", ["uv"]), [variant("v", { sellPrice: "220", dealerPrice: "170" })], { attributes }),
    ])[0]!;
  const catalog = (t: ReturnType<typeof thermos>) => ({ items: [t], settings: SETTINGS, inkCosts: INK_COSTS });
  const row = (t: ReturnType<typeof thermos>) => withUvItem(emptyUvDraft(catalog(t)), catalog(t), "stock", t.id);
  const resized = (t: ReturnType<typeof thermos>, widthStr: string, heightStr: string) => {
    const d = row(t);
    return { ...d, quantityStr: "2", zones: [{ ...d.zones[0]!, widthStr, heightStr }] };
  };
  const SIZE = { printWidthCm: 17, printHeightCm: 2.5 };

  it("starts with the card's size and keeps a typed one at the same price", () => {
    const t = { ...thermos({ ...SIZE, printSizeEditable: true }), id: uuid(1) };
    expect(t).toMatchObject({ printArea: null, fallbackPrintArea: { widthCm: 17, heightCm: 2.5 }, printSizeEditable: true });
    expect(row(t).zones[0]).toMatchObject({ widthStr: "17", heightStr: "2.5", whiteLayers: 1, varnish: false, primer: false });
    for (const [w, h] of [["17", "2.5"], ["10", "3.5"], ["12", "2.5"]] as const) {
      for (const [customer, total] of [["retail", 440], ["dealer", 340]] as const) {
        const q = quoteUvDraft(resized(t, w, h), customer, catalog(t));
        expect(q.ok && [q.data.zones[0]!.widthCm, q.data.zones[0]!.heightCm, q.data.pricing.totalSellPriceMdl]).toEqual([Number(w), Number(h), total]);
      }
    }
    // Picking the same thermos again keeps the typed size.
    expect(withUvItem(resized(t, "10", "3.5"), catalog(t), "stock", t.id).zones[0]).toMatchObject({ widthStr: "10", heightStr: "3.5" });
  });

  it("no side over 21 cm: refused for staff and dealers, real sizes pass", () => {
    const t = { ...thermos({ ...SIZE, printSizeEditable: true }), id: uuid(1) };
    for (const [w, h] of [["17", "2.5"], ["10", "3.5"], ["12", "2.5"], ["18.5", "2.5"], ["3.5", "12"], ["20", "18"], ["21", "21"]] as const) {
      for (const customer of ["retail", "dealer"] as const) expect(quoteUvDraft(resized(t, w, h), customer, catalog(t)).ok, `${w}×${h}`).toBe(true);
    }
    for (const [w, h] of [["200", "200"], ["21.1", "2.5"], ["2.5", "21.1"], ["170", "25"]] as const) {
      for (const customer of ["retail", "dealer"] as const) expect(quoteUvDraft(resized(t, w, h), customer, catalog(t)), `${w}×${h}`).toEqual({ ok: false, code: "uv_print_too_large_for_item" });
    }
    for (const dict of [uvRo, uvRu, uvEn]) expect(dict.errors.uv_print_too_large_for_item).toContain("21");
  });

  it("an old saved order over the limit opens and saves unchanged; another big size does not", () => {
    const t = { ...thermos({ ...SIZE, printSizeEditable: true }), id: uuid(1) };
    const q = quoteUvDraft(resized(t, "20", "18"), "retail", catalog(t));
    if (!q.ok) throw new Error(q.code);
    const stored = { ...q.data, zones: [{ ...q.data.zones[0]!, widthCm: 25, heightCm: 10 }] };
    const draft = uvDraftFromLineData(stored);
    const again = quoteUvDraft(draft, "retail", catalog(t));
    expect(again.ok && [again.data.zones[0]!.widthCm, again.data.zones[0]!.heightCm]).toEqual([25, 10]);
    const changed = { ...draft, zones: [{ ...draft.zones[0]!, widthStr: "26" }] };
    expect(quoteUvDraft(changed, "retail", catalog(t))).toEqual({ ok: false, code: "uv_print_too_large_for_item" });
    // The server takes the stored size from the order, never from the request.
    const input = uvInputFromLineData(stored)!;
    expect(withSavedMainZone(input, stored)).toMatchObject({ savedMainZone: { widthCm: 25, heightCm: 10 } });
    expect(withSavedMainZone({ ...input, variantId: uuid(2) }, stored)!.savedMainZone).toBeUndefined();
    expect(uvLineInputSchema.parse({ ...input, savedMainZone: { widthCm: 200, heightCm: 200 } })).not.toHaveProperty("savedMainZone");
  });

  it("the confirm step names the item, its colour and the print size", () => {
    const t = { ...thermos({ ...SIZE, printSizeEditable: true }), id: uuid(1), variantLabel: "красный" };
    expect(uvConfirmItemText(resized(t, "10", "3.5"), catalog(t), "ru", "см")).toBe(`${t.itemNames.ru} · красный · 10×3,5 см`);
    expect(uvConfirmItemText(null, catalog(t), "ru", "см")).toBe("");
  });

  it("without the flag the card's size is fixed, as for pens", () => {
    const t = { ...thermos(SIZE), id: uuid(1) };
    expect(t.printArea).toEqual({ widthCm: 17, heightCm: 2.5 });
    expect(t.printSizeEditable).toBeUndefined();
    const q = quoteUvDraft(resized(t, "10", "3.5"), "retail", catalog(t));
    expect(q.ok && q.data.zones[0]!.widthCm).toBe(17);
  });
});
