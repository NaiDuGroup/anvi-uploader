import { describe, expect, it } from "vitest";
import { PRODUCT_TYPE_ICONS } from "@/lib/productTypeIcons";
import { orderProductLabels } from "./orderProductLabel";

const sublimation = (categoryCode: string) => ({
  productType: "sublimation_print",
  sublimationLineData: {
    version: 1, quantity: 1, consumption: {}, pricing: {}, costs: {}, source: "stock",
    item: { variantId: "v", sku: "PILLOW-SATIN-40", categoryCode, name: "Pernă satin", names: { ro: "Pernă satin", ru: "Подушка сатиновая", en: "Satin pillow" }, variantLabel: null },
  },
});

describe("orderProductLabels", () => {
  it("every type has a human name in every language, never its code", () => {
    for (const type of [...Object.keys(PRODUCT_TYPE_ICONS), "mixed", "something_new"])
      for (const text of Object.values(orderProductLabels(type, type === "mixed" ? [] : [{ productType: type }]))) {
        expect(text.length).toBeGreaterThan(2);
        expect(text).not.toMatch(/_|^mixed$/);
      }
  });
  it("a pillow is named by its item, other sublimation by its type", () => {
    const pillow = orderProductLabels("sublimation_print", [sublimation("pillows"), sublimation("pillows")]);
    expect([pillow.ro, pillow.ru, pillow.en]).toEqual(["Pernă satin", "Подушка сатиновая", "Satin pillow"]);
    expect(orderProductLabels("sublimation_print", [sublimation("medals")]).ru).not.toContain("Подушка");
  });
  it("photo magnets are named; photos on paper keep the paper label", () => {
    const photo = (...magnets: boolean[]) => ({
      productType: "paper_print",
      shopLineData: {
        kind: "print",
        quote: { kind: "print", mode: "photo", items: magnets.map((m) => ({ size: "10x15", finish: "matte", copies: 1, ...(m ? { magnet: true } : {}) })) },
      },
    });
    const magnet = orderProductLabels("paper_print", [photo(true), photo(true, true)]);
    expect([magnet.ro, magnet.ru, magnet.en]).toEqual(["Magnet foto", "Фотомагнит", "Photo magnet"]);
    expect(orderProductLabels("paper_print", [photo(false)]).ru).toBe("Печать на бумаге");
    expect(orderProductLabels("paper_print", [photo(true, false)]).ru).toBe("Печать на бумаге, Фотомагнит");
  });
  it("a mixed order lists its products once; the box of a set is left out", () => {
    const l = orderProductLabels("mixed", [{ productType: "mug" }, { productType: "mug" }, { productType: "notebook" }, { productType: "set_box" }]);
    expect(l.ru).toBe("Печать на кружке, Печать на блокноте");
    expect(l.ro).toBe("Cană personalizată, Caiet personalizat");
  });
});
