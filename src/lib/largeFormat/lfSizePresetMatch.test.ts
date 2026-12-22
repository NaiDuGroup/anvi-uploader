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

import { resolveLargeFormatLine } from "@/lib/adminOrderCreateHelpers";
import { resolveOrderLines } from "@/lib/orderCreate/orderLines";
import type { AdminOrderLineInput } from "@/lib/validations";
import { groupLinesForPacking } from "./lfCrossLinePacking";
import { withMatchedLfSizePresets } from "./lfSizePresetMatch";
import { LF_TEST_PRESETS, LF_TEST_ROLL_ID } from "./lfTestFixtures";
import type { LargeFormatCustomerType, LargeFormatLineData } from "./types";

/** PHOTO PAPER 200G 1.07*75m: preset 30 × 42 = 70 lei (retail; the dealer copy is never used). */
const PHOTO = LF_TEST_ROLL_ID["PHOTO PAPER 200G 1.07*75m"]!;
const P30x42 = LF_TEST_PRESETS.find((p) => p.materialId === PHOTO && p.widthCm === 30 && p.heightCm === 42)!;

function quote(widthCm: number, heightCm: number, customerType: LargeFormatCustomerType, extra: object = {}) {
  return resolveLargeFormatLine({ largeFormatMaterialId: PHOTO, printWidthCm: widthCm, printHeightCm: heightCm, quantity: 1, customerType, ...extra });
}

function line(over: Record<string, unknown>): AdminOrderLineInput {
  return {
    productType: "large_format_print",
    largeFormatMaterialId: PHOTO,
    printWidthCm: 30,
    printHeightCm: 42,
    quantity: 1,
    customerType: "dealer",
    lfSizePresetId: null,
    files: [{ fileName: "1.png", fileUrl: "x/1.png", copies: 1, color: "color", paperType: "large_format" }],
    ...over,
  } as AdminOrderLineInput;
}

describe("retail: custom size on the price list is billed as the preset («прайс главнее»)", () => {
  it("30 × 42 typed = preset 30 × 42 picked = 70", async () => {
    const picked = await quote(30, 42, "retail", { lfSizePresetId: P30x42.id });
    const typed = await quote(30, 42, "retail");
    const turned = await quote(42, 30, "retail");
    expect(picked.totalSellPriceMdl).toBe(70);
    expect(typed.totalSellPriceMdl).toBe(70);
    expect(turned.totalSellPriceMdl).toBe(70);
    expect(typed.largeFormatLineData.sizePresetSnapshot).toMatchObject({ presetId: P30x42.id, unitPriceMdl: 70, customerType: "retail" });
    expect(turned.largeFormatLineData.sizePresetSnapshot?.presetId).toBe(P30x42.id);
    // The entered size stays as typed.
    expect(turned.largeFormatLineData.printWidthCm).toBe(42);
  });

  it("30 × 43 keeps the per-metre price", async () => {
    const off = await quote(30, 43, "retail");
    expect(off.largeFormatLineData.sizePresetSnapshot).toBeUndefined();
    expect(off.totalSellPriceMdl).toBeGreaterThan(0);
    expect(off.totalSellPriceMdl).not.toBe(70);
  });

  it("quantity: preset price × copies", async () => {
    const r = await resolveLargeFormatLine({ largeFormatMaterialId: PHOTO, printWidthCm: 30, printHeightCm: 42, quantity: 3, customerType: "retail" });
    expect(r.totalSellPriceMdl).toBe(210);
  });

  it("can be switched off (roll-up set lines)", async () => {
    const r = await quote(30, 42, "retail", { autoMatchSizePreset: false });
    expect(r.largeFormatLineData.sizePresetSnapshot).toBeUndefined();
  });

  it("family lines are not matched (billed on the family's cheapest roll)", async () => {
    const r = await resolveLargeFormatLine({ materialFamilyKey: "PHOTO PAPER 200G", printWidthCm: 30, printHeightCm: 42, quantity: 1, customerType: "retail" });
    expect(r.largeFormatLineData.sizePresetSnapshot).toBeUndefined();
  });

  it("a matched line is not pooled with other lines of the material", async () => {
    const lines = [
      line({ customerType: "retail" }),
      line({ customerType: "retail", printWidthCm: 50, printHeightCm: 50 }),
      line({ customerType: "retail", printWidthCm: 60, printHeightCm: 45 }),
    ];
    // Without matching, all three photo-paper lines would share one layout.
    expect([...groupLinesForPacking(lines).values()]).toEqual([[0, 1, 2]]);
    const matched = await withMatchedLfSizePresets(lines);
    expect(matched[0]!.lfSizePresetId).toBe(P30x42.id);
    expect(matched[1]).toBe(lines[1]);
    expect([...groupLinesForPacking(matched).values()]).toEqual([[1, 2]]);

    const { resolved, lfLineTotalsMdl } = await resolveOrderLines(lines);
    const d0 = resolved[0]!.largeFormatExtras!.largeFormatLineData as unknown as LargeFormatLineData;
    expect(d0.totalSellPrice).toBe(70);
    expect(d0.sizePresetSnapshot?.presetId).toBe(P30x42.id);
    expect(lfLineTotalsMdl.has(0)).toBe(false);
    expect(lfLineTotalsMdl.has(1)).toBe(true);
  });

  it("order pipeline: 42 × 30 alone = 70", async () => {
    const { resolved } = await resolveOrderLines([line({ printWidthCm: 42, printHeightCm: 30, customerType: "retail" })]);
    const d = resolved[0]!.largeFormatExtras!.largeFormatLineData as unknown as LargeFormatLineData;
    expect(d.totalSellPrice).toBe(70);
    expect(d.sizePresetSnapshot?.presetId).toBe(P30x42.id);
  });
});

describe("dealer: the price list never applies — always per metre (owner rule 2026-12-22)", () => {
  it("30 × 42 typed = 30 × 42 picked from the list = the per-metre price (54), no preset snapshot", async () => {
    const typed = await quote(30, 42, "dealer");
    const picked = await quote(30, 42, "dealer", { lfSizePresetId: P30x42.id });
    const turned = await quote(42, 30, "dealer");
    // Same engine as any custom size (the old «Другой размер» price).
    const custom = await quote(30, 42, "dealer", { autoMatchSizePreset: false });
    expect(typed.totalSellPriceMdl).toBe(54);
    expect(custom.totalSellPriceMdl).toBe(54);
    expect(picked.totalSellPriceMdl).toBe(54);
    expect(turned.totalSellPriceMdl).toBe(54);
    for (const r of [typed, picked, turned]) {
      expect(r.largeFormatLineData.sizePresetSnapshot).toBeUndefined();
      expect(r.largeFormatLineData.customerType).toBe("dealer");
      expect(r.calculatedLinearMeters).toBeGreaterThan(0);
    }
  });

  it("quantity: per-metre price, not preset × copies", async () => {
    const r = await resolveLargeFormatLine({ largeFormatMaterialId: PHOTO, printWidthCm: 30, printHeightCm: 42, quantity: 3, customerType: "dealer", lfSizePresetId: P30x42.id });
    expect(r.largeFormatLineData.sizePresetSnapshot).toBeUndefined();
    expect(r.totalSellPriceMdl).not.toBe(210);
  });

  it("a sent preset id with «Резка по контуру» is ignored for a dealer, an error for retail", async () => {
    const cutLine = (customerType: LargeFormatCustomerType) =>
      resolveLargeFormatLine({
        largeFormatMaterialId: LF_TEST_ROLL_ID["ORACAL MATT 1.27*50m"]!,
        printWidthCm: 10,
        printHeightCm: 10,
        quantity: 10,
        customerType,
        lfSizePresetId: P30x42.id,
        contourCut: { enabled: true, shape: "rect", outline: false },
      });
    const r = await cutLine("dealer");
    expect(r.largeFormatLineData.sizePresetSnapshot).toBeUndefined();
    expect(r.totalSellPriceMdl).toBeGreaterThan(0);
    await expect(cutLine("retail")).rejects.toThrow("lf_contour_cut_with_preset");
  });

  it("never matched before pooling; a sent preset id stays pooled with the material's other lines", async () => {
    const lines = [
      line({}),
      line({ lfSizePresetId: P30x42.id, printWidthCm: 30, printHeightCm: 42 }),
      line({ printWidthCm: 50, printHeightCm: 50 }),
    ];
    const matched = await withMatchedLfSizePresets(lines);
    expect(matched[0]).toBe(lines[0]);
    expect(matched[0]!.lfSizePresetId).toBeNull();
    expect([...groupLinesForPacking(matched).values()]).toEqual([[0, 1, 2]]);

    const { resolved, lfLineTotalsMdl } = await resolveOrderLines(lines);
    for (const i of [0, 1, 2]) {
      const d = resolved[i]!.largeFormatExtras!.largeFormatLineData as unknown as LargeFormatLineData;
      expect(d.sizePresetSnapshot).toBeUndefined();
      expect(lfLineTotalsMdl.has(i)).toBe(true);
    }
    // The two 30 × 42 lines share the layout: the same price whether picked or typed.
    const d0 = resolved[0]!.largeFormatExtras!.largeFormatLineData as unknown as LargeFormatLineData;
    const d1 = resolved[1]!.largeFormatExtras!.largeFormatLineData as unknown as LargeFormatLineData;
    expect(d1.totalSellPrice).toBe(d0.totalSellPrice);
  });

  it("order pipeline: a lone 30 × 42 line with or without the preset id = 54", async () => {
    for (const lfSizePresetId of [null, P30x42.id]) {
      const { resolved } = await resolveOrderLines([line({ lfSizePresetId })]);
      const d = resolved[0]!.largeFormatExtras!.largeFormatLineData as unknown as LargeFormatLineData;
      expect(d.totalSellPrice).toBe(54);
      expect(d.sizePresetSnapshot).toBeUndefined();
    }
  });
});
