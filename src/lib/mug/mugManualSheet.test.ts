import { describe, expect, it } from "vitest";
import {
  MUG_MANUAL_PRESETS,
  guessMugSizeIndex,
  groupMugSizes,
  mugOneSheetCapacities,
  mugOneSheetMaxFiles,
  mugSizesFitOneSheet,
} from "./mugManualSheet";
import { computeMugSheetPlacement } from "./composeMugSheetPng";

const STD = { widthCm: 21, heightCm: 9.6 };
const SMALL = { widthCm: 17, heightCm: 7 };
const PRESETS = MUG_MANUAL_PRESETS.map((p) => p.size);

describe("guessMugSizeIndex", () => {
  it("tells a standard file from a 180 ml one by aspect", () => {
    // 21 × 9.6 cm at 300 dpi = 2480 × 1134 px; 17 × 7 = 2008 × 827 px.
    expect(guessMugSizeIndex(2480, 1134, PRESETS)).toBe(0);
    expect(guessMugSizeIndex(2008, 827, PRESETS)).toBe(1);
    expect(guessMugSizeIndex(2100, 960, PRESETS)).toBe(0);
    expect(guessMugSizeIndex(1700, 700, PRESETS)).toBe(1);
  });

  it("also knows a file that stands (the design turned 90°)", () => {
    expect(guessMugSizeIndex(1134, 2480, PRESETS)).toBe(0);
    expect(guessMugSizeIndex(827, 2008, PRESETS)).toBe(1);
    expect(guessMugSizeIndex(1000, 2300, PRESETS)).toBe(-1);
  });

  it("returns -1 for other shapes and bad sizes", () => {
    expect(guessMugSizeIndex(1000, 1000, PRESETS)).toBe(-1);
    expect(guessMugSizeIndex(2300, 1000, PRESETS)).toBe(-1); // 2.3: between the two
    expect(guessMugSizeIndex(0, 100, PRESETS)).toBe(-1);
    expect(guessMugSizeIndex(100, 0, PRESETS)).toBe(-1);
  });

  it("picks the closest of several candidates within tolerance", () => {
    const custom = { widthCm: 20, heightCm: 9 }; // 2.222
    expect(guessMugSizeIndex(2000, 900, [...PRESETS, custom])).toBe(2);
    expect(guessMugSizeIndex(2100, 960, [...PRESETS, custom])).toBe(0);
  });
});

describe("mugSizesFitOneSheet", () => {
  it("one size: today's capacity (2 standard, 4 small)", () => {
    expect(mugSizesFitOneSheet([STD])).toBe(true);
    expect(mugSizesFitOneSheet([STD, STD])).toBe(true);
    expect(mugSizesFitOneSheet([STD, STD, STD])).toBe(false);
    expect(mugSizesFitOneSheet([SMALL, SMALL, SMALL, SMALL])).toBe(true);
    expect(mugSizesFitOneSheet([SMALL, SMALL, SMALL, SMALL, SMALL])).toBe(false);
  });

  it("standard + small: at most one of each", () => {
    expect(mugSizesFitOneSheet([STD, SMALL])).toBe(true);
    expect(mugSizesFitOneSheet([SMALL, STD])).toBe(true);
    expect(mugSizesFitOneSheet([STD, SMALL, SMALL])).toBe(false);
    expect(mugSizesFitOneSheet([STD, STD, SMALL])).toBe(false);
  });

  it("empty fits; a size bigger than A4 never does", () => {
    expect(mugSizesFitOneSheet([])).toBe(true);
    expect(mugSizesFitOneSheet([{ widthCm: 40, heightCm: 25 }])).toBe(false);
  });

  it("agrees with the composer: whatever fits can be placed", () => {
    for (const sizes of [[STD, SMALL], [SMALL, STD], [STD, STD], [SMALL, SMALL, SMALL]]) {
      expect(mugSizesFitOneSheet(sizes)).toBe(true);
      expect(() => computeMugSheetPlacement({ sizes })).not.toThrow();
    }
  });
});

describe("mugOneSheetCapacities / mugOneSheetMaxFiles", () => {
  it("lists the arrangements of standard + small", () => {
    expect(mugOneSheetCapacities([STD, SMALL])).toEqual([[2, 0], [0, 4], [1, 1]]);
  });

  it("gives the counter's max for the current files", () => {
    expect(mugOneSheetMaxFiles([])).toBe(2);
    expect(mugOneSheetMaxFiles([], SMALL)).toBe(4);
    expect(mugOneSheetMaxFiles([STD])).toBe(2);
    expect(mugOneSheetMaxFiles([SMALL])).toBe(4);
    expect(mugOneSheetMaxFiles([STD, SMALL])).toBe(2);
    expect(mugOneSheetMaxFiles([STD, SMALL, SMALL])).toBe(0);
  });

  it("groups sizes by their key", () => {
    expect(groupMugSizes([STD, SMALL, { widthCm: 21, heightCm: 9.6 }])).toEqual({
      sizes: [STD, SMALL],
      counts: [2, 1],
    });
  });
});
