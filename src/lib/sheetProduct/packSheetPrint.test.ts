import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BUSINESS_CARD_BACK_PAPER_TYPE, BUSINESS_CARD_FRONT_PAPER_TYPE } from "@/lib/businessCard/businessCardConstants";
import type { SheetPaperSnapshot } from "@/lib/businessCard/types";
import { buildPostcardLineData, quotePostcardPack, type PostcardPresetId } from "@/lib/postcard/postcard";
import type { PostcardPackCard } from "@/lib/postcard/postcardPack";
import { cmToPx } from "@/lib/printDimensions";
import { renderSheetLineRasters, sheetLineArtwork, sheetLineGeometry, type SheetPrintLine } from "./lineSheetPrint";
import { renderPackPart, sheetLinePack } from "./packSheetPrint";

const store = new Map<string, Buffer>();
const reads: string[] = [];
vi.mock("@/lib/largeFormat/readOrderFileBuffer", () => ({
  readOrderFileBuffer: async (url: string) => {
    reads.push(url);
    return store.get(url) ?? null;
  },
}));

const paper = {
  id: "p300", name: "A4+ 300gr", gsm: 300, sheetWidthCm: 22.5, sheetHeightCm: 32, costPerSheet: 2, retailPricePerSheet: 12, dealerPricePerSheet: 8,
} as unknown as SheetPaperSnapshot;
const options = { purpose: "card", format: "A4+", wholeSheet: false, lamination: "none", creaseLines: 0, roundedCorners: false, figuredCut: false } as const;

type Rgb = [number, number, number];
const solid = (rgb: Rgb, w: number, h: number) =>
  sharp({ create: { width: w, height: h, channels: 3, background: { r: rgb[0], g: rgb[1], b: rgb[2] } } }).png().toBuffer();
/** Clearly different colours, none white. */
const colour = (i: number, back: boolean): Rgb => [20 + i * 22, back ? 200 : 40, back ? 40 : 230 - i * 20];

function packLine(cards: PostcardPackCard[], size: { preset?: PostcardPresetId; w: number; h: number }, separateSets = true): SheetPrintLine {
  const q = quotePostcardPack({
    paperSnapshot: paper,
    avgPaperCostPerSheet: null,
    presetId: size.preset ?? "custom",
    trimWidthCm: size.w,
    trimHeightCm: size.h,
    options,
    customerType: "retail",
    pack: { separateSets, cards },
  });
  if (!q.ok) throw new Error(q.code);
  const files = [
    ...[...new Set(cards.map((c) => c.front))].map((u) => ({ id: `F-${u}`, fileName: `${u}.png`, fileUrl: u, paperType: BUSINESS_CARD_FRONT_PAPER_TYPE })),
    ...[...new Set(cards.flatMap((c) => (c.back ? [c.back] : [])))].map((u) => ({ id: `B-${u}`, fileName: `${u}.png`, fileUrl: u, paperType: BUSINESS_CARD_BACK_PAPER_TYPE })),
  ];
  return { id: "l1", productType: "postcard", orderNumber: 11956, lineNumber: 1, data: q.data, files };
}

const render = (line: SheetPrintLine, extra: Partial<Parameters<typeof renderPackPart>[0]> = {}) =>
  renderPackPart({ line, pack: sheetLinePack(line)!, geometry: sheetLineGeometry(line), fromSheet: 0, ...extra });

async function sampler(png: Buffer) {
  const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
  return (xCm: number, yCm: number): Rgb => {
    const i = (cmToPx(yCm, 300) * info.width + cmToPx(xCm, 300)) * info.channels;
    return [data[i]!, data[i + 1]!, data[i + 2]!];
  };
}

beforeEach(() => {
  store.clear();
  reads.length = 0;
});

describe("pack print", () => {
  for (const [name, size] of [
    ["turned slots (5.5 × 8)", { w: 5.5, h: 8 }],
    ["upright slots (8 × 5.5)", { w: 8, h: 5.5 }],
  ] as const) {
    it(`${name}: on the finished pages every back lies behind its own front, blank behind the rest`, async () => {
      const cards: PostcardPackCard[] = [];
      for (let i = 0; i < 7; i++) {
        store.set(`f${i}`, await solid(colour(i, false), 59, 84));
        if (i !== 2) store.set(`b${i}`, await solid(colour(i, true), 59, 84));
        cards.push({ front: `f${i}`, back: i === 2 ? null : `b${i}`, copies: 1, group: "" });
      }
      const line = packLine(cards, size);
      const { layout } = sheetLineGeometry(line);
      expect(layout.cardsPerSheet).toBe(10);
      const part = await render(line);
      expect(part.pages.map((p) => p.image)).toEqual([0, 1]);
      const front = await sampler(part.rasters[0]!);
      const back = await sampler(part.rasters[1]!);
      layout.placements.forEach((p, slot) => {
        // Off-centre on purpose; the paper turned over on its long edge: x is mirrored, y stays.
        const x = p.xCm + p.widthCm * 0.3;
        const y = p.yCm + p.heightCm * 0.4;
        expect(front(x, y)).toEqual(slot < 7 ? colour(slot, false) : [255, 255, 255]);
        expect(back(layout.sheetWidthCm - x, y)).toEqual(slot < 7 && slot !== 2 ? colour(slot, true) : [255, 255, 255]);
      });
    });
  }

  it("one design: byte for byte the rasters of the ordinary line (front and turned back, with and without bleed)", async () => {
    for (const [w, h, px] of [[5.5, 8, [590, 840]], [10.5, 14.8, [525, 740]]] as const) {
      // Not symmetric, so a wrong turn shows.
      const art = async (rgb: Rgb) =>
        sharp(await solid(rgb, px[0], px[1]))
          .composite([{ input: await solid([10, 10, 10], 90, 40), left: 30, top: 50 }])
          .png()
          .toBuffer();
      store.set("f", await art([200, 60, 60]));
      store.set("b", await art([60, 60, 200]));
      const line = packLine([{ front: "f", back: "b", copies: 40, group: "" }], { w, h });
      const part = await render(line);
      const single = buildPostcardLineData({
        paperSnapshot: paper, avgPaperCostPerSheet: null, presetId: "custom", trimWidthCm: w, trimHeightCm: h, sides: "two", quantity: 40, options, customerType: "retail",
      });
      if (!single.ok) throw new Error(single.code);
      const plain: SheetPrintLine = { ...line, data: single.data };
      const rasters = await renderSheetLineRasters(plain, sheetLineGeometry(plain));
      expect(part.rasters).toHaveLength(2);
      expect(part.rasters[0]!.equals(rasters[0]!)).toBe(true);
      expect(part.rasters[1]!.equals(rasters[1]!)).toBe(true);
      expect(part.pages).toHaveLength(2 * single.data.sheetsUsed);
    }
  }, 60_000);

  it("#11956 shape: 4 sets × 8 cards × 4, own sheets → 32 pages, one raster per distinct side, slug with the set", async () => {
    const cards: PostcardPackCard[] = [];
    for (const g of ["001", "002", "003", "004"]) {
      store.set(`${g}/back`, await solid([100, 100, 40], 59, 84));
      for (let i = 0; i < 8; i++) {
        store.set(`${g}/${i}`, await solid(colour(i, false), 59, 84));
        cards.push({ front: `${g}/${i}`, back: `${g}/back`, copies: 4, group: g });
      }
    }
    const line = packLine(cards, { w: 5.5, h: 8 });
    const part = await render(line);
    expect(part).toMatchObject({ fromSheet: 0, toSheet: 4, distinctSheets: 4, printedSheets: 16, firstPrintedSheet: 1 });
    expect(part.pages).toHaveLength(32);
    expect(part.rasters).toHaveLength(8);
    expect(part.pages.slice(0, 10).map((p) => p.image)).toEqual([0, 1, 0, 1, 0, 1, 0, 1, 2, 3]);
    expect(part.pages[8]!.slug!.text).toBe("#11956.1  002  5.5x8cm x128  sheet 5/16");
    expect(part.pages.filter((_, i) => i % 2 === 1).every((p) => p.slug == null)).toBe(true);
    // Every file is read once, the shared back too.
    expect([...reads].sort()).toEqual([...store.keys()].sort());
  }, 60_000);

  it("big pack: parts of whole sheets that continue where the last one stopped", async () => {
    const cards: PostcardPackCard[] = [];
    for (let i = 0; i < 5; i++) {
      store.set(`f${i}`, await solid(colour(i, false), 210, 297));
      cards.push({ front: `f${i}`, back: null, copies: 2, group: "" });
    }
    const line = packLine(cards, { preset: "pc_a4", w: 21, h: 29.7 });
    const a = await render(line, { maxBytes: 1 });
    expect(a).toMatchObject({ fromSheet: 0, toSheet: 1, distinctSheets: 5, printedSheets: 2, firstPrintedSheet: 1 });
    let clock = 0;
    const b = await render(line, { fromSheet: a.toSheet, planHash: a.planHash, maxMs: 3, now: () => clock++ });
    expect(b).toMatchObject({ fromSheet: 1, toSheet: 4, printedSheets: 6, firstPrintedSheet: 3 });
    expect(b.pages[0]!.slug!.text).toContain("sheet 3/10");
    const c = await render(line, { fromSheet: b.toSheet, planHash: b.planHash });
    expect(c).toMatchObject({ toSheet: 5, printedSheets: 2, firstPrintedSheet: 9 });
  }, 60_000);

  it("a pack edited between two parts is refused; a file replaced on a sheet still to come is not", async () => {
    const cards: PostcardPackCard[] = [];
    for (let i = 0; i < 4; i++) {
      store.set(`f${i}`, await solid(colour(i, false), 210, 297));
      cards.push({ front: `f${i}`, back: null, copies: 2, group: i < 2 ? "a" : "b" });
    }
    for (const u of ["new", "f1b"]) store.set(u, await solid([9, 9, 9], 210, 297));
    const a4 = { preset: "pc_a4", w: 21, h: 29.7 } as const;
    const first = await render(packLine(cards, a4), { maxBytes: 1 });
    expect(first.toSheet).toBe(1);
    const next = (list: PostcardPackCard[], planHash: string | undefined = first.planHash, fromSheet = 1, size: Parameters<typeof packLine>[1] = a4) =>
      render(packLine(list, size), { fromSheet, planHash, maxBytes: 1 });
    const patched = (i: number, over: Partial<PostcardPackCard>) => cards.map((c, k) => (k === i ? { ...c, ...over } : c));

    expect((await next(patched(2, { front: "new" }))).fromSheet).toBe(1);
    const refused = { code: "postcard_pack_changed", status: 409, messageRu: "Пакет изменился — скачайте макет заново" };
    await expect(next(patched(3, { copies: 3 }))).rejects.toMatchObject(refused);
    await expect(next(patched(1, { group: "b" }))).rejects.toMatchObject(refused);
    // A design moved out of the part already downloaded, or its file replaced there.
    await expect(next([cards[1]!, cards[0]!, cards[2]!, cards[3]!])).rejects.toMatchObject(refused);
    await expect(next(patched(0, { front: "f1b" }))).rejects.toMatchObject(refused);
    await expect(next(cards.slice(0, 1))).rejects.toMatchObject(refused);
    await expect(next(cards, first.planHash, 2)).rejects.toMatchObject(refused);
    await expect(render(packLine(cards, a4), { fromSheet: 1 })).rejects.toMatchObject(refused);
  }, 60_000);

  it("names every file that cannot be printed, on later sheets too", async () => {
    const cards: PostcardPackCard[] = [];
    for (let i = 0; i < 5; i++) {
      store.set(`f${i}`, i === 1 || i === 3 ? Buffer.from("no picture") : await solid(colour(i, false), 210, 297));
      cards.push({ front: `f${i}`, back: null, copies: 1, group: "" });
    }
    const line = packLine(cards, { preset: "pc_a4", w: 21, h: 29.7 });
    await expect(render(line)).rejects.toMatchObject({
      code: "postcard_pack_file_unreadable",
      messageRu: "Эти файлы не картинки и не читаемые PDF — замените их (2): «f1.png», «f3.png»",
    });
    store.delete("f4");
    await expect(render(line)).rejects.toMatchObject({ messageRu: expect.stringContaining("Не удалось загрузить файл «f4.png»") });
  }, 60_000);

  it("names the file that is missing or unreadable; never prints a pack as its first design", async () => {
    store.set("f0", await solid([1, 2, 3], 59, 84));
    store.set("f1", Buffer.from("not a picture"));
    const line = packLine([0, 1].map((i) => ({ front: `f${i}`, back: null, copies: 1, group: "" })), { w: 5.5, h: 8 });
    await expect(render(line)).rejects.toMatchObject({ code: "postcard_pack_file_unreadable", messageRu: expect.stringContaining("f1.png") });
    store.delete("f1");
    await expect(render(line)).rejects.toMatchObject({ code: "file_load_failed" });
    expect(() => sheetLinePack({ ...line, files: line.files.slice(0, 1) })).toThrow("postcard_pack_file_missing");
    expect(() => sheetLineArtwork(line)).toThrow("postcard_pack_not_supported");
  });
});
