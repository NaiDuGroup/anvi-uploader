import { inflateSync } from "node:zlib";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { packGroupTiles, type GroupTilePackTile } from "./groupTilePack";
import { splitRollLayoutParts, ROLL_LAYOUT_MAX_PAGE_CM } from "./rollLayoutParts";
import { buildRollLayoutPdfBuffer, cmToPt } from "./rollLayoutPdfCore";
import { buildRollLayoutPdfFileName } from "./rollLayoutPdfFileName";

// Order 10898: 13 × 370×1000 + 1 × 370×390 cut frames on GLOSS 1.05 (printable 101 cm).
const frames10898: GroupTilePackTile[] = Array.from({ length: 14 }, (_, i) => ({
  id: `cutframe::${i}`,
  label: `${i + 1}`,
  widthCm: 37,
  heightCm: i === 13 ? 39 : 100,
  allowRotate: true,
  sequence: { key: "cutframe::", index: i },
}));

describe("splitRollLayoutParts — long layouts as balanced part files", () => {
  const plan = packGroupTiles(frames10898, 101, 1);

  it("10898 (532 cm): 2 parts of 7 frames each, ≈ 2.66 m, full roll width", () => {
    expect(plan.totalAlongCm).toBeCloseTo(532, 6);
    const parts = splitRollLayoutParts(plan.placements, 101, plan.totalAlongCm);
    expect(parts).toHaveLength(2);
    expect(parts.map((p) => p.placements.map((x) => x.label))).toEqual([
      ["1", "2", "3", "4", "5", "6", "7"],
      ["8", "9", "10", "11", "12", "13", "14"],
    ]);
    expect(parts.map((p) => p.heightCm)).toEqual([266, 266]);
    for (const part of parts) {
      expect(part.widthCm).toBe(101);
      expect(part.heightCm).toBeLessThanOrEqual(ROLL_LAYOUT_MAX_PAGE_CM);
      for (const x of part.placements) {
        expect(x.yCm).toBeGreaterThanOrEqual(0);
        expect(x.yCm + x.heightCm).toBeLessThanOrEqual(part.heightCm + 1e-6);
      }
    }
  });

  it("keeps every piece's x, size and turn as planned (only y shifts)", () => {
    const parts = splitRollLayoutParts(plan.placements, 101, plan.totalAlongCm);
    const byId = new Map(plan.placements.map((p) => [p.tileId, p]));
    // All 14 frames lie turned the same way across the roll, the short one too.
    expect(plan.placements.every((p) => p.rotated)).toBe(true);
    for (const part of parts) {
      for (const x of part.placements) {
        const orig = byId.get(x.tileId)!;
        expect({ ...x, yCm: 0 }).toEqual({ ...orig, yCm: 0 });
      }
    }
    // The shift is the same for every piece of a part.
    const shifts = parts.map((part) => new Set(part.placements.map((x) => +(byId.get(x.tileId)!.yCm - x.yCm).toFixed(6))));
    expect(shifts.every((s) => s.size === 1)).toBe(true);
  });

  it("a layout up to 5 m stays one part, unchanged", () => {
    const small = packGroupTiles(frames10898.slice(0, 10), 101, 1);
    const parts = splitRollLayoutParts(small.placements, 101, small.totalAlongCm);
    expect(parts).toHaveLength(1);
    expect(parts[0]!.heightCm).toBe(small.totalAlongCm);
    expect(parts[0]!.placements).toBe(small.placements);
  });

  it("splits as evenly as the rows allow: 12 m of 100 cm rows → 3 parts of 4 m", () => {
    const tiles: GroupTilePackTile[] = Array.from({ length: 12 }, (_, i) => ({
      id: `b${i}`,
      label: `${i}`,
      widthCm: 90,
      heightCm: 99,
      allowRotate: false,
    }));
    const r = packGroupTiles(tiles, 101, 1);
    const parts = splitRollLayoutParts(r.placements, 101, r.totalAlongCm);
    expect(parts).toHaveLength(3);
    expect(parts.map((p) => p.placements.length)).toEqual([4, 4, 4]);
    expect(parts.every((p) => p.heightCm <= ROLL_LAYOUT_MAX_PAGE_CM)).toBe(true);
  });

  it("small prints: every part ≤ 5 m, every piece exactly once, no piece cut", () => {
    const tiles: GroupTilePackTile[] = Array.from({ length: 400 }, (_, i) => ({
      id: `s${i}`,
      label: `${i}`,
      widthCm: 20 + (i % 3) * 5,
      heightCm: 15 + (i % 5) * 4,
      allowRotate: true,
    }));
    const r = packGroupTiles(tiles, 137, 1);
    expect(r.totalAlongCm).toBeGreaterThan(500);
    const parts = splitRollLayoutParts(r.placements, 137, r.totalAlongCm);
    // Rows of a skyline pack overlap, so a part may run a little short of 5 m.
    expect(parts.length).toBeGreaterThanOrEqual(Math.ceil(r.totalAlongCm / 500));
    expect(parts.length).toBeLessThanOrEqual(Math.ceil(r.totalAlongCm / 500) + 1);
    expect(parts.flatMap((p) => p.placements.map((x) => x.tileId)).sort()).toEqual(r.placements.map((x) => x.tileId).sort());
    for (const part of parts) {
      expect(part.heightCm).toBeLessThanOrEqual(500 + 1e-6);
      for (const x of part.placements) {
        expect(x.yCm).toBeGreaterThanOrEqual(-1e-6);
        expect(x.yCm + x.heightCm).toBeLessThanOrEqual(part.heightCm + 1e-6);
      }
    }
    const lens = parts.map((p) => p.heightCm);
    expect(Math.max(...lens) - Math.min(...lens)).toBeLessThan(60);
  });

  it("each part builds as a one-page PDF, full roll width, frames drawn turned", async () => {
    const frame = await PDFDocument.create();
    frame.addPage([cmToPt(37), cmToPt(100)]).drawRectangle({ x: 10, y: 10, width: 20, height: 20 });
    const short = await PDFDocument.create();
    short.addPage([cmToPt(37), cmToPt(39)]).drawRectangle({ x: 10, y: 10, width: 20, height: 20 });
    const [frameBytes, shortBytes] = [await frame.save(), await short.save()];
    const parts = splitRollLayoutParts(plan.placements, 101, plan.totalAlongCm);
    for (const part of parts) {
      const bytes = await buildRollLayoutPdfBuffer({
        printableWidthCm: 101,
        totalAlongCm: part.heightCm,
        placements: part.placements,
        getAsset: async (tileId) => ({
          tileId,
          fileName: `${tileId}.pdf`,
          buffer: tileId === "cutframe::13" ? shortBytes : frameBytes,
        }),
      });
      const doc = await PDFDocument.load(bytes);
      expect(doc.getPageCount()).toBe(1);
      const page = doc.getPage(0);
      expect(page.getWidth()).toBeCloseTo(cmToPt(101), 3);
      expect(page.getHeight()).toBeCloseTo(cmToPt(266), 3);
      // Landscape slot (100 or 39 across × 37 along) with portrait artwork → turned 90°.
      const content = inflated(bytes);
      // A quarter turn is one matrix with a = d = 0 (see artworkPlacement.slotMatrix).
      expect(content.match(/(?:^|\s)0 [\d.e]+ -[\d.e]+ 0 [-\d.e]+ [-\d.e]+ cm/g)?.length ?? 0).toBe(part.placements.length);
    }
  });

  it("part files are named …-part1of2.pdf; a single file keeps its old name", () => {
    const date = new Date("2026-12-01T10:00:00Z");
    expect(buildRollLayoutPdfFileName("ORACAL GLOSS 1.05*50m", [10898], date, { index: 0, count: 2 })).toBe(
      "layout-10898-ORACAL-GLOSS-1-05-50m-2026-12-01-part1of2.pdf",
    );
    expect(buildRollLayoutPdfFileName("ORACAL GLOSS 1.05*50m", [10898], date)).toBe(
      "layout-10898-ORACAL-GLOSS-1-05-50m-2026-12-01.pdf",
    );
  });
});

function inflated(bytes: Uint8Array): string {
  const buf = Buffer.from(bytes);
  const latin = buf.toString("latin1");
  let out = latin;
  const re = /stream\r?\n/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(latin))) {
    const start = m.index + m[0].length;
    const end = latin.indexOf("endstream", start);
    if (end < 0) break;
    try {
      out += "\n" + inflateSync(buf.subarray(start, end)).toString("latin1");
    } catch {
      /* not flate */
    }
  }
  return out;
}
