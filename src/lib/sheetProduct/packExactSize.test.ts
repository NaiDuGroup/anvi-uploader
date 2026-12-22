/**
 * «Точный размер, не ужимать» and «Головой вверх, как книга» of a «Пакет файлов»,
 * on the finished rasters (prod #12045: CD tray cards 151 × 118 mm made at the
 * trim size), and that a pack without them prints as it always did.
 */
import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mixedSheetBuilder } from "@/lib/businessCard/businessCardSheetPng";
import { BUSINESS_CARD_BACK_PAPER_TYPE, BUSINESS_CARD_FRONT_PAPER_TYPE } from "@/lib/businessCard/businessCardConstants";
import type { SheetPaperSnapshot } from "@/lib/businessCard/types";
import { quotePostcardPack } from "@/lib/postcard/postcard";
import type { PostcardPackData } from "@/lib/postcard/postcardPack";
import { cmToPx } from "@/lib/printDimensions";
import { sheetLineGeometry, type SheetPrintLine } from "./lineSheetPrint";
import { renderPackPart, sheetLinePack } from "./packSheetPrint";

const store = new Map<string, Buffer>();
vi.mock("@/lib/largeFormat/readOrderFileBuffer", () => ({ readOrderFileBuffer: async (url: string) => store.get(url) ?? null }));

const paper = {
  id: "p150", name: "A4+ 150gr", gsm: 150, sheetWidthCm: 22.5, sheetHeightCm: 32, costPerSheet: 2, retailPricePerSheet: 12, dealerPricePerSheet: 8,
} as unknown as SheetPaperSnapshot;
const options = { purpose: "card", format: "A4+", wholeSheet: false, lamination: "none", creaseLines: 0, roundedCorners: false, figuredCut: false } as const;

function lineOf(pack: PostcardPackData, w: number, h: number): SheetPrintLine {
  const q = quotePostcardPack({ paperSnapshot: paper, avgPaperCostPerSheet: null, presetId: "custom", trimWidthCm: w, trimHeightCm: h, options, customerType: "retail", pack });
  if (!q.ok) throw new Error(q.code);
  const file = (paperType: string) => (u: string) => ({ id: `${paperType}-${u}`, fileName: `${u}.png`, fileUrl: u, paperType });
  return {
    id: "l1", productType: "postcard", orderNumber: 12045, lineNumber: 1, data: q.data,
    files: [
      ...[...new Set(pack.cards.map((c) => c.front))].map(file(BUSINESS_CARD_FRONT_PAPER_TYPE)),
      ...[...new Set(pack.cards.flatMap((c) => c.back ?? []))].map(file(BUSINESS_CARD_BACK_PAPER_TYPE)),
    ],
  };
}
const render = (line: SheetPrintLine, extra: Partial<Parameters<typeof renderPackPart>[0]> = {}) =>
  renderPackPart({ line, pack: sheetLinePack(line)!, geometry: sheetLineGeometry(line), fromSheet: 0, ...extra });

/** Every pixel its own colour, no two rows or columns alike: a shift, a scale or a mirror shows. The outermost pixel is a grey seam. */
async function art(w: number, h: number, seed: number, dpi: number | null = 300): Promise<Buffer> {
  const data = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3;
      const seam = x === 0 || y === 0 || x === w - 1 || y === h - 1;
      data[i] = seam ? 128 : (x * 200) / w;
      data[i + 1] = seam ? 128 : (y * 200) / h;
      data[i + 2] = seam ? 128 : 40 * seed + ((Math.floor(x / 9) + Math.floor(y / 7)) % 2) * 30;
    }
  }
  const img = sharp(data, { raw: { width: w, height: h, channels: 3 } });
  return (dpi ? img.withMetadata({ density: dpi }) : img).png().toBuffer();
}
const px = (cm: number): number => cmToPx(cm, 300);
const raw = async (b: Buffer) => sharp(b).removeAlpha().raw().toBuffer({ resolveWithObject: true });
type Raw = Awaited<ReturnType<typeof raw>>;
const at = (r: Raw, x: number, y: number): number[] => [...r.data.subarray((y * r.info.width + x) * 3, (y * r.info.width + x) * 3 + 3)];

/** A card cut out of a sheet raster with its bleed, turned back upright. */
async function slotOf(sheet: Buffer, slot: { xCm: number; yCm: number; widthCm: number; heightCm: number }, turnBack: number): Promise<Raw> {
  const cut = await sharp(sheet)
    .extract({ left: px(slot.xCm), top: px(slot.yCm), width: px(slot.widthCm), height: px(slot.heightCm) })
    .png()
    .toBuffer();
  return raw(await sharp(cut).rotate(turnBack).png().toBuffer());
}
/** Mean difference of the trim of `card` from the source, both in source pixels. */
async function trimDiff(card: Raw, source: Buffer, bleedPx: number): Promise<number> {
  const s = await raw(source);
  let sum = 0;
  let n = 0;
  for (let y = 10; y < s.info.height - 10; y += 13) {
    for (let x = 10; x < s.info.width - 10; x += 11) {
      const [a, b] = [at(card, x + bleedPx, y + bleedPx), at(s, x, y)];
      sum += Math.abs(a[0]! - b[0]!) + Math.abs(a[1]! - b[1]!) + Math.abs(a[2]! - b[2]!);
      n += 3;
    }
  }
  return sum / n;
}

const BLEED = px(0.2);
const W = px(15.1);
const H = px(11.8);

beforeEach(() => store.clear());

describe("«Точный размер, не ужимать»", () => {
  it("#12045, 151 × 118: the file lies 1:1 at the trim, the bleed is its edge colour carried straight out", async () => {
    store.set("f", await art(W, H, 1));
    const line = lineOf({ separateSets: true, exactSize: true, cards: [{ front: "f", back: null, copies: 2, group: "" }] }, 15.1, 11.8);
    const { layout } = sheetLineGeometry(line);
    const part = await render(line);
    expect(layout.cardsPerSheet).toBe(2);
    const card = await slotOf(part.rasters[0]!, layout.placements[0]!, 0);
    expect(await trimDiff(card, store.get("f")!, BLEED)).toBeLessThan(2);
    const source = await raw(store.get("f")!);
    const near = (a: number[], b: number[]) => expect(Math.max(...a.map((v, i) => Math.abs(v - b[i]!)))).toBeLessThanOrEqual(3);
    for (const y of [40, 333, 700, H - 50]) {
      // The whole bleed row is one colour: the edge just inside the seam. Nothing mirrored, no grey seam.
      for (const x of [4, 8, 15, BLEED, BLEED + 1]) near(at(card, x, y + BLEED), at(source, 2, y));
      for (const x of [4, 8, 15]) near(at(card, card.info.width - 1 - x, y + BLEED), at(source, W - 3, y));
    }
    for (const x of [40, 500, W - 50]) {
      for (const y of [4, 8, 15]) near(at(card, x + BLEED, y), at(source, x, 2));
    }
  }, 60_000);

  it("off, the same file is shrunk inside the cut as ever", async () => {
    store.set("f", await art(W, H, 1));
    const line = lineOf({ separateSets: true, cards: [{ front: "f", back: null, copies: 1, group: "" }, { front: "f", back: null, copies: 1, group: "b" }] }, 15.1, 11.8);
    const part = await render(line);
    const card = await slotOf(part.rasters[0]!, sheetLineGeometry(line).layout.placements[0]!, 0);
    expect(await trimDiff(card, store.get("f")!, BLEED)).toBeGreaterThan(4);
  }, 60_000);

  it("a file that carries the bleed prints byte for byte as without the option", async () => {
    store.set("f", await art(px(15.5), px(12.2), 2));
    const cards = [{ front: "f", back: null, copies: 2, group: "" }];
    const off = await render(lineOf({ separateSets: true, cards }, 15.1, 11.8));
    const on = await render(lineOf({ separateSets: true, exactSize: true, cards }, 15.1, 11.8));
    expect(on.rasters[0]!.equals(off.rasters[0]!)).toBe(true);
  }, 60_000);

  it("120 × 120: the real size tells the trim from the trim with its bleed; a file that does not say is taken for the trim", async () => {
    const T = px(12);
    const F = px(12.4);
    for (const [name, side, dpi, isTrim] of [["trim", T, 300, true], ["bleed", F, 300, false], ["unknown", F, null, true], ["other dpi", F, 150, true]] as const) {
      const source = await art(side, side, 3, dpi);
      store.set("f", source);
      const line = lineOf({ separateSets: true, exactSize: true, cards: [{ front: "f", back: null, copies: 1, group: "" }] }, 12, 12);
      const part = await render(line);
      const card = await slotOf(part.rasters[0]!, sheetLineGeometry(line).layout.placements[0]!, 0);
      const want = await sharp(source).resize(isTrim ? T : F, isTrim ? T : F, { fit: "fill" }).png().toBuffer();
      expect(await trimDiff(card, want, isTrim ? BLEED : 0), name).toBeLessThan(3);
    }
  }, 60_000);
});

describe("«Головой вверх, как книга»", () => {
  /** Where the head (the dark band of the artwork) lies in a slot. */
  const headed = async (w: number, h: number, rgb: [number, number, number]) =>
    sharp({ create: { width: w, height: h, channels: 3, background: { r: rgb[0], g: rgb[1], b: rgb[2] } } })
      .composite([{ input: { create: { width: w, height: Math.round(h / 4), channels: 3, background: { r: 0, g: 0, b: 0 } } }, left: 0, top: 0 }])
      .png()
      .toBuffer();
  const headOf = async (sheet: Buffer, slot: { xCm: number; yCm: number; widthCm: number; heightCm: number }): Promise<string> => {
    const r = await raw(sheet);
    const dark = (fx: number, fy: number) => at(r, px(slot.xCm + slot.widthCm * fx), px(slot.yCm + slot.heightCm * fy)).every((v) => v < 60);
    return [["top", 0.5, 0.12], ["bottom", 0.5, 0.88], ["left", 0.12, 0.5], ["right", 0.88, 0.5]].filter(([, x, y]) => dark(x as number, y as number)).map(([n]) => n).join();
  };

  for (const [name, w, h, headFront] of [
    ["upright grid (151 × 118)", 15.1, 11.8, "top"],
    ["turned grid (148 × 105)", 14.8, 10.5, "left"],
  ] as const) {
    it(`${name}: after the flip over the long edge the heads lie on each other`, async () => {
      for (const i of [0, 1, 2, 3]) {
        store.set(`f${i}`, await headed(px(w), px(h), [200, 80 + i * 40, 60]));
        store.set(`b${i}`, await headed(px(w), px(h), [60, 80 + i * 40, 200]));
      }
      const cards = Array.from({ length: h === 11.8 ? 2 : 4 }, (_, i) => ({ front: `f${i}`, back: `b${i}`, copies: 1, group: "" }));
      for (const [headUp, back] of [[true, headFront], [false, headFront === "top" ? "bottom" : headFront]] as const) {
        const line = lineOf({ separateSets: true, exactSize: true, ...(headUp ? { headUpBacks: true as const } : {}), cards }, w, h);
        const { layout } = sheetLineGeometry(line);
        const part = await render(line);
        // Turned over its long edge: the back seen through the paper.
        const through = await sharp(part.rasters[1]!).flop().png().toBuffer();
        for (const slot of layout.placements) {
          expect(await headOf(part.rasters[0]!, slot)).toBe(headFront);
          expect(await headOf(through, slot)).toBe(back);
        }
      }
    }, 60_000);
  }
});

describe("a pack without the options", () => {
  const cards = [0, 1, 2].map((i) => ({ front: `f${i}`, back: `b${i}`, copies: 1, group: "" }));
  const fill = async (w: number, h: number) => {
    for (const i of [0, 1, 2]) {
      store.set(`f${i}`, await art(w, h, i));
      store.set(`b${i}`, await art(w, h, i + 3));
    }
  };

  it("prints byte for byte what the sheet builder made before they existed", async () => {
    await fill(px(8), px(5.5));
    const line = lineOf({ separateSets: true, cards }, 8, 5.5);
    expect(Object.keys(line.data.postcard!.pack!).sort()).toEqual(["cards", "separateSets"]);
    const { layout } = sheetLineGeometry(line);
    const part = await render(line);
    const builder = mixedSheetBuilder({
      layout, artworkFit: "fill", bleedCm: 0.2,
      generateMissingBleed: { trim: { widthCm: 8, heightCm: 5.5 }, bleedCm: 0.2, contentAware: false },
    });
    const made = new Map(await Promise.all([...store].map(async ([u, buffer]) => [u, await builder.card({ fileName: `${u}.png`, buffer })] as const)));
    const front = await builder.sheet(layout.placements.map((_, i) => (i < 3 ? made.get(`f${i}`)! : null)), 0);
    expect(part.rasters[0]!.equals(front)).toBe(true);
    // The backs too: at the mirrored places, the sheet turned by 180°.
    const cols = layout.columns;
    const backCells = layout.placements.map((_, i) => {
      const mirrored = layout.placements.length - 1 - i;
      const behind = Math.floor(mirrored / cols) * cols + (cols - 1 - (mirrored % cols));
      return behind < 3 ? made.get(`b${behind}`)! : null;
    });
    expect(part.rasters[1]!.equals(await builder.sheet(backCells, 180))).toBe(true);
  }, 60_000);

  it("keeps the plan fingerprint of a download begun before; each option changes it, and a change between two parts is refused", async () => {
    await fill(120, 90);
    const many = Array.from({ length: 6 }, (_, i) => ({ ...cards[i % 3]!, copies: 1, group: String(i) }));
    const hash = async (extra: Partial<PostcardPackData>) => {
      const line = lineOf({ separateSets: true, cards: many, ...extra }, 15.1, 11.8);
      return { line, planHash: (await render(line, { maxMs: 0 })).planHash };
    };
    const plain = await hash({});
    // Taken from origin/main before the options (b283ae04).
    expect(plain.planHash).toBe("a58abf99728850bc");
    const exact = await hash({ exactSize: true });
    const headUp = await hash({ headUpBacks: true });
    expect(new Set([plain.planHash, exact.planHash, headUp.planHash]).size).toBe(3);
    for (const [line, planHash] of [[exact.line, plain.planHash], [headUp.line, exact.planHash], [plain.line, headUp.planHash]] as const) {
      await expect(render(line, { fromSheet: 1, planHash })).rejects.toMatchObject({ code: "postcard_pack_changed" });
    }
  }, 60_000);
});
