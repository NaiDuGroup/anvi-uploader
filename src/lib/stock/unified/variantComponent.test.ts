import { describe, expect, it } from "vitest";
import {
  assemblableQuantity,
  assembledUnitCost,
  finishedStock,
  variantComponentProblem,
  type ComponentItemFacts,
} from "./variantComponent";

const category = (over: Partial<ComponentItemFacts["category"]>): ComponentItemFacts => ({
  printMethods: [],
  category: { code: "x", kind: "product", unit: "pcs", printMethods: [], ...over },
});
const COVER = category({ code: "pillows", printMethods: ["sublimation"] });
const INSERT = category({ code: "pillow_inserts", kind: "material" });

const check = (over: Partial<Parameters<typeof variantComponentProblem>[0]> = {}) =>
  variantComponentProblem({
    ownerVariantId: "cover",
    owner: COVER,
    ownerIsComponent: false,
    componentVariantId: "insert",
    component: { item: INSERT, hasComponent: false },
    ...over,
  });

describe("variantComponentProblem", () => {
  it("cover + insert is fine, also for a new variant", () => {
    expect(check()).toBeNull();
    expect(check({ ownerVariantId: null })).toBeNull();
  });

  it("no self reference, no nesting in either direction (so no cycles)", () => {
    expect(check({ componentVariantId: "cover" })).toBe("component_self");
    expect(check({ ownerIsComponent: true })).toBe("component_nested");
    expect(check({ component: { item: INSERT, hasComponent: true } })).toBe("component_nested");
    expect(check({ component: null })).toBe("component_not_found");
  });

  it("a component is never a printable item, a consumable or something measured in metres", () => {
    for (const item of [
      COVER,
      category({ kind: "consumable" }),
      category({ unit: "m" }),
      { ...INSERT, printMethods: ["uv"] },
    ]) {
      expect(check({ component: { item, hasComponent: false } })).toBe("component_not_allowed");
    }
  });

  it("only items whose order lines take it: sublimation only, not mugs", () => {
    for (const owner of [
      category({ code: "mugs", printMethods: ["sublimation"] }),
      { ...COVER, printMethods: ["uv", "sublimation"] },
      category({ printMethods: ["dtf"] }),
    ]) {
      expect(check({ owner })).toBe("component_owner_not_supported");
    }
  });
});

describe("assembled numbers", () => {
  it("whole sets only, never negative", () => {
    expect(assemblableQuantity(10, 4, 1)).toBe(4);
    expect(assemblableQuantity(2, 9, 1)).toBe(2);
    expect(assemblableQuantity(10, 7, 2)).toBe(3);
    expect(assemblableQuantity(-1, 5, 1)).toBe(0);
  });

  it("cost of both goods, flagged while one price is missing", () => {
    expect(assembledUnitCost(50, 35, 1)).toEqual({ total: 85, partial: false });
    expect(assembledUnitCost(null, 35, 2)).toEqual({ total: 70, partial: true });
    expect(assembledUnitCost(null, null, 1)).toBeNull();
  });

  it("balance for the site: finished pieces, an untracked balance stays untracked", () => {
    expect(finishedStock(10, { stock: 0, perPiece: 1 })).toBe(0);
    expect(finishedStock(10, { stock: 7, perPiece: 2 })).toBe(3);
    expect(finishedStock(10, null)).toBe(10);
    expect(finishedStock(null, { stock: 5, perPiece: 1 })).toBeNull();
  });
});
