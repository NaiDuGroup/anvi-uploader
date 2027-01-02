import { describe, expect, it } from "vitest";
import { cabinetLfFinishingProblem, cabinetLfLineFields, type CabinetLfRow } from "./cabinetLfLine";
import { withLfEyeletsMode, withLfHem } from "./lfFinishingWizard";

const row: CabinetLfRow = {
  selectionValue: "material:m1",
  presetId: null,
  widthStr: "200",
  heightStr: "100",
  quantityStr: "2",
  lfExtras: null,
  lfEyeletsPick: null,
};
const BANNER = "BANNER MATT 1.37*50m";

describe("cabinet large-format line fields", () => {
  it("material or family, size, quantity; no finishing key without finishing", () => {
    expect(cabinetLfLineFields(row)).toEqual({
      largeFormatMaterialId: "m1",
      printWidthCm: 200,
      printHeightCm: 100,
      quantity: 2,
      lfSizePresetId: null,
    });
    expect(cabinetLfLineFields({ ...row, selectionValue: "family:ORACAL MATT" })).toMatchObject({ materialFamilyKey: "ORACAL MATT" });
    // Asked, nothing chosen: said so.
    expect(cabinetLfLineFields({ ...row, ...withLfEyeletsMode(row, "none") })?.lfFinishing).toEqual({});
  });

  it("carries the chosen finishing", () => {
    const corners = { ...row, ...withLfEyeletsMode({ ...row, ...withLfHem(row, true) }, "corners") };
    expect(cabinetLfLineFields(corners)?.lfFinishing).toEqual({ hem: true, eyelets: { mode: "corners" } });
  });

  it("is null while something is not filled in", () => {
    for (const bad of [{ selectionValue: null }, { widthStr: "" }, { heightStr: "0" }, { heightStr: "Infinity" }, { quantityStr: "" }]) {
      expect(cabinetLfLineFields({ ...row, ...bad })).toBeNull();
    }
  });
});

describe("cabinet eyelet question", () => {
  it("is asked for the outdoor banner only, until answered", () => {
    expect(cabinetLfFinishingProblem(row, BANNER)).toBe("eyelets_required");
    expect(cabinetLfFinishingProblem(withLfEyeletsMode(row, "count"), BANNER)).toBe("eyelet_count");
    expect(cabinetLfFinishingProblem(withLfEyeletsMode(row, "none"), BANNER)).toBeNull();
    expect(cabinetLfFinishingProblem(row, "ORACAL MATT 1.27*50m")).toBeNull();
    expect(cabinetLfFinishingProblem(row, null)).toBeNull();
  });
});
