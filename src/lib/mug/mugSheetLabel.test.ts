import { describe, expect, it } from "vitest";
import { computeMugSheetPlacement, type MugSheetPlacement } from "./composeMugSheetPng";
import {
  MUG_LABEL_EDGE_MIN_MM,
  MUG_LABEL_PREMIRROR,
  fitMugNameToWidth,
  fitTextToWidth,
  mmToPx,
  mugBoxWithTabRect,
  mugLabelTabs,
  mugLabelText,
  mugSideTabLine,
  type MugLabelSource,
} from "./mugSheetLabel";

const src = (over: Partial<MugLabelSource> = {}): MugLabelSource => ({
  orderNumber: 11741,
  lineIndex: 2,
  clientName: "Иван Петров",
  isDealerOrder: false,
  dealerName: null,
  mugName: "Кружка белая 330 мл",
  copyIndex: 1,
  copyTotal: 1,
  ...over,
});

/** One character = one unit wide. */
const byChars = (s: string) => s.length;

describe("mugLabelText", () => {
  it("retail order: «#order client» as the big line", () => {
    expect(mugLabelText(src())).toEqual({
      title: "#11741 Иван Петров",
      mugName: "Кружка белая 330 мл",
      copy: "1 из 1",
      ref: "#11741.2",
    });
  });

  it("retail order without a name: just the order number", () => {
    expect(mugLabelText(src({ clientName: null })).title).toBe("#11741");
    expect(mugLabelText(src({ clientName: "  " })).title).toBe("#11741");
  });

  it("dealer order: the dealer's name in capitals, whatever the end client is", () => {
    const t = mugLabelText(src({ isDealerOrder: true, dealerName: "Сувенир  Плюс srl", clientName: "Мария" }));
    expect(t.title).toBe("СУВЕНИР ПЛЮС SRL");
    expect(t.ref).toBe("#11741.2");
  });

  it("dealer order without a dealer name falls back to the client name, then «ДИЛЕР»", () => {
    expect(mugLabelText(src({ isDealerOrder: true, dealerName: null, clientName: "Мария" })).title).toBe("МАРИЯ");
    expect(mugLabelText(src({ isDealerOrder: true, dealerName: "", clientName: null })).title).toBe("ДИЛЕР");
  });

  it("copy «i из n», kept inside 1…n", () => {
    expect(mugLabelText(src({ copyIndex: 2, copyTotal: 3 })).copy).toBe("2 из 3");
    expect(mugLabelText(src({ copyIndex: 9, copyTotal: 3 })).copy).toBe("3 из 3");
    expect(mugLabelText(src({ copyIndex: 0, copyTotal: 0 })).copy).toBe("1 из 1");
  });

  it("an empty mug name says «Кружка»", () => {
    expect(mugLabelText(src({ mugName: " " })).mugName).toBe("Кружка");
  });
});

describe("fitTextToWidth", () => {
  it("leaves text that fits alone", () => {
    expect(fitTextToWidth("ABCDEF", 6, byChars)).toBe("ABCDEF");
  });
  it("cuts with an ellipsis to the width", () => {
    expect(fitTextToWidth("ABCDEFGHIJ", 6, byChars)).toBe("ABCDE…");
    expect(fitTextToWidth("ABC DEFGHIJ", 5, byChars)).toBe("ABC…");
  });
  it("gives «…» or nothing when the room is tiny", () => {
    expect(fitTextToWidth("ABCDEF", 1, byChars)).toBe("…");
    expect(fitTextToWidth("ABCDEF", 0, byChars)).toBe("");
  });
});

describe("fitMugNameToWidth", () => {
  it("keeps the volume at the end", () => {
    expect(fitMugNameToWidth("Маленькая белая кружка 180 мл", 23, byChars)).toBe("Маленькая белая… 180 мл");
  });
  it("names without a volume are cut as usual", () => {
    expect(fitMugNameToWidth("Кружка хамелеон чёрная", 10, byChars)).toBe("Кружка ха…");
  });
});

describe("mugSideTabLine", () => {
  const label = mugLabelText(src({ isDealerOrder: true, dealerName: "Color Cloud", mugName: "Маленькая белая кружка 180 мл", copyIndex: 1, copyTotal: 4 }));

  it("everything when it fits", () => {
    expect(mugSideTabLine(label, 200, byChars, byChars)).toEqual({
      title: "COLOR CLOUD",
      rest: " · Маленькая белая кружка 180 мл · 1 из 4 · #11741.2",
    });
  });
  it("shortens the mug name before the dealer name", () => {
    const line = mugSideTabLine(label, 50, byChars, byChars);
    expect(line.title).toBe("COLOR CLOUD");
    expect(line.rest).toMatch(/ · .+… 180 мл · 1 из 4 · #11741\.2$/);
    expect((line.title + line.rest).length).toBeLessThanOrEqual(50);
  });
  it("drops the mug name, then shortens the title; copy and order line always stay", () => {
    const line = mugSideTabLine(label, 25, byChars, byChars);
    expect(line.rest).toBe(" · 1 из 4 · #11741.2");
    expect(line.title).toBe("COLO…");
  });
});

// ─── Tab geometry on the three sheet kinds ──────────────────────────────────

const STD = { widthCm: 21, heightCm: 9.6 };
const SMALL = { widthCm: 17, heightCm: 7 };

function checkTabs(placement: MugSheetPlacement) {
  const tabs = mugLabelTabs(placement);
  expect(tabs).toHaveLength(placement.slots.length);
  const boxes = placement.slots.map((s) => ({ x: s.cutXPx, y: s.cutYPx, w: s.cutWidthPx, h: s.cutHeightPx }));
  tabs.forEach((tab, i) => {
    expect(tab).not.toBeNull();
    const t = tab!;
    // Inside the sheet.
    expect(t.x).toBeGreaterThanOrEqual(0);
    expect(t.y).toBeGreaterThanOrEqual(0);
    expect(t.x + t.width).toBeLessThanOrEqual(placement.sheetWidthPx);
    expect(t.y + t.height).toBeLessThanOrEqual(placement.sheetHeightPx);
    // Outside every cut box (touching its own box's edge is fine).
    for (const b of boxes) {
      const overlapX = t.x < b.x + b.w && b.x < t.x + t.width;
      const overlapY = t.y < b.y + b.h && b.y < t.y + t.height;
      expect(overlapX && overlapY).toBe(false);
    }
    // No two tabs overlap.
    tabs.forEach((other, j) => {
      if (j === i || !other) return;
      const ox = t.x < other.x + other.width && other.x < t.x + t.width;
      const oy = t.y < other.y + other.height && other.y < t.y + t.height;
      expect(ox && oy).toBe(false);
    });
    // Attached to its own box along a full edge: box + tab is one rectangle.
    const b = boxes[i]!;
    const all = mugBoxWithTabRect({ x: b.x, y: b.y, width: b.w, height: b.h }, t);
    expect(all.width * all.height).toBe(b.w * b.h + t.width * t.height);
  });
  return tabs as NonNullable<(typeof tabs)[number]>[];
}

describe("mugLabelTabs", () => {
  it("standard 21 × 9.6, two up: 98 × 12 mm tabs above the boxes, ≥ 3 mm from the paper edge", () => {
    const placement = computeMugSheetPlacement({ sizes: [STD, STD] });
    const tabs = checkTabs(placement);
    for (const [i, t] of tabs.entries()) {
      expect(t.side).toBe("top");
      expect(t.width).toBe(placement.slots[i]!.cutWidthPx); // 1157 px = 98 mm
      expect(t.height).toBe(mmToPx(12, 300)); // 142 px
      expect(t.y + t.height).toBe(placement.slots[i]!.cutYPx);
      expect(t.y).toBeGreaterThanOrEqual(mmToPx(MUG_LABEL_EDGE_MIN_MM, 300));
    }
    expect(tabs.map((t) => [t.x, t.y, t.width, t.height])).toEqual([
      [71, 194, 1157, 142],
      [1252, 194, 1157, 142],
    ]);
  });

  it("a lone standard mug on a tail sheet gets its tab too", () => {
    const tabs = checkTabs(computeMugSheetPlacement({ sizes: [STD] }));
    expect(tabs[0]!.side).toBe("top");
  });

  it("small 17 × 7, four up: thin tabs on the side strip, 1.5 mm from the paper edge, four per sheet", () => {
    const placement = computeMugSheetPlacement({ sizes: [SMALL, SMALL, SMALL, SMALL] });
    expect(placement.slots).toHaveLength(4);
    const tabs = checkTabs(placement);
    for (const [i, t] of tabs.entries()) {
      expect(t.side).toBe("left");
      expect(t.x).toBe(mmToPx(1.5, 300)); // 18 px
      expect(t.x + t.width).toBe(placement.slots[i]!.cutXPx);
      expect(t.height).toBe(placement.slots[i]!.cutHeightPx); // 850 px = 72 mm
    }
    expect(tabs[0]!.width).toBe(41); // ≈ 3.5 mm
  });

  it("mixed 21 × 9.6 + 17 × 7: both tabs above their boxes", () => {
    const placement = computeMugSheetPlacement({ sizes: [STD, SMALL] });
    expect(placement.mixed).toBe(true);
    const tabs = checkTabs(placement);
    expect(tabs.map((t) => t.side)).toEqual(["top", "top"]);
    expect(tabs.map((t) => t.width)).toEqual(placement.slots.map((s) => s.cutWidthPx));
    for (const t of tabs) expect(t.y).toBeGreaterThanOrEqual(mmToPx(MUG_LABEL_EDGE_MIN_MM, 300));
  });

  it("the cut boxes themselves do not move", () => {
    const before = computeMugSheetPlacement({ sizes: [SMALL, SMALL, SMALL, SMALL] });
    mugLabelTabs(before);
    expect(computeMugSheetPlacement({ sizes: [SMALL, SMALL, SMALL, SMALL] })).toEqual(before);
  });
});

describe("pre-mirroring", () => {
  it("is on: the Epson driver mirrors the whole page", () => {
    expect(MUG_LABEL_PREMIRROR).toBe(true);
  });
});
