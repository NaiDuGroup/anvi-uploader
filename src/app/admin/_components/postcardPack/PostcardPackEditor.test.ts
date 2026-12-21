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
import { cardPackData, cardPackAllFronts, cardPackFromPicks, setCardPackAssembly, setCardPackCopies, type CardPackDraft, type CardPackFile } from "@/lib/postcard/postcardPackDraft";
import { checkCardPackFiles, type PackFileFact } from "@/lib/postcard/postcardPackCheck";
import { PostcardPackEditor, type PostcardPackQuote } from "./PostcardPackEditor";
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
