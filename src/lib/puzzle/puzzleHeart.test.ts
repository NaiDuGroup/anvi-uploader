import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { puzzlesDict } from "@/lib/i18n/puzzles";
import { installSheetCanvas, readPicture, readPng, testPicture } from "@/lib/mug/sheetCanvasTestKit";
import type { SizeCm } from "@/lib/sublimation/flatSheet";
import { prepareFlatSheetImage } from "@/lib/sublimation/flatSheetPdf";
import type { SublimationLineFacts, WorkshopBoardLine } from "@/lib/workshopBoard/types";
import { checkExactArtwork } from "./puzzleArtwork";
import { puzzleLineTiles, puzzleSheetGeometry, PUZZLE_SHEET_DPI } from "./puzzleBatch";
import { puzzleShapeOfSku } from "./puzzleShapeOfSku";
import { puzzleArtworkTexts } from "./puzzleText";

/**
 * The heart (24 × 20 cm blank, 24.6 × 20.6 file, tip at the bottom) has a
 * fixed up: a standing photo used to be turned by orientation alone and lay on
 * its side inside the heart. A shaped puzzle is never turned now; the photo
 * stays upright and is covered or contained.
 */

const HEART: SizeCm = { widthCm: 24.6, heightCm: 20.6 };
const PROMO: SizeCm = { widthCm: 29.6, heightCm: 41.1 };

describe("puzzleShapeOfSku", () => {
  it("knows the heart from the storefront formats; rectangles and unknown SKUs have none", () => {
    expect(puzzleShapeOfSku("PUZZLE-HEART-24X20")).toBe("heart");
    expect(puzzleShapeOfSku("puzzle-heart-24x20 ")).toBe("heart");
    expect(puzzleShapeOfSku("PUZZLE-PROMO-A3-300")).toBeNull();
    expect(puzzleShapeOfSku("PUZZLE-MAGNET-185X275")).toBeNull();
    expect(puzzleShapeOfSku(null)).toBeNull();
  });
});

describe("checkExactArtwork on a heart", () => {
  it("a standing photo is not turned: covered when a little off, contained when far off", () => {
    // 4:5 — before: turned, cover; now: upright, its proportions against the lying heart.
    expect(checkExactArtwork({ width: 1080, height: 1350 }, HEART, { shape: "heart" })).toMatchObject({
      turned: false,
      fit: "contain",
    });
    expect(checkExactArtwork({ width: 1500, height: 2000 }, HEART, { shape: "heart" })).toMatchObject({ turned: false, fit: "contain" });
    // Nearly the heart's own proportions (5 % off): filled, edges cut.
    expect(checkExactArtwork({ width: 1453, height: 1290 }, HEART, { shape: "heart" })).toMatchObject({ turned: false, fit: "cover" });
    expect(checkExactArtwork({ width: 1453, height: 1217 }, HEART, { shape: "heart" })).toMatchObject({ turned: false, fit: "exact" });
  });

  it("rectangular puzzles still turn a picture that lies the other way", () => {
    expect(checkExactArtwork({ width: 2427, height: 1748 }, PROMO)).toMatchObject({ turned: true, fit: "exact" });
    expect(checkExactArtwork({ width: 1080, height: 1350 }, HEART)).toMatchObject({ turned: true });
  });

  it("the texts follow: no «повёрнуто» on a heart, the white fields are said", () => {
    const ru = puzzlesDict("ru");
    const heart = puzzleArtworkTexts({ pixelWidth: 1500, pixelHeight: 2000 }, HEART, ru, "ru", { shape: "heart" });
    expect(heart.join(" ")).not.toContain("повёрнуто");
    expect(heart.join(" ")).toContain("белые поля");
    expect(puzzleArtworkTexts({ pixelWidth: 1500, pixelHeight: 2000 }, HEART, ru, "ru").join(" ")).toContain("повёрнуто");
  });
});

describe("board tile carries the shape", () => {
  const line = (facts: Partial<SublimationLineFacts>): WorkshopBoardLine =>
    ({
      uid: "l1",
      orderId: "o1",
      orderLineId: "l1",
      orderNumber: 1,
      status: "SENT_TO_WORKSHOP",
      lineStatus: "WAITING",
      facts: { kind: "sublimation", data: { categoryCode: "puzzles", itemName: "Пазл", quantity: 2, printSize: HEART, ...facts } },
      files: [{ id: "f1", fileName: "photo.jpg", fileUrl: "k", copies: 1, color: "color", paperType: "sublimation", pageCount: null }],
    }) as unknown as WorkshopBoardLine;

  it("a heart line's prints are heart tiles; a rectangle's have no shape", () => {
    const heart = puzzleLineTiles(line({ shape: "heart" }));
    expect("tiles" in heart && heart.tiles.map((t) => t.shape)).toEqual(["heart", "heart"]);
    const promo = puzzleLineTiles(line({ printSize: PROMO }));
    expect("tiles" in promo && promo.tiles.every((t) => t.shape === undefined)).toBe(true);
  });
});

describe("heart sheet image: the photo stays upright", () => {
  let restore: () => void;
  beforeAll(() => {
    restore = installSheetCanvas();
  });
  afterAll(() => restore());

  async function placed(file: File, shape: "heart" | null) {
    const image = await prepareFlatSheetImage(file, {
      sizeOf: () => HEART,
      geometry: puzzleSheetGeometry("a3"),
      dpi: PUZZLE_SHEET_DPI,
      placement: (px) => {
        const check = checkExactArtwork(px, HEART, { shape });
        return { turned: check?.turned ?? false, fit: check?.fit ?? "contain" };
      },
    });
    const raw = await readPng(image.bytes);
    return readPicture(raw, { x: 0, y: 0, w: raw.width, h: raw.height });
  }

  it("a 3:4 portrait photo: upright, whole, white fields at the sides (before: on its side)", async () => {
    const photo = await testPicture(600, 800, "portrait.png");
    const heart = await placed(photo, "heart");
    expect(heart.up).toBe("up");
    expect(heart.cover.h).toBeGreaterThan(0.99);
    expect(heart.cover.w).toBeLessThan(0.7);
    expect(heart.mirrored).toBe(false);
    // The rule without the shape turns it: what the sheets did.
    expect((await placed(photo, null)).up).toBe("right");
  });

  it("a lying photo of the heart's proportions fills it, upright", async () => {
    const heart = await placed(await testPicture(1453, 1217, "lying.png"), "heart");
    expect(heart).toMatchObject({ up: "up", mirrored: false });
    expect(heart.cover.w).toBeGreaterThan(0.99);
    expect(heart.cover.h).toBeGreaterThan(0.99);
  });
});
