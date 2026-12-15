import { describe, expect, it } from "vitest";
import { en } from "@/lib/i18n/en";
import { ru } from "@/lib/i18n/ru";
import {
  defaultLfContourCut,
  lfContourCutLabel,
  lfRollPickQuantity,
  lfSelectionAllowsContourCut,
  lfSelectionFamilyKey,
  withLfContourCutShape,
} from "./lfContourCutWizard";

const mats = [
  { id: "m1", name: "ORACAL MATT 1.27*50m" },
  { id: "m2", name: "ORACAL GLOSS 1.05*50m" },
  { id: "m3", name: "BANNER FRONTLIT 3.2*50m" },
];

describe("contour cut availability", () => {
  it("allows ORACAL MATT / GLOSS by family or by material", () => {
    expect(lfSelectionAllowsContourCut("family:ORACAL MATT", null, mats)).toBe(true);
    expect(lfSelectionAllowsContourCut("material:m2", null, mats)).toBe(true);
    expect(lfSelectionAllowsContourCut(null, "m1", mats)).toBe(true);
    expect(lfSelectionAllowsContourCut("material:m3", null, mats)).toBe(false);
    expect(lfSelectionAllowsContourCut("family:BANNER FRONTLIT", null, mats)).toBe(false);
    expect(lfSelectionAllowsContourCut(null, null, mats)).toBe(false);
    expect(lfSelectionFamilyKey("material:m1", null, mats)).toBe("ORACAL MATT");
  });
});

describe("contour cut draft", () => {
  it("starts along the artwork outline without outline and keeps a radius only for rounded", () => {
    const d = defaultLfContourCut();
    expect(d).toEqual({ enabled: true, shape: "traced", outline: false });
    const r = withLfContourCutShape({ ...d, outline: true }, "rounded");
    expect(r).toEqual({ enabled: true, shape: "rounded", radiusMm: 3, outline: true });
    expect(withLfContourCutShape(r, "traced")).toEqual({ enabled: true, shape: "traced", outline: true });
  });

  it("labels the cut", () => {
    expect(lfContourCutLabel({ enabled: true, shape: "rounded", radiusMm: 2, outline: true }, ru.admin.newOrderPage.lfContourCut)).toBe(
      "Резка по контуру: скруглённый R2 мм · чёрная обводка",
    );
    expect(lfContourCutLabel({ enabled: true, shape: "traced", outline: false }, ru.admin.newOrderPage.lfContourCut)).toBe(
      "Резка по контуру: по контуру картинки",
    );
    expect(lfContourCutLabel({ enabled: true, shape: "rect", outline: true }, en.admin.newOrderPage.lfContourCut)).toBe(
      "Contour cut: rectangle · black outline",
    );
  });
});

describe("lfRollPickQuantity", () => {
  it("picks the roll for one piece on cut lines (as billed), all copies otherwise", () => {
    expect(lfRollPickQuantity(defaultLfContourCut(), 500)).toBe(1);
    expect(lfRollPickQuantity(defaultLfContourCut(), null)).toBe(1);
    expect(lfRollPickQuantity(null, 500)).toBe(500);
    expect(lfRollPickQuantity(undefined, null)).toBeNull();
  });
});
