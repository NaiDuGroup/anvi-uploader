import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { en } from "@/lib/i18n/en";
import { ro } from "@/lib/i18n/ro";
import { ru } from "@/lib/i18n/ru";
import type { TranslationDictionary } from "@/lib/i18n/types";
import { quotePostcardPack } from "@/lib/postcard/postcard";
import { computePostcardLayout } from "@/lib/postcard/postcard";
import { cardPackData, cardPackFromPicks, type CardPackDraft } from "@/lib/postcard/postcardPackDraft";
import { PostcardPackEditor, type PostcardPackQuote } from "./PostcardPackEditor";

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
  return { sheets: q.sheets, sheetsUsed: q.sheetsUsed, totalMdl: q.totalMdl };
}

function html(draft: CardPackDraft, t: TranslationDictionary = ru, priced = true): string {
  const quotes = priced ? { separate: quote(draft, true), mixed: quote(draft, false) } : null;
  return renderToStaticMarkup(
    createElement(PostcardPackEditor, {
      draft,
      onChange: () => {},
      trim: priced ? TRIM : null,
      format: "A4+",
      layout: priced ? computePostcardLayout({ format: "A4+", ...TRIM, wholeSheet: false, figuredCut: false }) : null,
      quotes,
      shownTotalMdl: quotes ? quotes[draft.separateSets ? "separate" : "mixed"].totalMdl : null,
      manualPrice: false,
      paperGsmMissing: null,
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
    expect(out).toContain("32 макета · 4 набора · 128 шт · 16 листов A4+ · 384 ");
    expect(out).toContain("5,5×8 см · 300 г · две стороны");
    expect(out).toContain("Каждый набор отдельно: 16 листов A4+ · 384");
    expect(out).toContain("Вперемешку: 13 листов A4+ · 312");
    expect(out).toContain("Проверьте: оборот — у 32 макетов");
    expect(out).toContain("Лист 1 из ");
    // 24 of the 32 designs, the rest behind the button.
    expect(out).toContain("Показать все (32)");
    expect(out.match(/Убрать макет/g)).toHaveLength(24);
  });

  it("no checkbox for one set; two sides without backs offer the split", () => {
    const out = html(packOf("9x5cm, pe ambele parti - 10 buc.7z", ["001.jpg", "002.jpg"]));
    expect(out).not.toContain("card-pack-mix");
    expect(out).toContain("card-pack-split");
    expect(out).toContain("проверьте количество");
  });

  it("without a size it asks for one instead of a price", () => {
    const out = html(packOf("comanda.zip", ["1.jpg", "2.jpg"]), ru, false);
    expect(out).toContain("2 макета · 2 шт · укажите размер и бумагу");
    expect(out).toContain("Размера в названиях нет");
    expect(out).not.toContain("card-pack-preview");
  });

  it("speaks Romanian and English", () => {
    expect(html(model(), ro)).toContain("32 de machete · 4 seturi · 128 buc. · 16 coli A4+");
    expect(html(model(), en)).toContain("32 designs · 4 sets · 128 pcs · 16 A4+ sheets");
  });
});
