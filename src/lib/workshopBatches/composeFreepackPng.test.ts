import { beforeAll, describe, expect, it, vi } from "vitest";
import { canvasDomStubs, discBox, pngDpi, rgbaOf, testCard, testFile } from "./canvasBatchTestKit";
import { composeFreepackPng } from "./composeFreepackPng";

describe("composeFreepackPng", () => {
  beforeAll(() => {
    const stubs = canvasDomStubs();
    vi.stubGlobal("document", stubs.document);
    vi.stubGlobal("createImageBitmap", stubs.createImageBitmap);
  });

  it("draws tiles 1:1 at file 1's dpi and reports a 150-dpi tile instead of resampling it", async () => {
    const at300 = await testCard(1200, 1800, { dpi: 300 });
    const at150 = await testCard(600, 900, { dpi: 150 });
    const r = await composeFreepackPng([testFile(at300, "a.png"), testFile(at150, "b.png"), testFile(at300, "c.png")]);
    expect(r.dpi).toBe(300);
    expect(await pngDpi(r.blob)).toBe(300);
    expect(r.layout.slots.map((s) => [s.widthPx, s.heightPx])).toEqual([[1200, 1800], [600, 900], [1200, 1800]]);
    expect(r.tileDpis.map((d) => (d === null ? null : Math.round(d)))).toEqual([300, 150, 300]);
    expect(r.dpiMismatches).toEqual([{ index: 1, dpi: 150, scale: 0.5 }]);
    // Not resampled: the 150-dpi tile keeps its pixels (disc 60 % of 600 px).
    const img = await rgbaOf(r.blob);
    const s = r.layout.slots[1]!;
    expect(discBox(img, s.offsetXPx, s.offsetYPx, s.widthPx, s.heightPx)).toEqual({ w: 360, h: 360 });
  });

  it("file 1 without pHYs (a JPEG): the sheet is 300 dpi and a 150-dpi tile is still reported against it", async () => {
    const jpeg = await testCard(400, 600, { format: "jpeg" });
    const at150 = await testCard(600, 900, { dpi: 150 });
    const r = await composeFreepackPng([testFile(jpeg, "a.jpg", "image/jpeg"), testFile(at150, "b.png")]);
    expect(r.dpi).toBe(300);
    expect(r.dpiMismatches).toEqual([{ index: 1, dpi: 150, scale: 0.5 }]);
  });

  it("says nothing when every file is made for the sheet's dpi", async () => {
    const at300 = await testCard(400, 600, { dpi: 300 });
    const jpeg = await testCard(400, 600, { format: "jpeg" });
    const r = await composeFreepackPng([testFile(at300, "a.png"), testFile(jpeg, "b.jpg", "image/jpeg")]);
    expect(r.dpiMismatches).toEqual([]);
  });
});
