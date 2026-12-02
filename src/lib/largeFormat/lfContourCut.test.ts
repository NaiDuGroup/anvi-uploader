import { describe, expect, it } from "vitest";
import { parseProductionCostsJson } from "@/lib/accounting/types";
import {
  isLfContourCutFamily,
  LF_CONTOUR_CUT_MIN_SIDE_MM,
  lfContourCutMaxPieceMm,
  lfContourCutPieceIssue,
  lfContourCutFeeMdl,
  lfContourCutFeeRates,
  lfContourCutPiecePerimeterMm,
  lfContourCutSummaryRu,
  parseLfContourCutInput,
  quoteLfContourCut,
  storedLfContourCutInput,
  withLfContourCutFee,
} from "./lfContourCut";
import { applyLfLineExtras } from "./lfLineExtras";
import { analyticContourPath } from "./contourGeometry";
import type { LargeFormatLineData } from "./types";

const prod = parseProductionCostsJson({});
const rounded = { enabled: true as const, shape: "rounded" as const, radiusMm: 3, outline: false };

describe("contour cut settings", () => {
  it("defaults: retail 20 per frame / 1.5 per m / min 50; dealer 13 / 1 / min 35; frame 1000 mm", () => {
    expect(prod.lfContourCutFrameLengthMm).toBe(1000);
    expect(lfContourCutFeeRates(prod, "retail")).toEqual({ minMdl: 50, perFrameMdl: 20, perMeterMdl: 1.5 });
    expect(lfContourCutFeeRates(prod, "dealer")).toEqual({ minMdl: 35, perFrameMdl: 13, perMeterMdl: 1 });
    // Missing keys on a hand-built config fall back to the defaults too.
    expect(lfContourCutFeeRates({}, "dealer").perFrameMdl).toBe(13);
  });

  it("stored values win, 0 included", () => {
    const p = parseProductionCostsJson({ lfContourCutRetailMinMdl: 0, lfContourCutRetailPerFrameMdl: 60, lfContourCutFrameLengthMm: 1200 });
    expect(lfContourCutFeeRates(p, "retail")).toEqual({ minMdl: 0, perFrameMdl: 60, perMeterMdl: 1.5 });
    expect(p.lfContourCutFrameLengthMm).toBe(1200);
  });
});

describe("fee", () => {
  it("max(min, frames × perFrame + metres × perMetre)", () => {
    expect(lfContourCutFeeMdl(0, 2, { minMdl: 50, perFrameMdl: 20, perMeterMdl: 1.5 })).toBe(50);
    expect(lfContourCutFeeMdl(7, 134.4, { minMdl: 50, perFrameMdl: 20, perMeterMdl: 1.5 })).toBe(342);
  });

  it("perimeter: rect inset 0.3, rounded R3 → arc radius 2.7", () => {
    expect(lfContourCutPiecePerimeterMm(100, 35, { shape: "rect" })).toBeCloseTo(2 * (99.4 + 34.4), 6);
    const r = 2.7;
    expect(lfContourCutPiecePerimeterMm(100, 35, rounded)).toBeCloseTo(2 * (99.4 + 34.4) - 8 * r + 2 * Math.PI * r, 6);
    expect(lfContourCutPiecePerimeterMm(100, 35, { shape: "rect", insetMm: 0 })).toBe(270);
  });

  it("500 × 100×35 R3: 7 frames = 2.59 m of roll, retail fee and dealer fee", () => {
    const q = quoteLfContourCut({ printWidthCm: 10, printHeightCm: 3.5, quantity: 500, customerType: "retail", input: rounded, prod })!;
    expect(q.frames).toBe(7);
    expect(q.linearMeters).toBeCloseTo(2.59, 6);
    const perPiece = lfContourCutPiecePerimeterMm(100, 35, rounded);
    expect(q.contourMeters).toBeCloseTo((perPiece * 500) / 1000, 3);
    expect(q.feeMdl).toBe(Math.round(7 * 20 + q.contourMeters * 1.5));
    const d = quoteLfContourCut({ printWidthCm: 10, printHeightCm: 3.5, quantity: 500, customerType: "dealer", input: rounded, prod })!;
    expect(d.feeMdl).toBe(Math.round(7 * 13 + d.contourMeters * 1));
  });

  it("500 stickers 100×35 rounded R3.83 inset 0.3: 7 frames, ~131 m of cut, retail ≈ 140 + 196 lei", () => {
    const cut = { enabled: true as const, shape: "rounded" as const, radiusMm: 3.83, insetMm: 0.3, outline: false };
    const q = quoteLfContourCut({ printWidthCm: 10, printHeightCm: 3.5, quantity: 500, customerType: "retail", input: cut, prod })!;
    expect(q.frames).toBe(7);
    // Per piece: 2 × (99.4 + 34.4) − 8 × 3.53 + 2π × 3.53 ≈ 261.5 mm.
    expect(q.contourMeters).toBeGreaterThan(128);
    expect(q.contourMeters).toBeLessThan(137);
    expect(q.feeMdl).toBe(Math.round(7 * 20 + q.contourMeters * 1.5));
    expect(q.feeMdl).toBeGreaterThan(330);
    expect(q.feeMdl).toBeLessThan(350);
    const d = quoteLfContourCut({ printWidthCm: 10, printHeightCm: 3.5, quantity: 500, customerType: "dealer", input: cut, prod })!;
    expect(d.feeMdl).toBe(Math.round(7 * 13 + d.contourMeters * 1));
  });

  it("minimum applies when perFrame / perMetre are small", () => {
    const p = parseProductionCostsJson({ lfContourCutRetailPerFrameMdl: 1, lfContourCutDealerPerFrameMdl: 1 });
    const q = quoteLfContourCut({ printWidthCm: 5, printHeightCm: 5, quantity: 1, customerType: "retail", input: rounded, prod: p })!;
    expect(q.feeMdl).toBe(50);
    const d = quoteLfContourCut({ printWidthCm: 5, printHeightCm: 5, quantity: 1, customerType: "dealer", input: rounded, prod: p })!;
    expect(d.feeMdl).toBe(35);
  });

  it("piece larger than the frame → null", () => {
    expect(quoteLfContourCut({ printWidthCm: 40, printHeightCm: 40, quantity: 1, customerType: "retail", input: rounded, prod })).toBeNull();
  });
});

describe("line data", () => {
  const base = {
    materialSnapshot: { id: "m", name: "ORACAL MATT 1.27*50m" },
    printWidthCm: 10,
    printHeightCm: 3.5,
    quantity: 75,
    customerType: "retail",
    calculatedLinearMeters: 0.37,
    materialCost: 30,
    materialSellPrice: 100,
    printSellPrice: 0,
    totalSellPrice: 100,
    estimatedProfit: 70,
    totalDirectCostMdl: 30,
  } as unknown as LargeFormatLineData;

  it("adds the fee on top and records frames / metres / fee", () => {
    const q = quoteLfContourCut({ printWidthCm: 10, printHeightCm: 3.5, quantity: 75, customerType: "retail", input: rounded, prod })!;
    const out = withLfContourCutFee(base, rounded, q);
    expect(out.totalSellPrice).toBe(100 + q.feeMdl);
    expect(out.estimatedProfit).toBe(100 + q.feeMdl - 30);
    expect(out.contourCut).toMatchObject({ shape: "rounded", radiusMm: 3, frames: 1, feeMdl: q.feeMdl });
    expect(lfContourCutSummaryRu(out.contourCut)).toBe("резка по контуру (скругл. R3 мм, 1 рамка)");
    expect(lfContourCutSummaryRu({ ...out.contourCut!, radiusMm: 3.83 })).toBe("резка по контуру (скругл. R3,83 мм, 1 рамка)");
    expect(storedLfContourCutInput(out.contourCut)).toEqual(rounded);
    // Extras logic untouched for a cut line without extras.
    expect(applyLfLineExtras(out, null)).toEqual({ ok: true, data: out });
  });
});

describe("input", () => {
  it("parses valid options only", () => {
    expect(parseLfContourCutInput({ enabled: true, shape: "traced", outline: true, insetMm: 0.3 })).toEqual({
      enabled: true,
      shape: "traced",
      outline: true,
      insetMm: 0.3,
    });
    expect(parseLfContourCutInput({ enabled: false, shape: "rect", outline: false })).toBeNull();
    expect(parseLfContourCutInput({ enabled: true, shape: "star", outline: false })).toBeNull();
    expect(parseLfContourCutInput(null)).toBeNull();
  });

  it("ORACAL MATT / GLOSS only", () => {
    expect(isLfContourCutFamily("ORACAL MATT")).toBe(true);
    expect(isLfContourCutFamily("ORACAL MATT 1.27*50m")).toBe(true);
    expect(isLfContourCutFamily("ORACAL GLOSS 1.05*50m")).toBe(true);
    expect(isLfContourCutFamily("BANNER MATT 1.37*50m")).toBe(false);
    expect(isLfContourCutFamily("PHOTO PAPER 200G 1.07*75m")).toBe(false);
  });
});

describe("cut piece size checks (QA bug 3 / C)", () => {
  it("max piece = frame − 2 × 20 mm keep-out: 330 × 960 for 370 × 1000", () => {
    expect(lfContourCutMaxPieceMm()).toEqual({ widthMm: 330, heightMm: 960 });
    expect(lfContourCutMaxPieceMm(1200)).toEqual({ widthMm: 330, heightMm: 1160 });
  });

  it("flags too small, inset too large and too big (either way round)", () => {
    expect(LF_CONTOUR_CUT_MIN_SIDE_MM).toBe(5);
    expect(lfContourCutPieceIssue(100, 35, {})).toBeNull();
    expect(lfContourCutPieceIssue(4.9, 35, {})).toBe("lf_contour_cut_too_small");
    expect(lfContourCutPieceIssue(10, 35, { insetMm: 4.6 })).toBe("lf_contour_cut_inset_too_large");
    expect(lfContourCutPieceIssue(10, 35, { insetMm: 4 })).toBeNull();
    expect(lfContourCutPieceIssue(960, 330, {})).toBeNull();
    expect(lfContourCutPieceIssue(2000, 1000, {})).toBe("lf_contour_cut_does_not_fit");
    expect(lfContourCutPieceIssue(331, 961, {})).toBe("lf_contour_cut_does_not_fit");
  });

  it("perimeter and contour never invert when the inset is too large (old lines)", () => {
    const p = lfContourCutPiecePerimeterMm(6, 6, { shape: "rounded", radiusMm: 50, insetMm: 5 });
    expect(p).toBeGreaterThan(0);
    expect(p).toBeLessThan(2 * Math.PI * 0.6);
    const ops = analyticContourPath(6, 6, { shape: "rect", insetMm: 5 }, "cut");
    const xs = ops.flatMap((o) => (o.op === "Z" ? [] : [o.x]));
    expect(Math.min(...xs)).toBeLessThan(Math.max(...xs));
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...xs)).toBeLessThanOrEqual(6);
  });
});
