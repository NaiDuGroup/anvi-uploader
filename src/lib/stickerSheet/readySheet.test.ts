import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { stickerArtPartsFromRgba, stickerPartsRasterSize, stickerResolvedCut } from "./artParts";
import { READY_SHEET_MAX_PX, readySheetStickers } from "./readySheet";

type Raster = { data: Uint8Array; w: number; h: number };

async function raster(input: Buffer | string, maxPx: number): Promise<Raster> {
  const { data, info } = await sharp(input)
    .ensureAlpha()
    .resize(maxPx, maxPx, { fit: "inside", withoutEnlargement: true })
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength), w: info.width, h: info.height };
}

/** What «Авто» does with an artwork, as `stickerArtAnalysisOfFile` does it in the browser. */
async function auto(input: Buffer | string, w: number, h: number): Promise<{ mode: string; parts: number }> {
  const fine = await raster(input, READY_SHEET_MAX_PX);
  const stickers = readySheetStickers(fine.data, fine.w, fine.h, w, h);
  if (stickers) return stickerResolvedCut([{ parts: stickers, readySheet: true }]);
  const small = await raster(input, 400);
  return stickerResolvedCut([{ parts: stickerArtPartsFromRgba(small.data, small.w, small.h, w, h), readySheet: false }]);
}

const art = (w: number, h: number, body: string, bg = ""): Buffer =>
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w * 10}" height="${h * 10}" viewBox="0 0 ${w} ${h}">${bg}${body}</svg>`);

/** Letters drawn as strokes 16 × 40 mm (no fonts in CI): N, V, H, L, E, T, X, I with the top-left at (x, y). */
const LETTER: Record<string, string> = {
  N: "M2 40V2L14 38V0",
  V: "M1 0L8 38L15 0",
  A: "M1 40L8 2L15 40M4 27H12",
  I: "M8 0V40",
  H: "M2 0V40M14 0V40M2 20H14",
  E: "M15 2H2V38H15M2 20H13",
  L: "M2 0V38H15",
  T: "M0 2H16M8 2V40",
  O: "M8 2C16 2 16 38 8 38C0 38 0 2 8 2Z",
  P: "M2 40V2H8C16 2 16 22 8 22H2",
};
const word = (text: string, x: number, y: number, scale = 1, step = 21): string =>
  [...text]
    .map((c, i) => `<path transform="translate(${x + i * step * scale} ${y}) scale(${scale})" d="${LETTER[c]!}" fill="none" stroke="#111" stroke-width="4"/>`)
    .join("");

describe("«Авто»: ready sheet or one sticker of several parts", { timeout: 60_000 }, () => {
  it("prod #12029.2: 12 stickers on an A5 page → each on its own", async () => {
    const file = path.join(process.cwd(), "src/lib/cutContour/__fixtures__/ready-sheet-12029-alpha.png");
    expect(await auto(file, 148, 210)).toEqual({ mode: "each", parts: 12 });
    expect(await auto(file, 145, 210)).toEqual({ mode: "each", parts: 12 });
  });

  it("a regular grid of round or square stickers → each; small hearts near them are not counted apart", async () => {
    const round = Array.from({ length: 12 }, (_, i) => `<circle cx="${25 + (i % 3) * 49}" cy="${27 + Math.floor(i / 3) * 50}" r="22"/>`).join("");
    expect(await auto(art(148, 210, round), 148, 210)).toEqual({ mode: "each", parts: 12 });
    const squares = Array.from(
      { length: 6 },
      (_, i) =>
        `<rect x="${5 + (i % 2) * 73}" y="${5 + Math.floor(i / 2) * 68}" width="66" height="64" rx="6"/><circle cx="${73.5 + (i % 2) * 73}" cy="${20 + Math.floor(i / 2) * 68}" r="1.2"/>`,
    ).join("");
    expect(await auto(art(150, 210, squares), 150, 210)).toEqual({ mode: "each", parts: 6 });
    // A JPG-like sheet: opaque white background, keyed out.
    expect(await auto(art(148, 210, round, `<rect width="148" height="210" fill="#fff"/>`), 148, 210)).toMatchObject({ mode: "each" });
  });

  it("«ANVI» stays on one sticker, small or large", async () => {
    expect(await auto(art(100, 90, word("ANVI", 9, 25)), 100, 90)).toEqual({ mode: "outline", parts: 4 });
    expect(await auto(art(200, 180, word("ANVI", 18, 50, 2)), 200, 180)).toMatchObject({ mode: "outline", parts: 4 });
  });

  it("a text in two lines of large letters → one outline, on a 100 × 90 sticker and on a large one", async () => {
    const small = word("HAPPE", 6, 4, 0.9) + word("NEVEL", 6, 48, 0.9);
    expect(await auto(art(100, 90, small), 100, 90)).toMatchObject({ mode: "outline" });
    const large = word("HAPPE", 12, 10, 1.7) + word("NEVEL", 12, 85, 1.7);
    expect(await auto(art(200, 160, large), 200, 160)).toMatchObject({ mode: "outline", parts: 10 });
    // Mostly round letters: compact, but on one line.
    const round = word("OPEN", 15, 10, 1.7) + word("OOPL", 15, 85, 1.7);
    expect(await auto(art(170, 160, round), 170, 160)).toMatchObject({ mode: "outline", parts: 8 });
  });

  it("unchanged: one shape → by shape; a big logo with dots → one outline; one row of stickers → one outline", async () => {
    expect(await auto(art(150, 150, `<circle cx="75" cy="75" r="70"/>`), 150, 150)).toEqual({ mode: "shape", parts: 1 });
    const dots = Array.from({ length: 14 }, (_, i) => `<circle cx="${8 + i * 14}" cy="${i % 2 ? 6 : 144}" r="3"/>`).join("");
    expect(await auto(art(200, 150, `<circle cx="100" cy="75" r="60"/>${dots}`), 200, 150)).toEqual({ mode: "outline", parts: 15 });
    const row = Array.from({ length: 6 }, (_, i) => `<circle cx="${25 + i * 49}" cy="30" r="22"/>`).join("");
    expect(await auto(art(300, 60, row), 300, 60)).toEqual({ mode: "outline", parts: 6 });
  });

  it("«Пакет файлов»: a word among the files keeps the line on one outline", () => {
    const sheet = { parts: 12, readySheet: true };
    const logo = { parts: 1, readySheet: false };
    const text = { parts: 5, readySheet: false };
    expect(stickerResolvedCut([logo, sheet])).toEqual({ mode: "each", parts: 12 });
    expect(stickerResolvedCut([sheet, text])).toEqual({ mode: "outline", parts: 5 });
    expect(stickerPartsRasterSize(1748, 2480, READY_SHEET_MAX_PX)).toEqual({ w: 1128, h: 1600 });
  });
});
