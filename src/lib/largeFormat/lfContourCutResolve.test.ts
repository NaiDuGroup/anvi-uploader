import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", async () => {
  const { lfTestDb } = await import("./lfTestFixtures");
  return { prisma: lfTestDb(), HEAVY_TX_OPTIONS: {} };
});
vi.mock("@/lib/accounting/accountingSettings", async () => {
  const { LF_TEST_PRODUCTION_COSTS } = await import("./lfTestFixtures");
  return { getOrCreateAccountingSettings: vi.fn(async () => ({ productionCosts: LF_TEST_PRODUCTION_COSTS })) };
});
vi.mock("@/lib/stock/unified/printers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/stock/unified/printers")>()),
  printerInkCostPerMl: vi.fn(async () => 0.617),
}));

import { AdminOrderResolveError, resolveLargeFormatLine } from "@/lib/adminOrderCreateHelpers";
import { lfMaterialOrFamilyForUpdate, resolveLinesForAdminOrderUpdate } from "@/lib/adminOrderUpdateHelpers";
import { resolveOrderLines } from "@/lib/orderCreate/orderLines";
import type { AdminOrderLineInput, UpdateAdminOrderInput } from "@/lib/validations";
import { groupLinesForPacking } from "./lfCrossLinePacking";
import { LF_TEST_ROLL_ID } from "./lfTestFixtures";
import type { LargeFormatLineData } from "./types";

const MATT = LF_TEST_ROLL_ID["ORACAL MATT 1.27*50m"]!;
const BANNER = LF_TEST_ROLL_ID["BANNER MATT 1.37*50m"]!;
const cut = { enabled: true as const, shape: "rounded" as const, radiusMm: 3, outline: false };

function line(over: Record<string, unknown>): AdminOrderLineInput {
  return {
    productType: "large_format_print",
    largeFormatMaterialId: MATT,
    printWidthCm: 10,
    printHeightCm: 3.5,
    quantity: 500,
    customerType: "retail",
    lfSizePresetId: null,
    files: [{ fileName: "1.png", fileUrl: "x/1.png", copies: 1, color: "color", paperType: "large_format" }],
    ...over,
  } as AdminOrderLineInput;
}

describe("resolveLargeFormatLine with «Резка по контуру»", () => {
  it("prints frames × 0.37 m and adds the cut fee", async () => {
    const plain = await resolveLargeFormatLine({ largeFormatMaterialId: MATT, printWidthCm: 10, printHeightCm: 3.5, quantity: 500, customerType: "retail" });
    const res = await resolveLargeFormatLine({
      largeFormatMaterialId: MATT,
      printWidthCm: 10,
      printHeightCm: 3.5,
      quantity: 500,
      customerType: "retail",
      contourCut: cut,
    });
    expect(res.calculatedLinearMeters).toBeCloseTo(7 * 0.37, 6);
    const d = res.largeFormatLineData;
    expect(d.calculatedLinearMeters).toBeCloseTo(2.59, 6);
    expect(d.contourCut).toMatchObject({ shape: "rounded", frames: 7 });
    expect(d.contourCut!.feeMdl).toBeGreaterThan(0);
    expect(res.totalSellPriceMdl).toBe(d.totalSellPrice);
    expect(plain.largeFormatLineData.contourCut).toBeUndefined();
    // The print part follows the frames' metres, the fee comes on top.
    expect(d.totalSellPrice - (d.contourCut!.feeMdl ?? 0)).toBeGreaterThan(0);
  });

  it("works by family (ORACAL GLOSS / MATT) and rejects other materials", async () => {
    const fam = await resolveLargeFormatLine({ materialFamilyKey: "ORACAL MATT", printWidthCm: 10, printHeightCm: 3.5, quantity: 75, customerType: "dealer", contourCut: cut });
    expect(fam.largeFormatLineData.contourCut?.frames).toBe(1);
    await expect(
      resolveLargeFormatLine({ largeFormatMaterialId: BANNER, printWidthCm: 10, printHeightCm: 3.5, quantity: 10, customerType: "retail", contourCut: cut }),
    ).rejects.toThrow(new AdminOrderResolveError("lf_contour_cut_material"));
  });

  it("cut lines are never pooled with other lines and refuse banner finishing", async () => {
    const lines = [line({ contourCut: cut }), line({ printWidthCm: 50, printHeightCm: 50, quantity: 1 }), line({ printWidthCm: 60, printHeightCm: 40, quantity: 1 })];
    const groups = [...groupLinesForPacking(lines).values()];
    expect(groups).toEqual([[1, 2]]);
    const { resolved } = await resolveOrderLines(lines);
    const d = resolved[0]!.largeFormatExtras!.largeFormatLineData as unknown as LargeFormatLineData;
    expect(d.contourCut?.frames).toBe(7);
    await expect(resolveOrderLines([line({ contourCut: cut, lfFinishing: { hem: true } })])).rejects.toThrow("lf_contour_cut_with_extras");
  });

  it("an edit keeps the stored option unless the payload clears it", async () => {
    const { resolved } = await resolveOrderLines([line({ contourCut: cut, quantity: 75 })]);
    const data = resolved[0]!.largeFormatExtras!.largeFormatLineData as unknown as LargeFormatLineData;
    const order = {
      id: "o-1",
      files: [],
      orderLines: [{ id: "l-1", productType: "large_format_print", largeFormatMaterialId: MATT, largeFormatLineData: data, files: [] }],
    } as never;
    const patch = (over: Record<string, unknown>) =>
      ({ phone: "+37369123456", lines: [{ orderLineId: "l-1", productType: "large_format_print", files: [], ...over }] }) as unknown as UpdateAdminOrderInput;
    const kept = await resolveLinesForAdminOrderUpdate(order, patch({ quantity: 150 }));
    const k = kept[0]!.largeFormatExtras!.largeFormatLineData as unknown as LargeFormatLineData;
    expect(k.contourCut?.frames).toBe(2);
    const cleared = await resolveLinesForAdminOrderUpdate(order, patch({ contourCut: null }));
    expect((cleared[0]!.largeFormatExtras!.largeFormatLineData as unknown as LargeFormatLineData).contourCut).toBeUndefined();
  });
});

describe("cut lines skip the 500-piece roll-pack cap", () => {
  it("prices 1000 stickers by frames (14 frames = 5.18 m)", async () => {
    const res = await resolveLargeFormatLine({ materialFamilyKey: "ORACAL MATT", printWidthCm: 10, printHeightCm: 3.5, quantity: 1000, customerType: "retail", contourCut: cut });
    expect(res.largeFormatLineData.contourCut?.frames).toBe(14);
    expect(res.calculatedLinearMeters).toBeCloseTo(5.18, 6);
    expect(res.largeFormatLineData.quantity).toBe(1000);
    await expect(
      resolveLargeFormatLine({ largeFormatMaterialId: MATT, printWidthCm: 10, printHeightCm: 3.5, quantity: 1000, customerType: "retail" }),
    ).rejects.toThrow("lf_pack_quantity_too_large");
  });
});

describe("staff edit of a family line keeps family, price and cut (QA bug 1)", () => {
  const MATT_162 = LF_TEST_ROLL_ID["ORACAL MATT 1.62*50m"]!;
  async function familyOrder(over: Record<string, unknown>) {
    const input = line({ largeFormatMaterialId: undefined, materialFamilyKey: "ORACAL MATT", ...over });
    const { resolved } = await resolveOrderLines([input]);
    const r = resolved[0]!.largeFormatExtras!;
    const data = r.largeFormatLineData as unknown as LargeFormatLineData;
    const order = {
      id: "o-2",
      files: [],
      orderLines: [{ id: "l-2", productType: "large_format_print", largeFormatMaterialId: r.largeFormatMaterialId, largeFormatLineData: data, files: [] }],
    } as never;
    return { order, data };
  }
  const patch = (over: Record<string, unknown>) =>
    ({ phone: "+37369123456", lines: [{ orderLineId: "l-2", productType: "large_format_print", files: [], ...over }] }) as unknown as UpdateAdminOrderInput;
  const lineData = (r: Awaited<ReturnType<typeof resolveLinesForAdminOrderUpdate>>) =>
    r[0]!.largeFormatExtras!.largeFormatLineData as unknown as LargeFormatLineData;

  it("cut line 100×35 ×150: unchanged edit (family key sent, or nothing) keeps the total", async () => {
    const { order, data } = await familyOrder({ contourCut: cut, quantity: 150 });
    expect(data.materialFamilyKey).toBe("ORACAL MATT");
    const sent = lineData(
      await resolveLinesForAdminOrderUpdate(order, patch({ materialFamilyKey: "ORACAL MATT", printWidthCm: 10, printHeightCm: 3.5, quantity: 150, customerType: "retail", contourCut: cut })),
    );
    expect(sent.totalSellPrice).toBe(data.totalSellPrice);
    expect(sent.materialFamilyKey).toBe("ORACAL MATT");
    expect(sent.pricingPolicy).toBe("min_sufficient_width");
    expect(sent.contourCut?.frames).toBe(data.contourCut?.frames);
    const omitted = lineData(await resolveLinesForAdminOrderUpdate(order, patch({})));
    expect(omitted.totalSellPrice).toBe(data.totalSellPrice);
    expect(omitted.materialFamilyKey).toBe("ORACAL MATT");
  });

  it("the old payload (a concrete 1.62 m roll id) is what re-priced it — an explicit roll still wins", async () => {
    const { order, data } = await familyOrder({ contourCut: cut, quantity: 150 });
    const roll = lineData(await resolveLinesForAdminOrderUpdate(order, patch({ largeFormatMaterialId: MATT_162 })));
    expect(roll.materialFamilyKey).toBeUndefined();
    expect(roll.totalSellPrice).toBeGreaterThan(data.totalSellPrice);
  });

  it("non-cut family line keeps its family on edit too", async () => {
    const { order, data } = await familyOrder({ printWidthCm: 50, printHeightCm: 40, quantity: 3 });
    const kept = lineData(await resolveLinesForAdminOrderUpdate(order, patch({ materialFamilyKey: "ORACAL MATT" })));
    expect(kept.materialFamilyKey).toBe("ORACAL MATT");
    expect(kept.totalSellPrice).toBe(data.totalSellPrice);
  });

  it("lfMaterialOrFamilyForUpdate: payload family > payload roll > stored family > stored roll", () => {
    const fam = { pricingPolicy: "min_sufficient_width", materialFamilyKey: "ORACAL MATT" };
    const pt = "large_format_print";
    expect(lfMaterialOrFamilyForUpdate({ productType: pt, materialFamilyKey: "ORACAL GLOSS" }, MATT, fam)).toEqual({ materialFamilyKey: "ORACAL GLOSS" });
    expect(lfMaterialOrFamilyForUpdate({ productType: pt, largeFormatMaterialId: MATT_162 }, MATT, fam)).toEqual({ largeFormatMaterialId: MATT_162 });
    expect(lfMaterialOrFamilyForUpdate({ productType: pt }, MATT, fam)).toEqual({ materialFamilyKey: "ORACAL MATT" });
    expect(lfMaterialOrFamilyForUpdate({ productType: pt }, MATT, null)).toEqual({ largeFormatMaterialId: MATT });
  });
});

describe("cut piece size (QA bug 3 / C)", () => {
  const base = { largeFormatMaterialId: MATT, quantity: 10, customerType: "retail" as const };
  it("rejects a side under 5 mm, an inset that eats the piece, and a piece bigger than a frame", async () => {
    await expect(resolveLargeFormatLine({ ...base, printWidthCm: 0.4, printHeightCm: 3, contourCut: cut })).rejects.toThrow("lf_contour_cut_too_small");
    await expect(
      resolveLargeFormatLine({ ...base, printWidthCm: 0.8, printHeightCm: 3, contourCut: { ...cut, insetMm: 4 } }),
    ).rejects.toThrow("lf_contour_cut_inset_too_large");
    await expect(
      resolveLargeFormatLine({ materialFamilyKey: "ORACAL MATT", quantity: 1, customerType: "retail", printWidthCm: 200, printHeightCm: 100, contourCut: cut }),
    ).rejects.toThrow("lf_contour_cut_does_not_fit");
    // 33 × 96 cm is the largest piece of a 37 × 100 cm frame.
    const ok = await resolveLargeFormatLine({ ...base, quantity: 1, printWidthCm: 33, printHeightCm: 96, contourCut: cut });
    expect(ok.largeFormatLineData.contourCut?.frames).toBe(1);
  });
});
