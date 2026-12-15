import { describe, expect, it } from "vitest";
import { ru } from "@/lib/i18n/ru";
import { lfSelectionMaterialFields } from "@/lib/largeFormat/lfMaterialFamilyUi";
import { lfContourCutPieceMessage, reTickedLfContourCut } from "./lfContourCutWizard";

const c = ru.admin.newOrderPage.lfContourCut;
const cut = { enabled: true as const, shape: "rect" as const, outline: false };

describe("wizard: edit payload material (QA bug 1)", () => {
  it("a family row sends the family key, a roll row its roll id", () => {
    expect(lfSelectionMaterialFields("family:ORACAL MATT", "roll-162")).toEqual({ materialFamilyKey: "ORACAL MATT" });
    expect(lfSelectionMaterialFields("material:roll-127", "roll-127")).toEqual({ largeFormatMaterialId: "roll-127" });
    expect(lfSelectionMaterialFields(null, "roll-127")).toEqual({ largeFormatMaterialId: "roll-127" });
    expect(lfSelectionMaterialFields(null, null)).toEqual({});
  });
});

describe("wizard: cut-specific size messages (QA C / bug 3)", () => {
  it("too big for the frame: 33×96 cm in a 37×100 cm frame, suggests turning the cut off", () => {
    const m = lfContourCutPieceMessage(200, 100, cut, c);
    expect(m).toContain("33×96 см");
    expect(m).toContain("37×100 см");
    expect(m).toContain("Резка по контуру");
    // A longer frame setting allows a longer piece.
    expect(lfContourCutPieceMessage(33, 110, cut, c, { lfContourCutFrameLengthMm: 1200 })).toBeNull();
  });

  it("too small / inset too large; fine sizes give no message", () => {
    expect(lfContourCutPieceMessage(0.3, 3, cut, c)).toContain("5 мм");
    expect(lfContourCutPieceMessage(0.8, 3, { ...cut, insetMm: 4 }, c)).toContain("3,5 мм");
    expect(lfContourCutPieceMessage(10, 3.5, cut, c)).toBeNull();
    expect(lfContourCutPieceMessage(Number.NaN, 3.5, cut, c)).toBeNull();
  });
});

describe("wizard: re-ticking the cut keeps the last settings (QA D)", () => {
  it("row's last settings, else the session's, else the default (along the artwork outline)", () => {
    const rounded = { enabled: true as const, shape: "rounded" as const, radiusMm: 7, insetMm: 1, outline: true };
    expect(reTickedLfContourCut(rounded, null)).toEqual(rounded);
    expect(reTickedLfContourCut(null, rounded)).toEqual(rounded);
    expect(reTickedLfContourCut(null, null)).toEqual({ ...cut, shape: "traced" });
  });
});
