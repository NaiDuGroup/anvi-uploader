import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import { buildPostcardLineData, POSTCARD_DEFAULTS, type PostcardOptions } from "@/lib/postcard/postcard";
import type { SheetPaperSnapshot } from "@/lib/businessCard/types";
import { renderSheetLineRasters, sheetLineGeometry } from "./lineSheetPrint";

const art = vi.hoisted(() => ({ buffer: null as Buffer | null }));
vi.mock("@/lib/largeFormat/readOrderFileBuffer", () => ({ readOrderFileBuffer: async () => art.buffer }));

const paper = {
  id: "p200", name: "A4+ 200gr", gsm: 200, sheetWidthCm: 22.5, sheetHeightCm: 32, costPerSheet: 2, retailPricePerSheet: 12, dealerPricePerSheet: 8,
} as unknown as SheetPaperSnapshot;

/** Number of non-white pixels on the raster of a line printed from an all-white picture. */
async function drawnPixels(o: Partial<PostcardOptions>, widthPx: number, heightPx: number): Promise<number> {
  art.buffer = await sharp({ create: { width: widthPx, height: heightPx, channels: 3, background: "#fff" } }).withMetadata({ density: 300 }).png().toBuffer();
  const r = buildPostcardLineData({
    paperSnapshot: paper, avgPaperCostPerSheet: null, presetId: "pc_a6" as never, trimWidthCm: 10.5, trimHeightCm: 14.8, sides: "one", quantity: 4,
    options: { purpose: "postcard", format: "A4+", wholeSheet: false, lamination: "none", creaseLines: 0, roundedCorners: false, figuredCut: false, ...o },
    customerType: "retail", settings: POSTCARD_DEFAULTS,
  });
  if (!r.ok) throw new Error(r.code);
  const line = {
    orderNumber: 12029, lineNumber: 1, productType: "postcard" as const, data: r.data,
    files: [{ id: "f", fileName: "a.png", fileUrl: "u", paperType: "business_card_front" }],
  };
  const [png] = await renderSheetLineRasters(line as never, sheetLineGeometry(line as never));
  const { data } = await sharp(png!).greyscale().raw().toBuffer({ resolveWithObject: true });
  return data.reduce((n, v) => n + (v < 250 ? 1 : 0), 0);
}

describe("guillotine frame", () => {
  it("is drawn around cards the workshop cuts", async () => {
    expect(await drawnPixels({}, 1287, 1795)).toBeGreaterThan(10_000);
  }, 30_000);

  it("is not drawn on a whole sheet: the client cuts it (order #12029)", async () => {
    expect(await drawnPixels({ wholeSheet: true }, 3508, 2480)).toBe(0);
  }, 30_000);
});
