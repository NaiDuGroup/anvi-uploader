/**
 * Banner eyelets in the workshop PDF, checked on rendered pixels: a dot 2 cm
 * inside the picture per eyelet, going with the piece when it is turned or
 * repeated, and a caption that stays in the white border.
 */
import path from "node:path";
import { GlobalFonts } from "@napi-rs/canvas";
import { beforeAll, describe, expect, it } from "vitest";
import sharp from "sharp";
import { pdfArtworkToPng } from "@/lib/sheetProduct/pdfArtworkToPng";
import type { WorkshopBoardLine } from "@/lib/workshopBoard/types";
import { packGroupTiles, type GroupTilePackPlacement } from "./groupTilePack";
import { prepareTiles } from "./layoutTiles";
import { lfEyeletMarkPoints, type LfEyeletMarks } from "./lfEyeletMarks";
import { computeLfFinishing, type LfEyeletsInput } from "./lfFinishing";
import { buildRollLayoutPdfBuffer } from "./rollLayoutPdfCore";

// The caption's Helvetica is not embedded in the PDF: the renderer borrows a
// font for it, and a bare CI machine has none (the caption came out empty).
beforeAll(() => {
  const file = path.resolve(process.cwd(), "node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf");
  expect(GlobalFonts.registerFromPath(file, "Helvetica")).toBeTruthy();
});

const PX_PER_CM = 20;
const W = 60;
const H = 40;
const TOP: LfEyeletsInput = { mode: "spacing", spacingCm: 30, edges: ["top"] };

/** Red picture (so a dot is black, its ring white), stored `w × h`. */
const red = (w = W, h = H) =>
  sharp({ create: { width: w * 10, height: h * 10, channels: 3, background: { r: 220, g: 30, b: 30 } } }).png().toBuffer();

function tilesOf(eyelets: LfEyeletsInput | null, quantity: number, includeBorder: boolean, noFold = false) {
  const e = eyelets && computeLfFinishing({ eyelets }, W, H, quantity)!.eyelets!;
  const line = {
    orderNumber: 77,
    orderLineId: "line",
    lineIndex: 1,
    totalLines: 1,
    files: [],
    facts: {
      kind: "lf",
      data: {
        materialName: "BANNER MATT 1.37*30m",
        widthCm: W,
        heightCm: H,
        quantity,
        ...(noFold ? { noFold: true } : {}),
        ...(e ? { eyelets: { eyelets, countPerPiece: e.countPerPiece } } : {}),
      },
    },
  } as unknown as WorkshopBoardLine;
  return prepareTiles([line], new Map(), includeBorder);
}

async function roll(
  eyelets: LfEyeletsInput | null,
  opts: { quantity?: number; rotated?: boolean; border?: boolean; noFold?: boolean; file?: Buffer; withMarks?: boolean } = {},
) {
  const { quantity = 1, rotated = false, withMarks = true, noFold = false } = opts;
  const border = (opts.border ?? true) && !noFold;
  const tiles = tilesOf(eyelets, quantity, opts.border ?? true, noFold);
  const placements: GroupTilePackPlacement[] = [];
  let y = 1;
  for (const t of tiles) {
    const [w, h] = rotated ? [t.heightCm, t.widthCm] : [t.widthCm, t.heightCm];
    placements.push({ tileId: t.id, label: t.label, xCm: 1, yCm: y, widthCm: w, heightCm: h, rotated });
    y += h + 1;
  }
  const buffer = opts.file ?? (await red());
  const pdf = await buildRollLayoutPdfBuffer({
    printableWidthCm: 72,
    totalAlongCm: y,
    placements,
    borderCmByTileId: new Map(tiles.filter((t) => t.borderCm > 0).map((t) => [t.id, t.borderCm])),
    ...(withMarks
      ? { eyeletMarksByTileId: new Map(tiles.flatMap((t) => (t.eyeletMarks ? [[t.id, t.eyeletMarks] as [string, LfEyeletMarks]] : []))) }
      : {}),
    getAsset: async (tileId) => ({ tileId, fileName: "a.png", buffer }),
  });
  const { data, info } = await sharp(await pdfArtworkToPng(Buffer.from(pdf), PX_PER_CM * 2.54))
    .removeAlpha()
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const dark = (x: number, yy: number) => data[yy * info.width + x]! < 30;
  /** Centres (cm) of the black spots of dot size inside the picture of placement `i`. */
  const dots = (i: number) => {
    const p = placements[i]!;
    const b = border ? 4 : 0;
    const x0 = (p.xCm + b) * PX_PER_CM;
    const y0 = (p.yCm + b) * PX_PER_CM;
    const w = (p.widthCm - 2 * b) * PX_PER_CM;
    const h = (p.heightCm - 2 * b) * PX_PER_CM;
    const spots: Array<{ x: number; y: number; n: number }> = [];
    for (let yy = 6; yy < h - 6; yy++) {
      for (let x = 6; x < w - 6; x++) {
        if (!dark(x0 + x, y0 + yy)) continue;
        const s = spots.find((q) => Math.hypot(q.x / q.n - x, q.y / q.n - yy) < 12);
        if (s) Object.assign(s, { x: s.x + x, y: s.y + yy, n: s.n + 1 });
        else spots.push({ x, y: yy, n: 1 });
      }
    }
    return spots.map((s) => [(s.x / s.n + 0.5) / PX_PER_CM, (s.y / s.n + 0.5) / PX_PER_CM] as const);
  };
  /** Dark pixels in the white border of placement `i`: on each side, clear of the cut line and of the picture. */
  const borderInk = (i: number) => {
    const p = placements[i]!;
    const px = (v: number) => Math.round(v * PX_PER_CM);
    const count = (x0: number, y0: number, x1: number, y1: number) => {
      let n = 0;
      for (let yy = px(y0); yy < px(y1); yy++) for (let x = px(x0); x < px(x1); x++) if (dark(x, yy)) n++;
      return n;
    };
    const { xCm: x, yCm: yy, widthCm: w, heightCm: h } = p;
    return {
      top: count(x + 0.2, yy + 0.2, x + w - 0.2, yy + 3.9),
      bottom: count(x + 0.2, yy + h - 3.9, x + w - 0.2, yy + h - 0.2),
      right: count(x + w - 3.9, yy + 0.2, x + w - 0.2, yy + h - 0.2),
      /** The outer 1 cm and the 0.5 cm next to the picture stay clear. */
      bottomEdges: count(x + 0.2, yy + h - 1, x + w - 0.2, yy + h - 0.2) + count(x + 4, yy + h - 3.9, x + w - 4, yy + h - 3.5),
    };
  };
  return { pdf: Buffer.from(pdf).toString("latin1"), dots, borderInk };
}

const sorted = (pts: ReadonlyArray<readonly [number, number]>) =>
  [...pts].sort((a, b) => Math.round(a[1]) - Math.round(b[1]) || a[0] - b[0]);

function expectDots(actual: ReadonlyArray<readonly [number, number]>, expected: ReadonlyArray<readonly [number, number]>) {
  expect(actual).toHaveLength(expected.length);
  const e = sorted(expected);
  sorted(actual).forEach((p, i) => {
    expect(Math.abs(p[0] - e[i]![0])).toBeLessThan(0.06);
    expect(Math.abs(p[1] - e[i]![1])).toBeLessThan(0.06);
  });
}

describe("eyelet marks in the roll layout PDF", () => {
  it("one dot per eyelet, 2 cm inside the picture, with a caption under it", async () => {
    const r = await roll({ mode: "spacing", spacingCm: 30 });
    const m = tilesOf({ mode: "spacing", spacingCm: 30 }, 1, true)[0]!.eyeletMarks!;
    expectDots(r.dots(0), lfEyeletMarkPoints(m)!.map((p) => [p.xCm, p.yCm] as const));
    const ink = r.borderInk(0);
    expect(ink.bottom).toBeGreaterThan(50);
    expect(ink.top).toBe(0);
    expect(ink.bottomEdges).toBe(0);
  });

  it("turned piece: the top edge goes to the left side, the caption to the right", async () => {
    const r = await roll(TOP, { rotated: true });
    expectDots(r.dots(0), [[2, 2], [2, 30], [2, 58]]);
    expect(r.borderInk(0).right).toBeGreaterThan(50);
    expect(r.borderInk(0).top).toBe(0);
  });

  it("copies: each one has its own dots", async () => {
    const r = await roll(TOP, { quantity: 3 });
    for (const i of [0, 1, 2]) expectDots(r.dots(i), [[2, 2], [30, 2], [58, 2]]);
  });

  it("border off: dots, but no caption", async () => {
    const r = await roll({ mode: "corners" }, { border: false });
    expectDots(r.dots(0), [[2, 2], [58, 2], [2, 38], [58, 38]]);
    expect(r.pdf).not.toContain("Helvetica");
  });

  it("no hem: the piece is the picture itself although the border is on; dots, no caption", async () => {
    const tile = tilesOf({ mode: "corners" }, 1, true, true)[0]!;
    expect([tile.widthCm, tile.heightCm, tile.borderCm]).toEqual([W, H, 0]);
    const r = await roll({ mode: "corners" }, { noFold: true });
    expectDots(r.dots(0), [[2, 2], [58, 2], [2, 38], [58, 38]]);
    expect(r.pdf).not.toContain("Helvetica");
  });

  it("no hem: a banner as wide as the roll prints fits it, with hem it does not", () => {
    const pack = (noFold: boolean) => packGroupTiles(tilesOf(null, 1, true, noFold), H, 1);
    expect(pack(true).unplacedTileIds).toEqual([]);
    expect(pack(false).unplacedTileIds).toHaveLength(1);
  });

  it("top only and a file lying the other way: no dots, the caption says so", async () => {
    const r = await roll(TOP, { file: await red(H, W) });
    expect(r.dots(0)).toHaveLength(0);
    expect(r.borderInk(0).bottom).toBeGreaterThan(50);
  });

  it("no eyelets: nothing is added", async () => {
    const r = await roll(null);
    expect(r.dots(0)).toHaveLength(0);
    expect(r.borderInk(0)).toEqual({ top: 0, bottom: 0, right: 0, bottomEdges: 0 });
    const date = /\/(CreationDate|ModDate) \([^)]*\)/g;
    expect(r.pdf.replace(date, "")).toBe((await roll(null, { withMarks: false })).pdf.replace(date, ""));
  });
});
