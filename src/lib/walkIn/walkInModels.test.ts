import { describe, expect, it } from "vitest";
import { SHOP_PRODUCTS } from "@/lib/storefront/catalogConfig";
import { designerRunTotalMdl } from "@/lib/uv/uvItemRunPrice";
import { OTHER_MODEL, WALK_IN, modelPrice, runSizePrices, type WalkInArtwork, type WalkInVariant } from "./walkInKinds";
import { buildWalkInModels, type WalkInModelRow } from "./walkInModels";

const row = (sku: string, extra: Partial<WalkInModelRow> = {}): WalkInModelRow => ({ id: `id-${sku}`, sku, name: { ro: `${sku} ro`, ru: `${sku} ru`, en: `${sku} en` }, hex: "#111111", images: [`/${sku}.jpg`], price: 100, tiers: [], ...extra });

describe("buildWalkInModels", () => {
  const rows = [row("STANDARD-WHITE", { price: null }), row("S3-KB-450", { price: 150 }), row("S1-KB-320", { price: 130 }), row("CNC-320")];

  it("every card can be ordered: by model, the site's unknown ones on their own, «Другое» last", () => {
    const models = buildWalkInModels("mug", rows, SHOP_PRODUCTS, "ru");
    expect(models.map((m) => m.slug)).toEqual(["cana-alba", "cana-neagra", "sku-standard-white", OTHER_MODEL]);
    expect(models.flatMap((m) => m.variants.map((v) => v.id)).sort()).toEqual([...rows.map((r) => r.id), OTHER_MODEL].sort());
    // Sizes in the shop's order, with the shop's names.
    expect(models[0]!.variants.map((v) => v.label)).toEqual(["320 мл", "450 мл"]);
    expect(models[2]!.name).toBe("STANDARD-WHITE ru");
  });

  it("a card without a price can be ordered, its price is told later", () => {
    const models = buildWalkInModels("mug", rows, SHOP_PRODUCTS, "en");
    expect(WALK_IN.mug.price(models[2]!.variants[0]!, 2, 1)).toBeNull();
    expect(modelPrice(models[3]!, WALK_IN.mug.price)).toBeNull();
    expect(modelPrice(models[0]!, WALK_IN.mug.price)).toEqual({ price: 130, from: true, run: null });
  });

  it("a heat-changing mug says so, whatever its name", () => {
    const models = buildWalkInModels("mug", [...rows, row("S1-KB-321", { name: { ro: "Cană magică", ru: "Кружка-хамелеон", en: "Magic mug" } })], SHOP_PRODUCTS, "ru");
    const heat = models.flatMap((m) => m.variants as WalkInVariant[]).filter((v) => v.heat).map((v) => v.id);
    expect(heat.sort()).toEqual(["id-CNC-320", "id-S1-KB-321"]);
  });

  it("nothing in stock management: only «Другое»", () => {
    expect(buildWalkInModels("pen", [], SHOP_PRODUCTS, "ro").map((m) => m.slug)).toEqual([OTHER_MODEL]);
  });
});

describe("prices on screen", () => {
  const steps = [[1, 100], [10, 45], [25, 35], [100, 22]] as const;
  const tiers = steps.map(([minQty, price], i) => ({ minQty, maxQty: steps[i + 1] ? steps[i + 1]![0] - 1 : null, price }));
  const raw = steps.map(([minQty, priceMdl]) => ({ minQty, priceMdl }));
  const pen = (dealerPrice?: number): WalkInVariant => ({ id: "p", label: "", hex: "#000000", images: [], price: dealerPrice ?? 100, tiers, stock: null, ...(dealerPrice != null ? { dealerPrice } : {}) });

  it("a pen costs on the page what the server stores", () => {
    for (const q of [1, 9, 10, 24, 25, 99, 100, 500]) {
      expect(WALK_IN.pen.price(pen(), q, 1)).toEqual(designerRunTotalMdl("pen", { priceTiers: raw, dealerPrice: null }, q, "retail"));
      expect(WALK_IN.pen.price(pen(40), q, 1)).toEqual(designerRunTotalMdl("pen", { priceTiers: raw, dealerPrice: 40 }, q, "dealer"));
    }
    expect(WALK_IN.pen.price(pen(), 100, 1)?.total).toBe(2200);
  });

  it("one price per piece; run-size prices of a mug", () => {
    expect(WALK_IN.notebook.price({ ...pen(), tiers: undefined, price: 139 }, 3, 1)).toEqual({ unitPrice: 139, total: 417 });
    expect(WALK_IN.mug.price(pen(), 10, 1)).toEqual({ unitPrice: 45, total: 450 });
  });

  it("a card shows what one piece costs, the run-size price apart", () => {
    expect(modelPrice({ variants: [pen()] }, WALK_IN.pen.price)).toEqual({ price: 100, from: false, run: { minQty: 100, price: 22 } });
    expect(modelPrice({ variants: [pen(), pen(40)] }, WALK_IN.pen.price)).toEqual({ price: 40, from: true, run: { minQty: 100, price: 22 } });
    expect(modelPrice({ variants: [{ ...pen(), tiers: undefined }] }, WALK_IN.pen.price)).toEqual({ price: 100, from: false, run: null });
  });

  it("the steps a dealer sees are the ones he pays", () => {
    expect(runSizePrices(pen(), WALK_IN.pen.price).map((x) => x.price)).toEqual([100, 45, 35, 22]);
    expect(runSizePrices(pen(40), WALK_IN.pen.price)).toEqual([{ minQty: 1, price: 40 }, { minQty: 25, price: 35 }, { minQty: 100, price: 22 }]);
  });
});

describe("the order's body", () => {
  const artwork: WalkInArtwork = { variantId: "v1", file: { fileKey: "uploads/1-a.png", fileName: "a.png" }, backFile: null, layout: { templateId: "studio:x", text: "", fontFamily: "Roboto", textColor: "#000000", backgroundColor: "transparent", photoUrls: [], photoSettings: [] } };

  it("is the old page's one for mugs, notebooks and pens", () => {
    for (const kind of ["mug", "notebook", "pen"] as const) {
      expect(WALK_IN[kind].order(artwork, 3)).toEqual({
        [`${kind}Other`]: false,
        [`${kind}ProductId`]: "v1",
        [`${kind}LayoutData`]: artwork.layout,
        files: [{ fileName: "a.png", fileUrl: "uploads/1-a.png", copies: 3, color: "color", paperType: `${kind}_layout` }],
      });
    }
  });

  it("«Другое» has no product", () => {
    expect(WALK_IN.pen.order({ ...artwork, variantId: OTHER_MODEL }, 1)).toMatchObject({ penOther: true });
    expect(WALK_IN.pen.order({ ...artwork, variantId: OTHER_MODEL }, 1)).not.toHaveProperty("penProductId");
  });

  it("a pillow has a file per side", () => {
    expect(WALK_IN.pillow.order({ ...artwork, backFile: { fileKey: "uploads/2-b.png", fileName: "b.png" } }, 2)).toEqual({
      quantity: 2,
      pillowVariantId: "v1",
      files: [
        { side: "front", fileName: "a.png", fileUrl: "uploads/1-a.png" },
        { side: "back", fileName: "b.png", fileUrl: "uploads/2-b.png" },
      ],
    });
  });
});
