import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { en } from "@/lib/i18n/en";
import { ro } from "@/lib/i18n/ro";
import { ru } from "@/lib/i18n/ru";
import type { TranslationDictionary } from "@/lib/i18n/types";
import type { FileMetaJson } from "@/lib/files/fileMetaFormat";
import { quotePostcardPack } from "@/lib/postcard/postcard";
import { computePostcardLayout } from "@/lib/postcard/postcard";
import { cardPackData, cardPackAllFronts, cardPackFromPicks, setCardPackAssembly, setCardPackCopies, presetCardPackForInlay, type CardPackDraft, type CardPackFile } from "@/lib/postcard/postcardPackDraft";
import { checkCardPackFiles, type PackFileFact } from "@/lib/postcard/postcardPackCheck";
import { PostcardPackEditor, type PostcardPackQuote } from "./PostcardPackEditor";
import { PackCardPicture, packCardUpsideDown, type PackCardLaying } from "./PackCardPicture";
import { spiralLine } from "./PostcardPackSheetPreview";

const TRIM = { trimWidthCm: 5.5, trimHeightCm: 8 };

function packOf(archive: string, paths: string[]): CardPackDraft {
  return cardPackFromPicks(
    paths.map((path) => ({ file: new File(["x"], path.split("/").pop()!, { type: "image/jpeg" }), path, archive })),
  ).draft;
}

function quote(draft: CardPackDraft, separateSets: boolean): PostcardPackQuote {
  const q = quotePostcardPack({
    paperSnapshot: { id: "p", name: "300", sheetWidthCm: 22.5, sheetHeightCm: 32, costPerSheet: 1, retailPricePerSheet: 12, dealerPricePerSheet: 5 },
    avgPaperCostPerSheet: null,
    presetId: "custom",
    ...TRIM,
    options: { purpose: "card", format: "A4+", wholeSheet: false, lamination: "none", creaseLines: 0, roundedCorners: false, figuredCut: false },
    customerType: "retail",
    pack: { ...cardPackData(draft), separateSets },
  });
  if (!q.ok) throw new Error(q.code);
  const { format } = q.data.postcard!;
  return {
    format,
    layout: computePostcardLayout({ format, ...TRIM, wholeSheet: false, figuredCut: false }),
    sheets: q.sheets,
    sheetsUsed: q.sheetsUsed,
    totalMdl: q.totalMdl,
  };
}

const picture = (pixelWidth: number, pixelHeight: number): PackFileFact => ({
  meta: { sizeBytes: 1, pixelWidth, pixelHeight, dpi: null, widthMm: null, heightMm: null, pageCount: null, metaStatus: "ok" } satisfies FileMetaJson,
  broken: false,
});
const good = picture(697, 992);

function html(
  draft: CardPackDraft,
  t: TranslationDictionary = ru,
  priced = true,
  factOf: (f: CardPackFile) => PackFileFact | undefined = () => good,
): string {
  const quotes = priced ? { separate: quote(draft, true), mixed: quote(draft, false) } : null;
  return renderToStaticMarkup(
    createElement(PostcardPackEditor, {
      draft,
      onChange: () => {},
      trim: priced ? TRIM : null,
      quotes,
      shownTotalMdl: quotes ? quotes[draft.separateSets ? "separate" : "mixed"].totalMdl : null,
      manualPrice: false,
      paperGsmMissing: null,
      check: checkCardPackFiles(draft, priced ? { widthCm: TRIM.trimWidthCm, heightCm: TRIM.trimHeightCm } : null, factOf),
      factOf,
      t,
    }),
  );
}

const model = () =>
  packOf(
    "5,5x8cm, 300g mat, 4 seturi de fiecare mapa, pe ambele parti.7z",
    ["001", "002", "003", "004"].flatMap((n) =>
      ["0 BACK la toate.jpg", ...Array.from({ length: 8 }, (_, i) => `${i + 1}.jpg`)].map((f) => `5,5x8cm, 300g mat, 4 seturi ${n}/${f}`),
    ),
  );

describe("PostcardPackEditor", () => {
  it("#11956: the summary, what the names said, both ways of sharing the sheets", () => {
    const out = html(model());
    expect(out).toContain("32 макета · 4 набора · 128 шт · 16 листов A4+ · 255 ");
    expect(out).toContain("5,5×8 см · 300 г · две стороны");
    expect(out).toContain("Каждый набор отдельно: 16 листов A4+ · 255");
    expect(out).toContain("Вперемешку: 6 листов A3+ · 200");
    expect(out).toContain("Обороты взяты из названий (32 макета) — проверьте");
    expect(out).not.toContain("card-pack-bad-files");
    expect(out).toContain("Лист 1 из ");
    // 24 of the 32 designs, the rest behind the button.
    expect(out).toContain("Показать все (32)");
    expect(out.match(/Убрать макет/g)).toHaveLength(24);
    for (const n of ["001", "002", "003", "004"]) expect(out).toContain(`>Набор ${n}<`);
  });

  it("#12560: one front, many backs — every back a card, nothing left out", () => {
    const names = ["fata .jpg", "Back.jpg", ...Array.from({ length: 29 }, (_, i) => `Back (${i + 2}).jpg`)];
    const out = html(packOf("carduri_pe_ambele_parti_5,5x8_cm_300_gr.rar", names));
    expect(out).toContain("30 макетов · 30 шт · ");
    expect(out).toContain("Лицо одно на всех, оборотов 30: каждый оборот — отдельная карточка");
    expect(out).toContain("Количество в названиях не найдено или неясно (30 макетов)");
    expect(out).not.toContain("card-pack-unused");
    expect(out).not.toContain("не попадёт");
  });

  it("most files left out: a red box with the ways to settle it", () => {
    const names = ["1.jpg", "2.jpg", ...Array.from({ length: 9 }, (_, i) => `back ${i + 11}.jpg`)];
    for (const [t, text] of [[ru, "9 из 11 файлов не попадут в заказ"], [ro, "9 din 11 fișiere nu intră în comandă"], [en, "9 of 11 files will not be in the order"]] as const) {
      const out = html(packOf("5,5x8cm.zip", names), t);
      expect(out).toContain("card-pack-unused");
      expect(out).toContain(text);
    }
    expect(html(model())).not.toContain("card-pack-unused");
  });

  it("no checkbox for one set; two sides without backs offer the split", () => {
    const out = html(packOf("9x5cm, pe ambele parti - 10 buc.7z", ["001.jpg", "002.jpg"]));
    expect(out).not.toContain("card-pack-mix");
    expect(out).toContain("card-pack-split");
    expect(out).toContain("проверьте количество");
  });

  it("without a size it asks for one instead of a price", () => {
    const out = html(packOf("comanda.zip", ["1.jpg", "2.jpg"]), ru, false);
    expect(out).toContain("2 макета · 2 шт · укажите размер");
    expect(out).toContain("Размера в названиях нет");
    expect(out).not.toContain("card-pack-preview");
  });

  it("lists every file the server would refuse, with the reason, and offers to remove them", () => {
    const d = model();
    const bad = new Map<string, PackFileFact>([
      ["1.jpg", picture(1000, 1000)],
      ["2.jpg", picture(349, 496)],
      ["3.jpg", { meta: null, broken: true }],
    ]);
    const out = html(d, ru, true, (f) => bad.get(f.name) ?? good);
    expect(out).toContain("12 файлов не подходят");
    expect(out).toContain("другие пропорции: нужно 5,5×8 см, с вылетами 5,9×8,4");
    expect(out).toContain("мало для печати: на 5,5×8 см выходит 149 dpi, нужно 300");
    expect(out).toContain("не открывается: повреждён или это не картинка");
    expect(out).toContain("Убрать эти файлы (12)");
    expect(out).toContain("Показать все (12)");
    const none = html(d, ru, true, () => picture(1000, 1000));
    expect(none).toContain("Не подходит ни один файл");
    expect(none).not.toContain("card-pack-remove-bad");
    expect(html(d, ru, true, (f) => (f.name === "1.jpg" ? undefined : good))).toContain("проверяем файлы: 32 из 36");
  });

  it("offers the backs back after «все файлы — лица»; a chosen paper is not questioned", () => {
    expect(html(model())).not.toContain("Вернуть обороты");
    expect(html(cardPackAllFronts(model()))).toContain("Вернуть обороты");
    const d = packOf("9x5cm.zip", ["1.jpg"]);
    expect(html(d)).toContain("Плотности бумаги в названиях нет");
    expect(html({ ...d, paperChosen: true })).not.toContain("Плотности бумаги");
  });

  it("speaks Romanian and English", () => {
    expect(html(model(), ro)).toContain("32 de machete · 4 seturi · 128 buc. · 16 coli A4+");
    expect(html(model(), en)).toContain("32 designs · 4 sets · 128 pcs · 16 A4+ sheets");
  });

  it("a calendar: one number, page numbers, no pooling, the strip of the spiral", () => {
    const d = setCardPackAssembly(packOf("5,5x8cm, 300g.zip", ["1.jpg", "2.jpg", "3.jpg"]), { binding: "spiral", edge: "top" });
    const out = html(setCardPackCopies(d, "all", 7));
    expect(out).toContain("Календарь: 7 шт × 3 листа, пружина сверху · 1 лист A3+ · 220 ");
    expect(out).toContain("Сколько календарей");
    expect(out).toContain("сюда попадёт пружина");
    expect(out).toContain("card-pack-spiral-zone");
    expect(out).not.toContain("Шт каждого макета");
    expect(out).not.toContain("card-pack-mix");
    expect(html(d)).toContain("Проверьте, сколько календарей");
    expect(html(setCardPackAssembly(d, { binding: "none", edge: "left" }))).not.toContain("card-pack-spiral-zone");
    const loose = html(packOf("5,5x8cm, 300g.zip", ["1.jpg", "2.jpg"]));
    expect(loose).toContain("Собрать в календарь / блок");
    expect(loose).toContain("Шт каждого макета");
  });

  it("a PDF whose pages were not taken apart blocks, also one already on the order", () => {
    const d = packOf("5,5x8cm, 300g.zip", ["1.jpg", "2.jpg"]);
    const many: PackFileFact = { meta: { ...good.meta!, pixelWidth: null, pixelHeight: null, widthMm: 55, heightMm: 80, pageCount: 13 }, broken: false };
    expect(html(d, ru, true, (f) => (f.name === "1.jpg" ? many : good))).toContain("в PDF 13 страниц, а нужна одна");
    const stored = { ...d, files: d.files.map((f) => ({ ...f, file: undefined, existing: { id: f.key, fileName: f.name, fileUrl: f.key } })) };
    expect(checkCardPackFiles(stored, { widthCm: 5.5, heightCm: 8 }, () => many, { widthCm: 5.5, heightCm: 8 }).problems.map((p) => p.kind)).toEqual(["pages", "pages"]);
  });

  it("the strip of the spiral lies on the edge of the page as it is read, upright or turned in its slot", () => {
    const slot = { xCm: 1, yCm: 2, widthCm: 10, heightCm: 20 };
    expect(spiralLine(slot, "top", false)).toMatchObject({ y1: 3.2, y2: 3.2 });
    expect(spiralLine(slot, "left", false)).toMatchObject({ x1: 2.2, x2: 2.2 });
    // A quarter turn counter-clockwise: the head of the page is on the left, its left side at the bottom.
    expect(spiralLine(slot, "top", true)).toMatchObject({ x1: 2.2, x2: 2.2 });
    expect(spiralLine(slot, "left", true)).toMatchObject({ y1: 20.8, y2: 20.8 });
  });
});

describe("«Точный размер» and the back direction in the editor", () => {
  const covers = (paths: string[]) => packOf("Covers 5,5x8cm.rar", paths);

  it("the box is always there and off; the back direction only for loose cards with backs", () => {
    const one = html(covers(["1.jpg", "2.jpg"]));
    expect(one).toContain("card-pack-exact-size");
    expect(one).toMatch(/data-testid="card-pack-exact-size"(?![^>]*checked)/);
    expect(one).not.toContain("card-pack-back-turn");
    const two = covers(["1.jpg", "1 inaly.jpg"]);
    expect(html(two)).toContain("card-pack-back-turn");
    expect(html(two)).toContain("Обороты взяты из названий (1 макет) — проверьте");
    expect(html(setCardPackAssembly(two, { binding: "spiral", edge: "top" }))).not.toContain("card-pack-back-turn");
  });

  it("says what was switched on for a CD inlay and why, and which sizes the archive was split into", () => {
    const d = presetCardPackForInlay(covers(["1.jpg", "1 inaly.jpg"]));
    d.names!.splitSizes = [{ presetId: "custom", widthCm: 24, heightCm: 12 }, { presetId: "custom", widthCm: 5.5, heightCm: 8 }];
    const out = html(d);
    expect(out).toContain("В архиве есть вкладыш CD (inlay) вместе с лицом");
    expect(out).toContain("«Точный размер, не ужимать» и оборот «Головой вверх, как книга»");
    expect(out).toContain("В архиве разные размеры (24×12, 5,5×8 см)");
    // Switched off by the manager: no longer claimed.
    expect(html({ ...d, exactSize: undefined, headUpBacks: undefined })).not.toContain("вкладыш CD");
    for (const t of [ro, en]) expect(html(d, t)).toContain("inlay");
  });

  it("the preview lays the file where the print lays it, and turns the back as it prints", () => {
    const laying: PackCardLaying = { trim: { widthCm: 15.1, heightCm: 11.8 }, bleedCm: 0.2, exactSize: true, headUpBacks: false, assembled: false };
    const slot = { xCm: 1, yCm: 2, widthCm: 15.5, heightCm: 12.2, rotated: false };
    const draw = (l: PackCardLaying, isBack = false, width = 1783, height = 1394) =>
      renderToStaticMarkup(createElement(PackCardPicture, { picture: { url: "x", width, height }, slot, laying: l, sizeMm: null, isBack }));
    const middle = (out: string) => /<svg x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)" viewBox="0 0 1783 1394"/.exec(out)!.slice(1).map((n) => Math.round(Number(n) * 100) / 100);
    expect(middle(draw(laying))).toEqual([0.2, 0.2, 15.1, 11.8]);
    const [left, , width] = middle(draw({ ...laying, exactSize: false }));
    expect(left).toBeGreaterThanOrEqual(0.4);
    expect(width).toBeLessThanOrEqual(14.71);
    // With its bleed drawn: the whole slot, as one picture.
    expect(draw(laying, false, 1831, 1442)).not.toContain("<svg");
    expect(draw(laying)).not.toContain("rotate(180");
    expect(draw(laying, true)).toContain("rotate(180");
    expect(draw({ ...laying, headUpBacks: true }, true)).not.toContain("rotate(180");
    // Behind a turned card the back is head to head anyway: both ways print the same.
    expect([true, false].map((headUpBacks) => packCardUpsideDown({ ...laying, headUpBacks }, true, true))).toEqual([true, true]);
    expect(packCardUpsideDown({ ...laying, assembled: true }, true, false)).toBe(false);
  });
});
