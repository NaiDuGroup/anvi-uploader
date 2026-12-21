import { beforeAll, describe, expect, it, vi } from "vitest";
import { canvasDomStubs, colourAt, discBox, pngDpi, rgbaOf, testCard, testFile, turnedClockwise } from "@/lib/workshopBatches/canvasBatchTestKit";
import { composeNotebookBatchPng } from "./composeNotebookBatchPng";

/** The real composer on the node canvas: what lands in the PNG. */
describe("composeNotebookBatchPng", () => {
  beforeAll(() => {
    const stubs = canvasDomStubs();
    vi.stubGlobal("document", stubs.document);
    vi.stubGlobal("createImageBitmap", stubs.createImageBitmap);
  });

  /** Colours of a cover drawn at (x, y) w×h: top / bottom / left band and the disc. */
  const look = (img: Awaited<ReturnType<typeof rgbaOf>>, x: number, y: number, w: number, h: number) => ({
    top: colourAt(img, x + w / 2, y + h * 0.25),
    bottom: colourAt(img, x + w / 2, y + h * 0.75),
    left: colourAt(img, x + 3, y + h * 0.25),
    disc: discBox(img, x, y, w, h),
  });
  const UPRIGHT = { top: "red", bottom: "blue", left: "green" };

  it("tiles 300-dpi A5 covers 1:1 at 300 dpi, as before", async () => {
    const a5 = await testCard(1654, 2528, { dpi: 300 });
    const r = await composeNotebookBatchPng([1, 2, 3, 4].map((i) => testFile(a5, `${i}.png`)));
    expect([r.widthPx, r.heightPx]).toEqual([4 * 1654 + 3 * 59, 2528]);
    expect(r.dpi).toBe(300);
    expect(await pngDpi(r.blob)).toBe(300);
    const img = await rgbaOf(r.blob);
    for (const slot of r.grid.slots) {
      expect(look(img, slot.offsetXPx, slot.offsetYPx, 1654, 2528)).toEqual({ ...UPRIGHT, disc: { w: 992, h: 992 } });
    }
    expect(r.plan.every((t) => t.warnings.length === 0)).toBe(true);
  });

  it("copies a cover at its own pixel size pixel for pixel, straight or turned (no smoothing filter)", async () => {
    const a5 = await testCard(1654, 2528, { dpi: 300 });
    const lying = await turnedClockwise(a5, 300);
    const r = await composeNotebookBatchPng([testFile(a5, "1.png"), testFile(lying, "2.png")]);
    const img = await rgbaOf(r.blob);
    const src = await rgbaOf(new Blob([new Uint8Array(a5)]));
    for (const slot of r.grid.slots) {
      let differing = 0;
      for (let y = 0; y < 2528; y += 1) {
        for (let x = 0; x < 1654; x += 1) {
          const i = ((slot.offsetYPx + y) * img.width + slot.offsetXPx + x) * 4;
          const j = (y * src.width + x) * 4;
          if (img.data[i] !== src.data[j] || img.data[i + 1] !== src.data[j + 1] || img.data[i + 2] !== src.data[j + 2]) differing += 1;
        }
      }
      expect(differing).toBe(0);
    }
  });

  it("turns a cover saved lying upright without blowing the slots up", async () => {
    const a5 = await testCard(1654, 2528, { dpi: 300 });
    const lying = await turnedClockwise(a5, 300);
    const r = await composeNotebookBatchPng([testFile(a5, "1.png"), testFile(lying, "2.png"), testFile(a5, "3.png"), testFile(a5, "4.png")]);
    expect([r.grid.slots[0]!.widthPx, r.grid.slots[0]!.heightPx]).toEqual([1654, 2528]);
    expect([r.widthPx, r.heightPx]).toEqual([4 * 1654 + 3 * 59, 2528]);
    const img = await rgbaOf(r.blob);
    const s = r.grid.slots[1]!;
    expect(look(img, s.offsetXPx, s.offsetYPx, 1654, 2528)).toEqual({ ...UPRIGHT, disc: { w: 992, h: 992 } });
    expect(r.plan[1]!.warnings).toEqual([{ kind: "turned" }]);
  });

  it("writes 300 dpi and 300-dpi gaps even when the first file says 72 dpi", async () => {
    const a5at72 = await testCard(1654, 2528, { dpi: 72 });
    const a5 = await testCard(1654, 2528, { dpi: 300 });
    const r = await composeNotebookBatchPng([testFile(a5at72, "1.png"), testFile(a5, "2.png")]);
    expect(r.dpi).toBe(300);
    expect(await pngDpi(r.blob)).toBe(300);
    expect(r.widthPx).toBe(2 * 1654 + 59);
  });

  it("prints a 150-dpi cover at full size, flagged as low resolution", async () => {
    const a5 = await testCard(1654, 2528, { dpi: 300 });
    const half = await testCard(827, 1264, { dpi: 150 });
    const r = await composeNotebookBatchPng([testFile(a5, "1.png"), testFile(half, "2.png")]);
    const img = await rgbaOf(r.blob);
    const s = r.grid.slots[1]!;
    const got = look(img, s.offsetXPx, s.offsetYPx, 1654, 2528);
    expect(got).toMatchObject(UPRIGHT);
    expect(got.disc!.w).toBeGreaterThan(985);
    expect(got.disc!.w).toBeLessThan(1000);
    expect(r.plan[1]!.warnings).toEqual([{ kind: "low_resolution", dpi: 150 }]);
  });

  it("board batch: draws every cover at its order's print size, fitting other proportions whole", async () => {
    const a5 = await testCard(1654, 2528, { dpi: 300 });
    const short = await testCard(1654, 2400, { dpi: 72 });
    const print = { widthCm: 14, heightCm: 21.4 };
    const r = await composeNotebookBatchPng([testFile(a5, "1.png"), testFile(short, "2.png")], { printSizesCm: [print, print] });
    const img = await rgbaOf(r.blob);
    const s = r.grid.slots[1]!;
    // 64 px (5.4 mm) unprinted above and below, the disc stays round.
    expect(colourAt(img, s.offsetXPx + 827, 30)).toBe("transparent");
    expect(colourAt(img, s.offsetXPx + 827, 100)).toBe("red");
    expect(discBox(img, s.offsetXPx, 0, 1654, 2528)).toEqual({ w: 992, h: 992 });
    expect(r.plan[1]!.warnings).toEqual([{ kind: "fitted", marginMm: 5.4 }]);
  });
});
