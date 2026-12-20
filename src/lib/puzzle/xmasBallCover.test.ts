import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { installSheetCanvas, readPicture, readPng, testPicture } from "@/lib/mug/sheetCanvasTestKit";
import type { SizeCm } from "@/lib/sublimation/flatSheet";
import { prepareFlatSheetImage } from "@/lib/sublimation/flatSheetPdf";
import { checkExactArtwork } from "./puzzleArtwork";
import { puzzleSheetGeometry, PUZZLE_SHEET_DPI } from "./puzzleBatch";

/**
 * A Christmas ball's insert is round (Ø 50 in a 54 × 54 file): a 4:3 photo
 * used to be fitted whole, white caps above and below inside the ball. It is
 * covered now — the circle cuts the corners anyway.
 */

const BALL: SizeCm = { widthCm: 5.4, heightCm: 5.4 };

describe("ball sheet image: a photo of any proportions fills the insert", () => {
  let restore: () => void;
  beforeAll(() => {
    restore = installSheetCanvas();
  });
  afterAll(() => restore());

  async function placed(file: File, kind: "xmas_ball" | "puzzle") {
    const image = await prepareFlatSheetImage(file, {
      sizeOf: () => BALL,
      geometry: puzzleSheetGeometry("a4"),
      dpi: PUZZLE_SHEET_DPI,
      placement: (px) => {
        const check = checkExactArtwork(px, BALL, { kind });
        return { turned: check?.turned ?? false, fit: check?.fit ?? "contain" };
      },
    });
    const raw = await readPng(image.bytes);
    return { image, pic: readPicture(raw, { x: 0, y: 0, w: raw.width, h: raw.height }) };
  }

  for (const [w, h] of [
    [800, 600],
    [1280, 720],
    [600, 800],
  ] as const) {
    it(`${w} × ${h}: covers the whole 54 × 54 file, upright, said as cut`, async () => {
      const { image, pic } = await placed(await testPicture(w, h, "photo.png"), "xmas_ball");
      expect(pic.cover.w).toBeGreaterThan(0.99);
      expect(pic.cover.h).toBeGreaterThan(0.99);
      expect(pic.up).toBe("up");
      // The green top-left mark of the test picture survives the cut only when little is cut.
      if (Math.max(w, h) / Math.min(w, h) < 1.5) expect(pic.mirrored).toBe(false);
      expect(image.aspectOff).toBe(true);
    });
  }

  it("the same 4:3 photo under the puzzle rule is fitted whole (what balls had: 75 % of the height)", async () => {
    const { pic } = await placed(await testPicture(800, 600, "photo.png"), "puzzle");
    expect(pic.cover.h).toBeLessThan(0.8);
  });
});
