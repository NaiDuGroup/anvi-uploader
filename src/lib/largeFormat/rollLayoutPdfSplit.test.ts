import { inflateSync } from "node:zlib";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { buildRollLayoutPdfBuffer, cmToPt, splitRollLayoutPages } from "./rollLayoutPdfCore";

const p = (id: string, yCm: number, heightCm: number, xCm = 0.5, widthCm = 37) => ({
  tileId: id,
  label: id,
  xCm,
  yCm,
  widthCm,
  heightCm,
  rotated: false,
});

describe("splitRollLayoutPages (≤ 500 cm per PDF page)", () => {
  it("keeps a layout up to 500 cm on one page", () => {
    const pages = splitRollLayoutPages([p("a", 0.5, 100)], 101, 101.5);
    expect(pages).toHaveLength(1);
    expect(pages[0]!.heightCm).toBe(101.5);
  });

  it("never cuts a piece, each page ≤ 500 cm, every piece once (offset columns: no clean row cut)", () => {
    // 15 frames of 100 cm stacked with 1 cm gaps, a second column offset by 50 cm.
    const placements = [
      ...Array.from({ length: 15 }, (_, i) => p(`l${i}`, 0.5 + i * 101, 100)),
      ...Array.from({ length: 14 }, (_, i) => p(`r${i}`, 50.5 + i * 101, 100, 40)),
    ];
    const total = 0.5 + 15 * 101;
    const pages = splitRollLayoutPages(placements, 101, total);
    expect(pages.length).toBeGreaterThan(3);
    expect(pages.every((pg) => pg.heightCm <= 500 + 1e-6)).toBe(true);
    expect(pages.flatMap((pg) => pg.placements.map((x) => x.tileId)).sort()).toEqual(placements.map((x) => x.tileId).sort());
    for (const pg of pages) {
      for (const x of pg.placements) {
        expect(x.yCm).toBeGreaterThanOrEqual(0);
        expect(x.yCm + x.heightCm).toBeLessThanOrEqual(pg.heightCm + 1e-6);
      }
    }
    // A little longer than the layout, never shorter.
    expect(pages.reduce((s, pg) => s + pg.heightCm, 0)).toBeGreaterThanOrEqual(total - 1e-6);
  });

  it("a piece longer than a page keeps one long page", () => {
    expect(splitRollLayoutPages([p("banner", 0.5, 700)], 101, 701)).toHaveLength(1);
    const two = splitRollLayoutPages([p("banner", 0.5, 700), p("small", 701.5, 50)], 101, 752);
    expect(two.map((pg) => pg.placements.map((x) => x.tileId))).toEqual([["banner"], ["small"]]);
  });

  it("the roll PDF gets one page per part, embedded frame PDFs turned when the slot is turned", async () => {
    const frame = await PDFDocument.create();
    frame.addPage([cmToPt(37), cmToPt(66)]).drawRectangle({ x: 10, y: 10, width: 20, height: 20 });
    const frameBytes = await frame.save();
    const placements = [
      // 66 cm across, 37 cm along: the frame turned.
      { ...p("f1", 0.5, 37, 0.5, 66), rotated: true },
      ...Array.from({ length: 6 }, (_, i) => p(`f${i + 2}`, 38.5 + i * 101, 100)),
    ];
    const total = 38.5 + 6 * 101;
    const bytes = await buildRollLayoutPdfBuffer({
      printableWidthCm: 101,
      totalAlongCm: total,
      placements,
      getAsset: async (tileId) => ({ tileId, fileName: `${tileId}.pdf`, buffer: frameBytes }),
    });
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(2);
    for (const page of doc.getPages()) expect(page.getHeight()).toBeLessThanOrEqual(cmToPt(500) + 1e-3);
    // A quarter turn is one matrix with a = d = 0 (see artworkPlacement.slotMatrix).
    expect(inflated(bytes)).toMatch(/(?:^|\s)0 [\d.e]+ -[\d.e]+ 0 [-\d.e]+ [-\d.e]+ cm/);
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
