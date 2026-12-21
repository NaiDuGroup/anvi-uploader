import { describe, expect, it } from "vitest";
import {
  computeMugSheetPlacement,
  mugMixedSheetCapacities,
  mugSheetCapacity,
  type MugPrintSizeCm,
  type MugSheetPlacement,
} from "./composeMugSheetPng";
import {
  MUG_LABEL_EDGE_MIN_MM,
  MUG_LABEL_PREMIRROR,
  drawMugLabelTabContent,
  fitMugNameToWidth,
  fitTextToWidth,
  mmToPx,
  mugBoxWithTabRect,
  mugLabelTabs,
  mugLabelText,
  mugSideTabLine,
  mugUnlabeledCount,
  type MugLabelTab,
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

function checkTabs(placement: MugSheetPlacement, allowMissing = false) {
  const tabs = mugLabelTabs(placement);
  expect(tabs).toHaveLength(placement.slots.length);
  const boxes = placement.slots.map((s) => ({ x: s.cutXPx, y: s.cutYPx, w: s.cutWidthPx, h: s.cutHeightPx }));
  tabs.forEach((tab, i) => {
    if (!allowMissing) expect(tab).not.toBeNull();
    if (!tab) return;
    const t = tab;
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

  it("a lone small mug sits at the top of the sheet with its full tab right below it", () => {
    const placement = computeMugSheetPlacement({ sizes: [SMALL] });
    const tab = checkTabs(placement)[0]!;
    expect(tab.side).toBe("bottom");
    // Everything within the top 9 cm of the A4, so an offcut is enough.
    const slot = placement.slots[0]!;
    expect(slot.cutYPx).toBe(18);
    expect(tab.y + tab.height).toBeLessThan(mmToPx(90, 300));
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

/**
 * Every mug print size in the catalog (read from a prod copy, 2026-12-20:
 * stock items of the mug categories + `mug_products` + order line
 * snapshots): 21 × 9.6 (65 items), 21 × 7 (CMT), 17 × 7 (MC001), 17 × 7.5
 * (HM-500, inactive).
 */
const CATALOG_SIZES: MugPrintSizeCm[] = [STD, { widthCm: 21, heightCm: 7 }, SMALL, { widthCm: 17, heightCm: 7.5 }];

describe("every catalog mug gets a tab on every sheet", () => {
  for (const size of CATALOG_SIZES) {
    const capacity = mugSheetCapacity(size);
    for (let count = 1; count <= capacity; count += 1) {
      it(`${size.widthCm} × ${size.heightCm}, ${count} of ${capacity} on the sheet`, () => {
        checkTabs(computeMugSheetPlacement({ sizes: Array.from({ length: count }, () => size) }));
      });
    }
  }

  it("mixed sheets of any two catalog sizes", () => {
    for (const a of CATALOG_SIZES) {
      for (const b of CATALOG_SIZES) {
        if (a === b) continue;
        for (const cap of mugMixedSheetCapacities([a, b])) {
          const sizes = [...Array.from({ length: cap[0]! }, () => a), ...Array.from({ length: cap[1]! }, () => b)];
          checkTabs(computeMugSheetPlacement({ sizes }));
        }
      }
    }
  });

  it("17 × 7.5 (three stacked): top tab, side tab, bottom tab", () => {
    const sizes = Array.from({ length: 3 }, () => ({ widthCm: 17, heightCm: 7.5 }));
    expect(checkTabs(computeMugSheetPlacement({ sizes })).map((t) => t.side)).toEqual(["top", "left", "bottom"]);
  });

  it("17.5 × 7 (side strip 2.5 mm): last-resort thin side tabs, none left out", () => {
    const sizes = Array.from({ length: 4 }, () => ({ widthCm: 17.5, heightCm: 7 }));
    const tabs = checkTabs(computeMugSheetPlacement({ sizes }));
    for (const t of tabs) {
      expect(["left", "right"]).toContain(t.side);
      const toEdge = t.side === "left" ? t.x : 2480 - (t.x + t.width);
      expect(toEdge).toBe(mmToPx(0.5, 300));
      expect(t.width).toBeGreaterThanOrEqual(mmToPx(1.5, 300));
    }
  });

  it("a size with no room at all is counted, not silent (18 × 8: the middle of three)", () => {
    const placement = computeMugSheetPlacement({ sizes: Array.from({ length: 3 }, () => ({ widthCm: 18, heightCm: 8 })) });
    const tabs = checkTabs(placement, true);
    expect(tabs.map((t) => t?.side ?? null)).toEqual(["top", null, "bottom"]);
    expect(mugUnlabeledCount(tabs, ["a", "b", "c"])).toBe(1);
    expect(mugUnlabeledCount(tabs, ["a", null, "c"])).toBe(0);
  });

  it("any print size 14–20 × 6–10 cm: tabs never overlap a box or each other and stay on the paper", () => {
    for (let w = 14; w <= 20; w += 0.5) {
      for (let h = 6; h <= 10; h += 0.5) {
        const size = { widthCm: w, heightCm: h };
        const capacity = mugSheetCapacity(size);
        for (let count = 1; count <= capacity; count += 1) {
          checkTabs(computeMugSheetPlacement({ sizes: Array.from({ length: count }, () => size) }), true);
        }
      }
    }
  });
});

// ─── The pre-mirror is really applied ───────────────────────────────────────

/** Records where text and pictures land on the sheet, with a real 2D transform. */
function recordingContext() {
  type M = [number, number, number, number, number, number];
  let m: M = [1, 0, 0, 1, 0, 0];
  const stack: M[] = [];
  const mul = (n: M) => {
    const [a, b, c, d, e, f] = m;
    m = [a * n[0] + c * n[1], b * n[0] + d * n[1], a * n[2] + c * n[3], b * n[2] + d * n[3], a * n[4] + c * n[5] + e, b * n[4] + d * n[5] + f];
  };
  const at = (x: number, y: number) => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] });
  const texts: { text: string; x: number; y: number; matrix: M }[] = [];
  const images: { x: number; y: number }[] = [];
  const ctx = {
    font: "",
    fillStyle: "",
    textAlign: "",
    textBaseline: "",
    save: () => void stack.push([...m] as M),
    restore: () => void (m = stack.pop()!),
    translate: (x: number, y: number) => mul([1, 0, 0, 1, x, y]),
    scale: (x: number, y: number) => mul([x, 0, 0, y, 0, 0]),
    rotate: (r: number) => mul([Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]),
    beginPath: () => {},
    rect: () => {},
    clip: () => {},
    fillRect: () => {},
    measureText: (s: string) => ({ width: s.length * 10 }),
    fillText: (text: string, x: number, y: number) => void texts.push({ text, ...at(x, y), matrix: [...m] as M }),
    drawImage: (_img: unknown, x: number, y: number) => void images.push(at(x, y)),
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, texts, images };
}

describe("pre-mirroring", () => {
  const content = { title: "COLOR CLOUD", mugName: "Кружка", copy: "1 из 2", ref: "#7.1", photo: { width: 100, height: 100 } as ImageBitmap };

  it("top tab: drawn flipped left↔right around the tab's centre", () => {
    const tab: MugLabelTab = { side: "top", x: 100, y: 50, width: 1157, height: 142 };
    const { ctx, texts, images } = recordingContext();
    drawMugLabelTabContent(ctx, tab, content, 300);
    const title = texts.find((t) => t.text === "COLOR CLOUD")!;
    // Mirrored: x axis runs right → left, so the text starts near the right edge and runs left.
    expect(title.matrix[0]).toBe(-1);
    expect(title.x).toBeGreaterThan(tab.x + tab.width / 2);
    expect(title.x).toBeLessThanOrEqual(tab.x + tab.width);
    // The photo (left on paper) is drawn on the right of the tab before the driver's flip.
    expect(images[0]!.x).toBeGreaterThan(tab.x + tab.width / 2);
    // The driver's flip about the tab centre brings the text start to the left part.
    expect(2 * tab.x + tab.width - title.x).toBeLessThan(tab.x + tab.width / 2);
  });

  it("side tab: the line is mirrored too (determinant −1)", () => {
    const tab: MugLabelTab = { side: "left", x: 18, y: 18, width: 41, height: 850 };
    const { ctx, texts } = recordingContext();
    drawMugLabelTabContent(ctx, tab, content, 300);
    const [a, b, c, d] = texts[0]!.matrix;
    expect(Math.round(a * d - b * c)).toBe(-1);
    // Inside the tab.
    for (const t of texts) {
      expect(t.x).toBeGreaterThanOrEqual(tab.x);
      expect(t.x).toBeLessThanOrEqual(tab.x + tab.width);
      expect(t.y).toBeGreaterThanOrEqual(tab.y);
      expect(t.y).toBeLessThanOrEqual(tab.y + tab.height);
    }
  });

  it("is on: the Epson driver mirrors the whole page", () => {

    expect(MUG_LABEL_PREMIRROR).toBe(true);
  });
});
