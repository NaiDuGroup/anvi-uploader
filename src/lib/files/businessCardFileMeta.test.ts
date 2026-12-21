import { describe, expect, it } from "vitest";
import { businessCardFileFrame } from "./businessCardFileFrame";
import { fileMetaWarns, formatFileMeta, wholeSheetFrame, type FileMetaJson, type FileMetaText } from "./fileMetaFormat";
import { ru } from "@/lib/i18n/ru";

const RU: FileMetaText = ru.fileMeta;
const CARD_94x54 = { widthMm: 94, heightMm: 54, trimWidthMm: 90, trimHeightMm: 50 };

function raster(pw: number, ph: number, dpi: number | null, card: FileMetaJson["card"] = CARD_94x54): FileMetaJson {
  const mm = (px: number): number | null => (dpi ? (px / dpi) * 25.4 : null);
  return {
    sizeBytes: 1.2 * 1024 * 1024,
    pixelWidth: pw,
    pixelHeight: ph,
    dpi,
    widthMm: mm(pw),
    heightMm: mm(ph),
    pageCount: null,
    metaStatus: "ok",
    card,
  };
}

function pdf(wMm: number, hMm: number, card: FileMetaJson["card"] = CARD_94x54): FileMetaJson {
  return { sizeBytes: 200 * 1024, pixelWidth: null, pixelHeight: null, dpi: null, widthMm: wMm, heightMm: hMm, pageCount: 1, metaStatus: "ok", card };
}

describe("formatFileMeta — business-card artwork", () => {
  it("measures a square 72 dpi PNG against 94×54 mm and flags the proportions", () => {
    const m = raster(1200, 1200, 72);
    expect(formatFileMeta(m, RU, "ru")).toBe("~324 dpi на 94×54 мм · пропорции не 94×54 · 1,2 МБ");
    expect(fileMetaWarns(m, RU, "ru")).toBe(true);
  });

  it("a 94×54 mm file at 300 dpi reads ~300 dpi with no warning", () => {
    const m = raster(1110, 638, 300);
    expect(formatFileMeta(m, RU, "ru")).toBe("~300 dpi на 94×54 мм · 1,2 МБ");
    expect(fileMetaWarns(m, RU, "ru")).toBe(false);
  });

  it("ignores the dpi written in the file (none here)", () => {
    expect(formatFileMeta(raster(1110, 638, null), RU, "ru")).toBe("~300 dpi на 94×54 мм · 1,2 МБ");
  });

  it("says when the artwork has trim proportions (no bleed)", () => {
    expect(formatFileMeta(raster(1063, 591, 300), RU, "ru")).toBe(
      "~287 dpi на 94×54 мм · пропорции 90×50 — без вылетов · 1,2 МБ",
    );
  });

  it("measures a vertical card against 54×94 mm", () => {
    expect(formatFileMeta(raster(638, 1110, 300), RU, "ru")).toBe("~300 dpi на 54×94 мм · 1,2 МБ");
  });

  it("uses the line's card size (85×55 trim → 89×59)", () => {
    const card = { widthMm: 89, heightMm: 59, trimWidthMm: 85, trimHeightMm: 55 };
    expect(formatFileMeta(raster(1051, 697, 300, card), RU, "ru")).toBe("~300 dpi на 89×59 мм · 1,2 МБ");
  });

  it("PDF: says whether the page is 94×54, 90×50 or neither", () => {
    expect(formatFileMeta(pdf(94, 54), RU, "ru")).toBe("94×54 мм · размер с вылетами · 200 КБ");
    expect(formatFileMeta(pdf(90.1, 50), RU, "ru")).toBe("90,1×50 мм · размер без вылетов · 200 КБ");
    expect(formatFileMeta(pdf(210, 297), RU, "ru")).toBe("210×297 мм · не 94×54 / 90×50 · 200 КБ");
    expect(fileMetaWarns(pdf(94, 54), RU, "ru")).toBe(false);
    expect(fileMetaWarns(pdf(210, 297), RU, "ru")).toBe(true);
  });

  it("still says when the file is gone from storage", () => {
    expect(formatFileMeta({ ...pdf(94, 54), metaStatus: "missing" }, RU, "ru")).toBe("файла уже нет в хранилище");
  });
});

describe("formatFileMeta — whole-sheet postcard", () => {
  const SHEET = wholeSheetFrame({ widthCm: 32, heightCm: 22.5 });

  it("a picture that prints at its real size shows that size and its dpi there (order #12029)", () => {
    expect(formatFileMeta(raster(3508, 2480, 300, SHEET), RU, "ru")).toBe("29,7×21 см · 300 dpi · 1,2 МБ");
    expect(fileMetaWarns(raster(3508, 2480, 300, SHEET), RU, "ru")).toBe(false);
    // A4 pixels without a dpi or with a default one.
    expect(formatFileMeta(raster(2480, 3508, null, SHEET), RU, "ru")).toBe("21×29,7 см · 300 dpi · 1,2 МБ");
    expect(formatFileMeta(raster(1240, 1754, 72, SHEET), RU, "ru")).toBe("21×29,7 см · 150 dpi · 1,2 МБ");
    expect(fileMetaWarns(raster(1240, 1754, 72, SHEET), RU, "ru")).toBe(true);
  });

  it("a PDF that prints at its real size shows that size, without a warning", () => {
    expect(formatFileMeta(pdf(297, 210, SHEET), RU, "ru")).toBe("29,7×21 см · 200 КБ");
    expect(formatFileMeta(pdf(210, 297, SHEET), RU, "ru")).toBe("21×29,7 см · 200 КБ");
    expect(formatFileMeta(pdf(320, 225, SHEET), RU, "ru")).toBe("32×22,5 см · 200 КБ");
    expect(fileMetaWarns(pdf(297, 210, SHEET), RU, "ru")).toBe(false);
  });

  it("any other picture or PDF is measured against the sheet as before", () => {
    expect(formatFileMeta(raster(3508, 2480, 300, { ...SHEET, wholeSheet: undefined }), RU, "ru")).toBe("~278 dpi на 320×225 мм · 1,2 МБ");
    expect(formatFileMeta(raster(4000, 2813, 72, SHEET), RU, "ru")).toBe("~318 dpi на 320×225 мм · 1,2 МБ");
    expect(formatFileMeta(pdf(210, 148, SHEET), RU, "ru")).toBe("210×148 мм · не 320×225 / 320×225 · 200 КБ");
    expect(fileMetaWarns(pdf(210, 148, SHEET), RU, "ru")).toBe(true);
    // Not «Лист целиком»: an A4 page is still the wrong size.
    expect(fileMetaWarns(pdf(297, 210, { ...SHEET, wholeSheet: undefined }), RU, "ru")).toBe(true);
  });

  it("the frame comes from the line: only «Лист целиком»", () => {
    const line = { quantity: 1, cardsPerSheet: 1, sheetsUsed: 1, cardWidthCm: 22.5, cardHeightCm: 32, cardTrimWidthCm: 22.5, cardTrimHeightCm: 32, bleedCm: 0, paperSnapshot: {}, layout: {} };
    expect(businessCardFileFrame("business_card_front", { ...line, postcard: { wholeSheet: true } })).toEqual(wholeSheetFrame({ widthCm: 22.5, heightCm: 32 }));
    expect(businessCardFileFrame("business_card_front", { ...line, postcard: { wholeSheet: false } })?.wholeSheet).toBeUndefined();
  });
});

describe("formatFileMeta — other files unchanged", () => {
  it("keeps the dpi-based line when there is no card", () => {
    const m = raster(1200, 1200, 72, null);
    expect(formatFileMeta(m, RU, "ru")).toBe("42,3×42,3 см · 72 dpi · 1,2 МБ");
    expect(fileMetaWarns(m, RU, "ru")).toBe(false);
    expect(formatFileMeta({ ...m, card: undefined }, RU, "ru")).toBe("42,3×42,3 см · 72 dpi · 1,2 МБ");
    expect(fileMetaWarns(raster(1200, 1200, null, null), RU, "ru")).toBe(true);
  });
});

describe("businessCardFileFrame", () => {
  it("is null for files that are not business-card artwork", () => {
    expect(businessCardFileFrame(null, null)).toBeNull();
    expect(businessCardFileFrame("large_format", { cardWidthCm: 9.4 })).toBeNull();
  });

  it("defaults to 94×54 mm with a 90×50 trim", () => {
    expect(businessCardFileFrame("business_card_back", null)).toEqual(CARD_94x54);
  });

  it("takes the card size from the line", () => {
    const line = {
      quantity: 100,
      cardsPerSheet: 21,
      sheetsUsed: 5,
      cardWidthCm: 8.9,
      cardHeightCm: 5.9,
      cardTrimWidthCm: 8.5,
      cardTrimHeightCm: 5.5,
      paperSnapshot: {},
      layout: {},
    };
    expect(businessCardFileFrame("business_card_front", line)).toEqual({
      widthMm: 89,
      heightMm: 59,
      trimWidthMm: 85,
      trimHeightMm: 55,
    });
  });
});

describe("sticker pack of mixed sizes: each design measured against its own size", () => {
  const line = {
    quantity: 74,
    cardsPerSheet: 10,
    sheetsUsed: 8,
    cardWidthCm: 10,
    cardHeightCm: 9,
    cardTrimWidthCm: 10,
    cardTrimHeightCm: 9,
    bleedCm: 0,
    paperSnapshot: { id: "p" },
    layout: {},
    stickerSheet: { shape: "rect", widthMm: 100, heightMm: 90, mixedSizes: true },
  };
  it("a 7×11 design of the pack is checked as 70×110, not the line's 100×90; a one-size line keeps the line's", () => {
    expect(businessCardFileFrame("business_card_front", line, { stickerWidthMm: 70, stickerHeightMm: 110 })).toEqual({
      widthMm: 70,
      heightMm: 110,
      trimWidthMm: 70,
      trimHeightMm: 110,
    });
    expect(businessCardFileFrame("business_card_front", line, { stickerWidthMm: null, stickerHeightMm: null })).toMatchObject({ widthMm: 100, heightMm: 90 });
    const plain = { ...line, stickerSheet: { shape: "rect", widthMm: 100, heightMm: 90 } };
    expect(businessCardFileFrame("business_card_front", plain, { stickerWidthMm: 70, stickerHeightMm: 110 })).toMatchObject({ widthMm: 100, heightMm: 90 });
    const text = formatFileMeta(raster(840, 1320, 300, businessCardFileFrame("business_card_front", line, { stickerWidthMm: 70, stickerHeightMm: 110 })), RU, "ru");
    expect(text).not.toMatch(/пропорции не/);
  });
});
