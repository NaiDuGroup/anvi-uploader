import { describe, expect, it } from "vitest";
import { sheetMarkKeepOutRectsMm, rectsOverlap, markCentresMm } from "@/lib/cutContour/marks";
import {
  POSTCARD_CUT_PLANE_MM,
  POSTCARD_PRESETS,
  computePostcardCutLayout,
  computePostcardLayout,
  postcardCutPlaneOffsetMm,
  resolvePostcardLayout,
} from "./postcard";
import {
  RICOH_UNPRINTABLE_EDGE_MM,
  guillotineSlugPlacement,
  linePageSequence,
  paperGangFileName,
  parsePaperGangFileKey,
  planPaperGangFiles,
  postcardSizeSlug,
  postcardSlugText,
  purcellSlugPlacement,
  type PaperGangLineInfo,
} from "./postcardGang";
import { postcardCutContoursMm } from "@/lib/sheetProduct/lineSheetPrint";

const size = (id: string) => {
  const p = POSTCARD_PRESETS.find((x) => x.id === id)!;
  return { trimWidthCm: p.trimWidthCm, trimHeightCm: p.trimHeightCm };
};

describe("Purcell cut plane", () => {
  it("A4 210×297 centred on A4+ 225×320, A3 297×420 centred on SRA3+ 320×450", () => {
    expect(POSTCARD_CUT_PLANE_MM["A4+"]).toMatchObject({ widthMm: 210, heightMm: 297 });
    expect(postcardCutPlaneOffsetMm("A4+")).toEqual({ xMm: 7.5, yMm: 11.5 });
    expect(postcardCutPlaneOffsetMm("A3+")).toEqual({ xMm: 11.5, yMm: 15 });
  });

  it("marks sit 10 mm from the PLANE edges, i.e. 17.5 / 21.5 mm from the A4+ paper edges", () => {
    const off = postcardCutPlaneOffsetMm("A4+");
    const c = markCentresMm(210, 297).map((m) => ({ x: m.x + off.xMm, y: m.y + off.yMm }));
    expect(c[0]).toEqual({ x: 17.5, y: 21.5 });
    expect(c[3]).toEqual({ x: 225 - 17.5, y: 320 - 21.5 });
  });

  for (const format of ["A4+", "A3+"] as const) {
    for (const p of POSTCARD_PRESETS) {
      it(`${p.id} on ${format}: every card inside the plane, clear of the marks + number, ≥ 3 mm apart`, () => {
        const cut = computePostcardCutLayout({ format, ...size(p.id) });
        const { widthMm: W, heightMm: H } = cut.plane;
        const keepOut = sheetMarkKeepOutRectsMm(W, H);
        for (const c of cut.planePlacements) {
          expect(c.xMm).toBeGreaterThanOrEqual(3 - 1e-9);
          expect(c.yMm).toBeGreaterThanOrEqual(3 - 1e-9);
          expect(c.xMm + c.widthMm).toBeLessThanOrEqual(W - 3 + 1e-9);
          expect(c.yMm + c.heightMm).toBeLessThanOrEqual(H - 3 + 1e-9);
          const r = { x0: c.xMm, y0: c.yMm, x1: c.xMm + c.widthMm, y1: c.yMm + c.heightMm };
          for (const k of keepOut) expect(rectsOverlap(r, k)).toBe(false);
        }
        // Footprints (bleed included) never overlap: no bleed needs clipping.
        const ps = cut.planePlacements;
        for (let i = 0; i < ps.length; i++) {
          for (let j = i + 1; j < ps.length; j++) {
            const a = ps[i]!;
            const b = ps[j]!;
            const gapX = Math.max(b.xMm - (a.xMm + a.widthMm), a.xMm - (b.xMm + b.widthMm));
            const gapY = Math.max(b.yMm - (a.yMm + a.heightMm), a.yMm - (b.yMm + b.heightMm));
            expect(Math.max(gapX, gapY)).toBeGreaterThanOrEqual(3 - 1e-6);
          }
        }
        // Duplex-safe: the cards map onto themselves mirrored either way (back printed 180°).
        const key = (x: number, y: number) => `${x.toFixed(3)}:${y.toFixed(3)}`;
        const set = new Set(ps.map((c) => key(c.xMm, c.yMm)));
        for (const c of ps) {
          expect(set.has(key(W - c.xMm - c.widthMm, c.yMm))).toBe(true);
          expect(set.has(key(c.xMm, H - c.yMm - c.heightMm))).toBe(true);
        }
        // Sheet placements = plane placements + the plane offset.
        expect(cut.layout.placements).toHaveLength(ps.length);
        cut.layout.placements.forEach((sp, i) => {
          expect(sp.xCm * 10).toBeCloseTo(ps[i]!.xMm + cut.offset.xMm, 3);
          expect(sp.yCm * 10).toBeCloseTo(ps[i]!.yMm + cut.offset.yMm, 3);
        });
        // The count function the price uses is the cut layout.
        expect(computePostcardLayout({ format, ...size(p.id), wholeSheet: false, figuredCut: true }).cardsPerSheet).toBe(cut.layout.cardsPerSheet);
      });
    }
  }

  it("per-sheet counts of the presets with the marks rule (pinned; see the 2026-12-16 report)", () => {
    const counts = Object.fromEntries(
      POSTCARD_PRESETS.map((p) => {
        const a4 = resolvePostcardLayout({ format: "A4+", ...size(p.id), wholeSheet: false, figuredCut: true });
        const a3 = resolvePostcardLayout({ format: "A3+", ...size(p.id), wholeSheet: false, figuredCut: true });
        return [p.id, `${a4.format}:${a4.layout.cardsPerSheet} ${a3.format}:${a3.layout.cardsPerSheet}`];
      }),
    );
    expect(counts).toEqual({
      pc_a6: "A4+:2 A3+:4",
      pc_10x15: "A4+:2 A3+:4",
      pc_a5: "A4+:1 A3+:2",
      pc_dl: "A4+:1 A3+:3",
      pc_a4: "A3+:1 A3+:1",
      pc_a3: "A3+:0 A3+:0",
      pc_75x10: "A4+:4 A3+:9",
      pc_13x18: "A4+:1 A3+:4",
      pc_12x12: "A4+:2 A3+:6",
      pc_14x14: "A4+:1 A3+:4",
      pc_bookmark: "A4+:4 A3+:10",
      pc_folded_a5: "A3+:1 A3+:1",
    });
  });

  it("cut contours = trim rectangles (footprint minus 2 mm bleed), inside the plane", () => {
    const cut = computePostcardCutLayout({ format: "A4+", ...size("pc_a6") });
    const rects = postcardCutContoursMm(cut);
    expect(rects).toHaveLength(2);
    for (const r of rects) {
      // A6 trim, turned or not.
      expect([r.widthMm, r.heightMm].sort((a, b) => a - b)).toEqual([105, 148].map((v) => expect.closeTo(v, 6)));
      expect(r.xMm).toBeGreaterThan(0);
      expect(r.xMm + r.widthMm).toBeLessThan(210);
    }
  });
});

describe("slug placement", () => {
  it("guillotine A6 ×4 on A4+: below the block, inside the printable area, clear of the bleed", () => {
    const layout = computePostcardLayout({ format: "A4+", ...size("pc_a6"), wholeSheet: false, figuredCut: false });
    const xs = layout.placements;
    const block = {
      xMm: Math.min(...xs.map((p) => p.xCm)) * 10,
      yMm: Math.min(...xs.map((p) => p.yCm)) * 10,
      widthMm: (Math.max(...xs.map((p) => p.xCm + p.widthCm)) - Math.min(...xs.map((p) => p.xCm))) * 10,
      heightMm: (Math.max(...xs.map((p) => p.yCm + p.heightCm)) - Math.min(...xs.map((p) => p.yCm))) * 10,
    };
    const text = postcardSlugText({ orderNumber: 11472, lineNumber: 2, sizeSlug: "A6", quantity: 40, sheet: 3, sheets: 10 });
    expect(text).toBe("#11472.2  A6 x40  sheet 3/10");
    const at = guillotineSlugPlacement({ sheetWidthMm: 225, sheetHeightMm: 320, blockMm: block, text })!;
    expect(at).not.toBeNull();
    expect(at.rotateDeg).toBe(0);
    expect(at.yMm).toBeLessThanOrEqual(320 - RICOH_UNPRINTABLE_EDGE_MM);
    // Cap height above the baseline stays below the block.
    expect(at.yMm - (0.72 * at.sizePt) / (72 / 25.4)).toBeGreaterThan(block.yMm + block.heightMm);
  });

  it("whole sheet edge to edge: no room, no slug", () => {
    expect(
      guillotineSlugPlacement({
        sheetWidthMm: 225,
        sheetHeightMm: 320,
        blockMm: { xMm: 0, yMm: 0, widthMm: 225, heightMm: 320 },
        text: "#1.1  A4plus sheet x1  sheet 1/1",
      }),
    ).toBeNull();
  });

  it("tight bottom/top: goes into a side margin reading upwards", () => {
    const at = guillotineSlugPlacement({
      sheetWidthMm: 225,
      sheetHeightMm: 320,
      blockMm: { xMm: 20, yMm: 2, widthMm: 185, heightMm: 316 },
      text: "#1.1  A6 x4  sheet 1/1",
    })!;
    expect(at.rotateDeg).toBe(90);
    expect(at.xMm).toBeGreaterThanOrEqual(RICOH_UNPRINTABLE_EDGE_MM);
    expect(at.xMm).toBeLessThan(20);
  });

  it("Purcell: in the sheet-number zone bottom-centre of the plane", () => {
    const plane = { xMm: 7.5, yMm: 11.5, widthMm: 210, heightMm: 297 };
    const at = purcellSlugPlacement({ planeMm: plane, text: "#11472.2  A6 x40  sheet 3/10" });
    expect(at.yMm).toBeCloseTo(11.5 + 297 - 11.1, 6);
    expect(at.xMm).toBeGreaterThan(7.5 + 105 - 17 - 1e-6);
    // Never collides with a mark (marks end 14.5 mm from the plane edges, at the corners).
    expect(at.xMm).toBeGreaterThan(plane.xMm + 15);
  });

  it("ASCII size slugs", () => {
    expect(postcardSizeSlug("pc_a6", 10.5, 14.8, false, "A4+")).toBe("A6");
    expect(postcardSizeSlug("pc_bookmark", 5, 15, false, "A4+")).toBe("5x15cm");
    expect(postcardSizeSlug("custom", 9.9, 21, false, "A4+")).toBe("9.9x21cm");
    expect(postcardSizeSlug("custom", 22.5, 32, true, "A4+")).toBe("A4plus sheet");
  });
});

describe("file plan", () => {
  const l = (o: Partial<PaperGangLineInfo> & Pick<PaperGangLineInfo, "orderLineId">): PaperGangLineInfo => ({
    orderNumber: 1,
    lineNumber: 1,
    format: "A4+",
    sides: "one",
    sheets: 1,
    purcell: false,
    ...o,
  });

  it("never mixes formats or sides; lines in order; names ASCII", () => {
    const files = planPaperGangFiles(
      [
        l({ orderLineId: "a", orderNumber: 20, sheets: 3 }),
        l({ orderLineId: "b", orderNumber: 10, sheets: 2, sides: "two" }),
        l({ orderLineId: "c", orderNumber: 10, lineNumber: 2, sheets: 5, format: "A3+" }),
        l({ orderLineId: "d", orderNumber: 5, sheets: 4, purcell: true }),
        l({ orderLineId: "e", orderNumber: 30, sheets: 1, sides: "two", format: "A3+" }),
      ],
      300,
    );
    expect(files.map((f) => [f.key, f.orderLineIds, f.sheets, f.pages])).toEqual([
      ["A4+|one", ["d", "a"], 7, 7],
      ["A4+|two", ["b"], 2, 4],
      ["A3+|one", ["c"], 5, 5],
      ["A3+|two", ["e"], 1, 2],
    ]);
    expect(files[0]!.purcellLineIds).toEqual(["d"]);
    expect(files[0]!.fileName).toBe("postcards-300gsm-A4plus-1side-2lines-7sheets.pdf");
    expect(files[1]!.fileName).toBe("postcards-300gsm-A4plus-2sides-1lines-2sheets.pdf");
    for (const f of files) expect(f.fileName).toMatch(/^[\x20-\x7e]+$/);
    expect(paperGangFileName({ gsm: null, format: "A3+", sides: "two", lines: 3, sheets: 9 })).toBe("postcards-A3plus-2sides-3lines-9sheets.pdf");
  });

  it("file keys round-trip", () => {
    expect(parsePaperGangFileKey("A3+|two")).toEqual({ format: "A3+", sides: "two" });
    expect(parsePaperGangFileKey("A5|one")).toBeNull();
  });

  it("page order: front, back, front, back…", () => {
    expect(linePageSequence(2, "two")).toEqual([
      { sheet: 1, side: "front" },
      { sheet: 1, side: "back" },
      { sheet: 2, side: "front" },
      { sheet: 2, side: "back" },
    ]);
    expect(linePageSequence(3, "one").map((p) => p.side)).toEqual(["front", "front", "front"]);
  });
});
