import { describe, expect, it } from "vitest";
import { buildUvLineData } from "@/lib/uv/buildUvLineData";
import { INK_COSTS, PEN, SETTINGS } from "@/lib/uv/uvTestFixtures";
import { penLineTotalMdl } from "@/lib/pen/penLineTotal";
import { designerRunTotalMdl } from "./uvItemRunPrice";

/** The ARDENES card (2026-11). */
const TIERS = [[1, 100], [2, 80], [5, 60], [10, 45], [25, 35], [50, 28], [100, 22], [300, 20]].map(([minQty, priceMdl]) => ({ minQty: minQty!, priceMdl: priceMdl! }));

/** The line as the order wizard counts it. */
function wizard(quantity: number, customer: "retail" | "dealer", dealerPriceMdl: number | null): number {
  const d = buildUvLineData(
    { source: "stock", variantId: PEN.id, quantity, zones: [{ id: "main", placement: "front", whiteLayers: 1, varnish: false, primer: false }] },
    customer,
    { item: { ...PEN, priceTiers: TIERS, dealerPriceMdl }, settings: SETTINGS, inkCosts: INK_COSTS },
  );
  return penLineTotalMdl(Math.round(d.pricing.unitItemPriceMdl * 100) / 100, quantity);
}

describe("designerRunTotalMdl", () => {
  it("100 pens cost 2 200 lei, not 10 000", () => {
    expect(designerRunTotalMdl("pen", { priceTiers: TIERS, dealerPrice: null }, 100, "retail")).toEqual({ unitPrice: 22, total: 2200 });
    expect(designerRunTotalMdl("pen", { priceTiers: TIERS, dealerPrice: null }, 1, "retail")?.total).toBe(100);
  });

  it("a bigger package is never cheaper, whole lei", () => {
    // 4 × 80 = 320, but 5 cost 300; 24 × 45 = 1080, but 25 cost 875.
    expect(designerRunTotalMdl("pen", { priceTiers: TIERS, dealerPrice: null }, 4, "retail")?.total).toBe(300);
    expect(designerRunTotalMdl("pen", { priceTiers: TIERS, dealerPrice: null }, 24, "retail")?.total).toBe(875);
  });

  it("is the order wizard's number at every quantity, retail and dealer", () => {
    for (const dealerPrice of [null, 40, 21]) {
      for (const customer of ["retail", "dealer"] as const) {
        for (let q = 1; q <= 320; q++) expect(designerRunTotalMdl("pen", { priceTiers: TIERS, dealerPrice }, q, customer)?.total, `${customer} ${dealerPrice} × ${q}`).toBe(wizard(q, customer, dealerPrice));
      }
    }
  });

  it("a notebook takes the tier without the cap; a card without run-size prices is left alone", () => {
    const two = [{ minQty: 1, priceMdl: 100 }, { minQty: 10, priceMdl: 70 }];
    expect(designerRunTotalMdl("notebook", { priceTiers: two, dealerPrice: null }, 9, "retail")).toEqual({ unitPrice: 100, total: 900 });
    expect(designerRunTotalMdl("notebook", { priceTiers: two, dealerPrice: null }, 10, "retail")).toEqual({ unitPrice: 70, total: 700 });
    expect(designerRunTotalMdl("pen", { priceTiers: null, dealerPrice: 5 }, 10, "dealer")).toBeNull();
    expect(designerRunTotalMdl("pen", { priceTiers: [], dealerPrice: null }, 10, "retail")).toBeNull();
  });
});
