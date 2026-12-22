import { describe, expect, it } from "vitest";
import { lfLineSummaryPartsFromRaw } from "./lfLineSummaryLabel";

describe("lfLineSummaryPartsFromRaw", () => {
  it("returns null for invalid input", () => {
    expect(lfLineSummaryPartsFromRaw(null)).toBeNull();
    expect(lfLineSummaryPartsFromRaw({})).toBeNull();
  });

  it("extracts material, size and quantity from frozen line JSON", () => {
    expect(
      lfLineSummaryPartsFromRaw({
        materialSnapshot: { name: "Panza din bumbac 1.07*20m" },
        printWidthCm: 60,
        printHeightCm: 90,
        quantity: 2,
      }),
    ).toEqual({
      materialName: "Panza din bumbac 1.07*20m",
      extrasRu: null,
      widthCm: 60,
      heightCm: 90,
      quantity: 2,
    });
  });

  it("carries the chosen «Резка по контуру» (no fee / frames) for the dealer cabinet", () => {
    const parts = lfLineSummaryPartsFromRaw({
      materialSnapshot: { name: "ORACAL MATT 1.05*50" },
      printWidthCm: 5,
      printHeightCm: 5,
      quantity: 40,
      contourCut: { enabled: true, shape: "rounded", radiusMm: 3, outline: false, frames: 1, feeMdl: 35, contourMeters: 7.9 },
    });
    expect(parts?.contourCut).toEqual({ enabled: true, shape: "rounded", radiusMm: 3, outline: false });
    expect(parts?.extrasRu).toContain("резка по контуру");
  });
});
