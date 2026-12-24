import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Staff «ручная цена» on a UV / sublimation line of a client's item while the
 * studio has no rate (rate per m² and minimum both 0, as on prod): the line is
 * saved at the manual figure instead of failing with `*_price_not_set`.
 * The resolvers are stubbed with the real snapshot builders over zero-rate
 * settings, so only the DB loaders are replaced.
 */
vi.mock("server-only", () => ({}));
const loaders = vi.hoisted(() => ({
  resolveUvLine: vi.fn(),
  resolveSublimationLine: vi.fn(),
}));
vi.mock("@/lib/uv/resolveUvLine", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/uv/resolveUvLine")>()),
  resolveUvLine: loaders.resolveUvLine,
}));
vi.mock("@/lib/sublimation/resolveSublimationLine", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/sublimation/resolveSublimationLine")>()),
  resolveSublimationLine: loaders.resolveSublimationLine,
}));

import { resolveAdminOrderLineProducts } from "./adminOrderCreateHelpers";
import { printManualLineTotalAfterEdit } from "./adminOrderUpdateHelpers";
import { applyManualLinePriceToResolved } from "@/lib/orderLines/applyManualLinePrice";
import { buildUvLineData } from "@/lib/uv/buildUvLineData";
import { buildSublimationLineData } from "@/lib/sublimation/buildSublimationLineData";
import { emptyUvDraft, uvDraftToInput, withUvItem } from "@/lib/uv/uvDraft";
import { CATALOG as UV_CATALOG, INK_COSTS } from "@/lib/uv/uvTestFixtures";
import { DEFAULT_UV_SETTINGS } from "@/lib/printMethods/uvSettings";
import { COSTS, SETTINGS as SUBL_SETTINGS } from "@/lib/sublimation/sublimationTestFixtures";
import { ZERO_SUBLIMATION_CLIENT_ITEM_SETTINGS } from "@/lib/printMethods/sublimationSettings";
import type { AdminOrderLineInput } from "@/lib/validations";
import type { UvLineInput } from "@/lib/uv/uvLineInput";

const ZERO_SUBL = { ...SUBL_SETTINGS, clientItem: ZERO_SUBLIMATION_CLIENT_ITEM_SETTINGS };
/** No UV rate per m² and no zone minimum. */
const ZERO_UV = { ...DEFAULT_UV_SETTINGS, retailPricePerSqmMdl: 0, dealerPricePerSqmMdl: 0, minimumZonePriceRetailMdl: 0, minimumZonePriceDealerMdl: 0 };

const file = { fileName: "brelok.jpg", fileUrl: "uploads/brelok.jpg", copies: 1, color: "color" as const };

function sublLine(extra: Partial<AdminOrderLineInput> = {}): AdminOrderLineInput {
  return {
    productType: "sublimation_print",
    customerType: "retail",
    sublimation: {
      source: "client",
      clientItem: { description: "Брелок", widthCm: 3.2, heightCm: 3.2 },
      quantity: 1,
    },
    files: [file],
    ...extra,
  } as AdminOrderLineInput;
}

function uvClientInput(): UvLineInput {
  const draft = {
    ...withUvItem(emptyUvDraft(UV_CATALOG), UV_CATALOG, "client", null),
    description: "Доска",
    quantityStr: "1",
  };
  draft.zones = [{ ...draft.zones[0]!, widthStr: "10", heightStr: "10" }];
  const input = uvDraftToInput(draft);
  if (!input) throw new Error("bad UV draft");
  return input;
}

function uvLine(extra: Partial<AdminOrderLineInput> = {}): AdminOrderLineInput {
  return {
    productType: "uv_print",
    customerType: "retail",
    uv: uvClientInput(),
    files: [file],
    ...extra,
  } as AdminOrderLineInput;
}

beforeEach(() => {
  vi.clearAllMocks();
  loaders.resolveSublimationLine.mockImplementation(async (input, customerType, opts) =>
    buildSublimationLineData(input, customerType, {
      item: null,
      settings: ZERO_SUBL,
      consumableCosts: COSTS,
      allowUnpriced: opts?.allowUnpriced,
    }),
  );
  loaders.resolveUvLine.mockImplementation(async (input, customerType, opts) =>
    buildUvLineData(input, customerType, {
      item: null,
      settings: ZERO_UV,
      inkCosts: INK_COSTS,
      allowUnpriced: opts?.allowUnpriced,
    }),
  );
});

describe("staff manual price · sublimation on a client's item without a rate", () => {
  it("is accepted and billed at the manual price; consumption and costs still counted", async () => {
    const r = await resolveAdminOrderLineProducts(sublLine({ manualLineTotalMdl: 70 }));
    applyManualLinePriceToResolved(r, r.input, null);
    const data = r.sublimationExtras!.sublimationLineData;
    expect(data.pricing.totalSellPriceMdl).toBe(70);
    expect((data as { manualTotalSellPriceMdl?: number }).manualTotalSellPriceMdl).toBe(70);
    expect(data.costs.totalCostMdl).toBeGreaterThan(0);
    expect(data.estimatedProfitMdl).toBeCloseTo(70 - data.costs.totalCostMdl, 2);
  });

  it("without a manual price it is still refused with subl_price_not_set", async () => {
    await expect(resolveAdminOrderLineProducts(sublLine())).rejects.toThrow("subl_price_not_set");
    await expect(resolveAdminOrderLineProducts(sublLine({ manualLineTotalMdl: null }))).rejects.toThrow(
      "subl_price_not_set",
    );
  });

  it("dealer cabinet (no manual price, allowUnpricedPrint) still goes in unpriced", async () => {
    const r = await resolveAdminOrderLineProducts(sublLine({ customerType: "dealer" }), null, { allowUnpricedPrint: true });
    expect(r.sublimationExtras!.sublimationLineData.pricing).toMatchObject({ priceNotSet: true, totalSellPriceMdl: 0 });
  });
});

describe("staff manual price · UV on a client's item without a rate", () => {
  it("is accepted and billed at the manual price", async () => {
    const r = await resolveAdminOrderLineProducts(uvLine({ manualLineTotalMdl: 120 }));
    applyManualLinePriceToResolved(r, r.input, null);
    const data = r.uvExtras!.uvLineData;
    expect(data.pricing.totalSellPriceMdl).toBe(120);
    expect(data.estimatedProfitMdl).toBeCloseTo(120 - data.costs.totalCostMdl, 2);
  });

  it("without a manual price it is still refused with uv_price_not_set", async () => {
    await expect(resolveAdminOrderLineProducts(uvLine())).rejects.toThrow("uv_price_not_set");
  });

  it("dealer cabinet still goes in unpriced", async () => {
    const r = await resolveAdminOrderLineProducts(uvLine({ customerType: "dealer" }), null, { allowUnpricedPrint: true });
    expect(r.uvExtras!.uvLineData.pricing.priceNotSet).toBe(true);
  });
});

describe("printManualLineTotalAfterEdit (order edit)", () => {
  const stored = { productType: "sublimation_print", uvLineData: null, sublimationLineData: { manualTotalSellPriceMdl: 70 } };

  it("takes the sent price, keeps the stored one when absent, null clears it", () => {
    expect(printManualLineTotalAfterEdit({ productType: "sublimation_print", manualLineTotalMdl: 90 }, stored)).toBe(90);
    expect(printManualLineTotalAfterEdit({ productType: "sublimation_print" }, stored)).toBe(70);
    expect(printManualLineTotalAfterEdit({ productType: "sublimation_print", manualLineTotalMdl: null }, stored)).toBeNull();
  });

  it("ignores a stored line of another type and other product types", () => {
    expect(printManualLineTotalAfterEdit({ productType: "uv_print" }, stored)).toBeNull();
    expect(printManualLineTotalAfterEdit({ productType: "dtf_apparel", manualLineTotalMdl: 50 }, null)).toBeNull();
  });
});
