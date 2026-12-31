import { describe, expect, it } from "vitest";
import { paperFormatLabelRu, paperLineLabelRu, shopPaperProductNameRu } from "./paperLineLabel";

describe("paperFormatLabelRu", () => {
  it("keeps standard formats and «mixed»", () => {
    expect(paperFormatLabelRu("A4")).toBe("A4");
    expect(paperFormatLabelRu("mixed")).toBe("mixed");
  });
  it("turns a stored custom size into human text with a decimal comma", () => {
    expect(paperFormatLabelRu("other:21x14.8")).toBe("21×14,8 см");
    expect(paperFormatLabelRu("other:10x15")).toBe("10×15 см");
  });
});

describe("paperLineLabelRu", () => {
  const calendar = { kind: "sheetShop", title: "Calendar de birou", quote: { kind: "sheetShop", product: "calendarDesk" } };
  it("prefers the storefront product name", () => {
    expect(shopPaperProductNameRu(calendar)).toBe("Календарь настольный на пружине");
    expect(paperLineLabelRu("other:21x14.8", calendar)).toBe("Календарь настольный на пружине · 21×14,8 см");
  });
  it("photo magnets are named; a mixed line says which photos are magnets", () => {
    const line = (items: object[]) => ({ kind: "print", quote: { kind: "print", mode: "photo", items } });
    const magnet = { size: "10x15", finish: "matte", copies: 3, magnet: true };
    const photo = { size: "10x15", finish: "glossy", copies: 2 };
    expect(paperLineLabelRu("other:10x15", line([magnet]))).toBe("Фотомагниты · 10×15 см · мат");
    expect(paperLineLabelRu("other:10x15", line([{ ...magnet, finish: "glossy" }]))).toBe("Фотомагниты · 10×15 см · глянец");
    expect(paperLineLabelRu("other:10x15", line([magnet, { ...magnet, finish: "glossy" }]))).toBe("Фотомагниты: 6 шт. (10×15 мат ×3, 10×15 ×3)");
    expect(paperLineLabelRu("other:10x15", line([photo, magnet]))).toBe("10×15 см + Фотомагниты: 3 шт. (10×15 мат ×3)");
    expect(paperLineLabelRu("other:10x15", line([photo]))).toBe("10×15 см");
    // Several sizes on the line: the whole list, not «mixed».
    const polaroid = { size: "polaroid", finish: "glossy", copies: 2, magnet: true };
    expect(paperLineLabelRu("mixed", line([magnet, polaroid]))).toBe("Фотомагниты: 5 шт. (10×15 мат ×3, Polaroid 7,5×10 ×2)");
    expect(paperLineLabelRu("mixed", line([photo, polaroid]))).toBe("Фотопечать: 2 фото (10×15 ×2) + Фотомагниты: 2 шт. (Polaroid 7,5×10 ×2)");
    expect(paperLineLabelRu("mixed", line([photo]))).toBe("mixed");
  });
  it("studio lines, other kinds and unknown products: the format alone", () => {
    expect(paperLineLabelRu("other:21x14.8")).toBe("21×14,8 см");
    expect(paperLineLabelRu("A4", { kind: "print", quote: { kind: "print" } })).toBe("A4");
    expect(paperLineLabelRu("A4", { kind: "sheetShop", quote: { product: "nope" } })).toBe("A4");
    expect(shopPaperProductNameRu(null)).toBeNull();
  });
});
