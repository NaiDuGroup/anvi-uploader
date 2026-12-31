import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BUSINESS_CARD_BACK_PAPER_TYPE, BUSINESS_CARD_FRONT_PAPER_TYPE } from "@/lib/businessCard/businessCardConstants";
import type { SheetPaperSnapshot } from "@/lib/businessCard/types";
import { buildPostcardLineData, quotePostcardPack, type PostcardPresetId } from "@/lib/postcard/postcard";
import type { PostcardPackAssembly, PostcardPackCard } from "@/lib/postcard/postcardPack";
import { buildSheetPdf } from "@/lib/businessCard/businessCardSheetPdf";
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

function packLine(cards: PostcardPackCard[], size: { preset?: PostcardPresetId; w: number; h: number }, separateSets = true, assembly?: PostcardPackAssembly): SheetPrintLine {
  const q = quotePostcardPack({
    paperSnapshot: paper,
    avgPaperCostPerSheet: null,
    presetId: size.preset ?? "custom",
    trimWidthCm: size.w,
    trimHeightCm: size.h,
    options,
    customerType: "retail",
    pack: { separateSets, cards, ...(assembly ? { assembly } : {}) },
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

  it("one common front, a back of its own on every card: also on the last, partly filled sheet", async () => {
    const front: Rgb = [10, 10, 10];
    store.set("fata", await solid(front, 59, 84));
    const cards: PostcardPackCard[] = [];
    for (let i = 0; i < 13; i++) {
      store.set(`b${i}`, await solid([20 + i * 15, 200, 40], 59, 84));
      cards.push({ front: "fata", back: `b${i}`, copies: 1, group: "" });
    }
    const line = packLine(cards, { w: 5.5, h: 8 });
    const { layout } = sheetLineGeometry(line);
    const part = await render(line);
    const per = layout.cardsPerSheet;
    expect(part.pages).toHaveLength(2 * Math.ceil(13 / per));
    expect(reads.filter((u) => u === "fata")).toHaveLength(1);
    for (let s = 0; s * per < 13; s++) {
      const [f, b] = [await sampler(part.rasters[part.pages[2 * s]!.image]!), await sampler(part.rasters[part.pages[2 * s + 1]!.image]!)];
      layout.placements.forEach((p, slot) => {
        const i = s * per + slot;
        const [x, y] = [p.xCm + p.widthCm * 0.3, p.yCm + p.heightCm * 0.4];
        expect(f(x, y)).toEqual(i < 13 ? front : [255, 255, 255]);
        expect(b(layout.sheetWidthCm - x, y)).toEqual(i < 13 ? [20 + i * 15, 200, 40] : [255, 255, 255]);
      });
    }
  }, 60_000);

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

  describe("«Собрать в календарь / блок»", () => {
    const TOP = { binding: "spiral", edge: "top" } as const;
    const A4 = { preset: "pc_a4", w: 21, h: 29.7 } as const;
    const book = async (leaves: number, books: number, size: readonly [number, number] = [210, 297]) => {
      const cards: PostcardPackCard[] = [];
      for (let i = 0; i < leaves; i++) {
        store.set(`f${i}`, await solid(colour(i, false), ...size));
        cards.push({ front: `f${i}`, back: null, copies: books, group: "" });
      }
      return cards;
    };

    it("one leaf per sheet: 1..5 three times, every raster and every file once", async () => {
      const part = await render(packLine(await book(5, 3), A4, true, TOP));
      expect(part.pages.map((p) => p.image)).toEqual([0, 1, 2, 3, 4, 0, 1, 2, 3, 4, 0, 1, 2, 3, 4]);
      expect(part.rasters).toHaveLength(5);
      expect(reads).toHaveLength(5);
      expect(part).toMatchObject({ fromSheet: 0, toSheet: 15, distinctSheets: 15, printedSheets: 15 });
      expect(part.pages[14]!.slug!.text).toContain("sheet 15/15");
    }, 60_000);

    it("two per sheet, an odd total: cut on the finished pages and stacked, the leaves run 1..3 three times", async () => {
      const line = packLine(await book(3, 3, [148, 210]), { preset: "pc_a5", w: 14.8, h: 21 }, true, TOP);
      const { layout } = sheetLineGeometry(line);
      expect(layout.cardsPerSheet).toBe(2);
      const part = await render(line);
      const sheets = await Promise.all(part.pages.map((p) => sampler(part.rasters[p.image]!)));
      const piles = layout.placements.map((p) => sheets.map((at) => at(p.xCm + p.widthCm / 2, p.yCm + p.heightCm / 2)));
      const leaves = piles.flat().filter((c) => c.join() !== "255,255,255");
      expect(leaves).toEqual([0, 1, 2, 0, 1, 2, 0, 1, 2].map((i) => colour(i, false)));
      expect(part.pages).toHaveLength(5);
    }, 60_000);

    it("rasters that outgrow the part become JPEG: still one file; a new leaf after the limit starts the next part", async () => {
      const line = packLine(await book(4, 5), A4, true, TOP);
      const plain = await render(line);
      const total = plain.rasters.reduce((n, r) => n + r.byteLength, 0);
      const part = await render(line, { maxBytes: Math.ceil(total * 0.6), maxMs: 1e9 });
      const jpegs = part.rasters.filter((r) => r[0] === 0xff).length;
      expect(jpegs).toBe(part.rasters.length);
      const pdf = await PDFDocument.load(await buildSheetPdf(part.rasters, part.pages, { landscape: true }));
      expect(pdf.getPageCount()).toBe(part.pages.length);
      const { r, g, b } = (await sharp(part.rasters[1]!).stats()).dominant;
      expect(Math.abs(r - colour(1, false)[0]) + Math.abs(g - 40) + Math.abs(b - 210)).toBeLessThan(40);

      // Time over after the first leaves: no part may repeat or lose a sheet.
      let clock = 0;
      const seen: string[] = [];
      for (let from = 0, planHash: string | undefined; from < 20; ) {
        clock = 0;
        const p = await render(line, { fromSheet: from, planHash, maxMs: 2, now: () => clock++ });
        seen.push(...p.pages.map((x) => x.slug!.text.split("sheet ")[1]!));
        from = p.toSheet;
        planHash = p.planHash;
      }
      expect(seen).toEqual(Array.from({ length: 20 }, (_, i) => `${i + 1}/20`));
    }, 60_000);

    it("the time and the bytes stop a part only before a leaf that is not drawn yet", async () => {
      let clock = 0;
      const part = await render(packLine(await book(3, 6), A4, true, TOP), { maxMs: 3, now: () => clock++ });
      expect(part).toMatchObject({ toSheet: 18, printedSheets: 18 });
    }, 60_000);

    for (const [name, size, px] of [
      ["upright slots (A4)", A4, [210, 297]],
      ["turned slots (A5 on A4+)", { preset: "pc_a5", w: 14.8, h: 21 }, [148, 210]],
    ] as const) {
      it(`${name}: the head of a back is behind the head of its front`, async () => {
        const headed = async (rgb: Rgb) =>
          sharp(await solid(rgb, px[0], px[1])).composite([{ input: await solid([0, 0, 0], px[0], Math.round(px[1] / 4)), left: 0, top: 0 }]).png().toBuffer();
        store.set("f", await headed([200, 60, 60]));
        store.set("b", await headed([60, 60, 200]));
        const line = packLine([{ front: "f", back: "b", copies: 2, group: "" }], size, true, { binding: "spiral", edge: "left" });
        const { layout } = sheetLineGeometry(line);
        const part = await render(line);
        const front = await sampler(part.rasters[0]!);
        const back = await sampler(part.rasters[1]!);
        const slot = layout.placements[0]!;
        const dark = (c: Rgb) => c.every((v) => v < 30);
        // Middles of the four edges of the slot; the paper is turned over on its long edge.
        const spots = [[0.5, 0.1], [0.5, 0.9], [0.1, 0.5], [0.9, 0.5]].map(([u, v]) => [slot.xCm + slot.widthCm * u!, slot.yCm + slot.heightCm * v!] as const);
        const heads = spots.map(([x, y]) => dark(front(x, y)));
        expect(heads.filter(Boolean)).toHaveLength(1);
        expect(spots.map(([x, y]) => dark(back(layout.sheetWidthCm - x, y)))).toEqual(heads);
      }, 60_000);
    }
  });

  it("a PDF with more pages than one is named, never printed as its first page", async () => {
    const doc = await PDFDocument.create();
    for (let i = 0; i < 13; i++) doc.addPage([606.6, 853.2]);
    store.set("f0", Buffer.from(await doc.save()));
    await expect(render(packLine([{ front: "f0", back: null, copies: 1, group: "" }], { preset: "pc_a4", w: 21, h: 29.7 }))).rejects.toMatchObject({
      code: "postcard_pack_file_pages",
      messageRu: expect.stringContaining("«f0.png»"),
    });
  });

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
