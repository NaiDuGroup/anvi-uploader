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

/** PHOTO PAPER 200G 1.07*75m: preset 30 × 42 = 70 lei (retail and dealer in the fixture). */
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

describe("custom size on the price list is billed as the preset («прайс главнее»)", () => {
  for (const customerType of ["dealer", "retail"] as const) {
    it(`${customerType}: 30 × 42 typed = preset 30 × 42 picked = 70`, async () => {
      const picked = await quote(30, 42, customerType, { lfSizePresetId: P30x42.id });
      const typed = await quote(30, 42, customerType);
      const turned = await quote(42, 30, customerType);
      expect(picked.totalSellPriceMdl).toBe(70);
      expect(typed.totalSellPriceMdl).toBe(70);
      expect(turned.totalSellPriceMdl).toBe(70);
      expect(typed.largeFormatLineData.sizePresetSnapshot).toMatchObject({ presetId: P30x42.id, unitPriceMdl: 70, customerType });
      expect(turned.largeFormatLineData.sizePresetSnapshot?.presetId).toBe(P30x42.id);
      // The entered size stays as typed.
      expect(turned.largeFormatLineData.printWidthCm).toBe(42);
    });

    it(`${customerType}: 30 × 43 keeps the per-metre price`, async () => {
      const off = await quote(30, 43, customerType);
      expect(off.largeFormatLineData.sizePresetSnapshot).toBeUndefined();
      expect(off.totalSellPriceMdl).toBeGreaterThan(0);
      expect(off.totalSellPriceMdl).not.toBe(70);
    });
  }

  it("quantity: preset price × copies", async () => {
    const r = await resolveLargeFormatLine({ largeFormatMaterialId: PHOTO, printWidthCm: 30, printHeightCm: 42, quantity: 3, customerType: "dealer" });
    expect(r.totalSellPriceMdl).toBe(210);
  });

  it("can be switched off (roll-up set lines)", async () => {
    const r = await quote(30, 42, "dealer", { autoMatchSizePreset: false });
    expect(r.largeFormatLineData.sizePresetSnapshot).toBeUndefined();
  });

  it("family lines are not matched (billed on the family's cheapest roll)", async () => {
    const r = await resolveLargeFormatLine({ materialFamilyKey: "PHOTO PAPER 200G", printWidthCm: 30, printHeightCm: 42, quantity: 1, customerType: "dealer" });
    expect(r.largeFormatLineData.sizePresetSnapshot).toBeUndefined();
  });

  it("a matched line is not pooled with other lines of the material", async () => {
    const lines = [line({}), line({ printWidthCm: 50, printHeightCm: 50 }), line({ printWidthCm: 60, printHeightCm: 45 })];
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

  it("order pipeline: 42 × 30 alone = 70 for dealer and retail", async () => {
    for (const customerType of ["dealer", "retail"] as const) {
      const { resolved } = await resolveOrderLines([line({ printWidthCm: 42, printHeightCm: 30, customerType })]);
      const d = resolved[0]!.largeFormatExtras!.largeFormatLineData as unknown as LargeFormatLineData;
      expect(d.totalSellPrice).toBe(70);
    }
  });
});
