import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ro } from "@/lib/i18n/ro";
import { ru } from "@/lib/i18n/ru";
import type { AdminSheetPaperJson } from "@/lib/businessCard/toAdminSheetPaperJson";
import { buildPostcardLineData, computePostcardLayout, POSTCARD_DEFAULTS } from "@/lib/postcard/postcard";
import { defaultPostcardDraft, type PostcardDraft } from "@/lib/postcard/postcardDraft";
import { PostcardFinishingFields } from "./PostcardRowFields";

const paper = {
  id: "p", name: "A4+ 105gr", gsm: 105, sheetWidthCm: 22.5, sheetHeightCm: 32, costPerSheet: 1, retailPricePerSheet: 10, dealerPricePerSheet: 7,
  retailPriceTwoSidesPerSheet: null, dealerPriceTwoSidesPerSheet: null, stockSheets: 500, avgPurchaseCostPerSheet: 1, a3Native: false,
} as AdminSheetPaperJson;

/** The dealer's 8 × 13, 200 pcs, two sides on 105 g: 20 sheets A3+, 360. */
function form(o: { dealerView: boolean; draft?: Partial<PostcardDraft>; t?: typeof ru; manual?: number; retail?: boolean }): string {
  const draft = { ...defaultPostcardDraft(), ...o.draft };
  const built = buildPostcardLineData({
    paperSnapshot: { ...paper, gsm: 105 },
    avgPaperCostPerSheet: 1,
    presetId: "custom",
    trimWidthCm: 8,
    trimHeightCm: 13,
    sides: "two",
    quantity: 200,
    options: draft,
    customerType: o.retail ? "retail" : "dealer",
  });
  if (!built.ok) throw new Error(built.code);
  const { format } = built.data.postcard!;
  return renderToStaticMarkup(
    createElement(PostcardFinishingFields, {
      draft,
      format,
      layout: computePostcardLayout({ format, trimWidthCm: 8, trimHeightCm: 13, wholeSheet: draft.wholeSheet, figuredCut: false }),
      pricing: built.data,
      paper,
      settings: POSTCARD_DEFAULTS,
      onChange: () => {},
      t: o.t ?? ru,
      dealerView: o.dealerView,
      manualTotalMdl: o.manual ?? null,
    }),
  ).replace(/<!-- -->/g, "").replace(/ | /g, " ");
}

describe("price of a postcard row", () => {
  it("staff: the total, a piece, one plain line and the stock", () => {
    const out = form({ dealerView: false });
    expect(out).toContain("Итого позиция: 360 ");
    expect(out).toContain("1,80 за шт.");
    expect(out).toContain("20 листов A3+ · печать 350 · резка 8,4");
    expect(out).toContain("Бумага: нужно 40, на складе 500 A4+");
    expect(out).toContain("<svg");
    expect(out).not.toMatch(/прох|минимума/i);
    expect(form({ dealerView: false, t: ro })).toContain("20 foi A3+ · tipar 350 · tăiere 8,4");
  });

  it("dealers: the total and a piece only", () => {
    const out = form({ dealerView: true });
    expect(out).toContain("Итого позиция: 360 ");
    expect(out).toContain("1,80 за шт.");
    expect(out).not.toMatch(/A3\+|A4\+|резка|печать 350|складе|<svg viewBox/);
    expect(out).not.toContain("sheet-price-parts");
  });

  it("a price typed by hand: that total, the calculated one for reference", () => {
    const out = form({ dealerView: false, manual: 300 });
    expect(out).toContain("Итого позиция: 300 ");
    expect(out).toContain(ru.admin.sheetManualPriceNote(360));
    expect(out).not.toContain("резка 8,4");
  });
});

describe("an invitation (owner 2026-12-21: «Исключения из формулы»)", () => {
  it("staff: the price per piece and a plain note instead of print and cutting", () => {
    // 200 invitations 8 × 13, two sides, retail: 200 × 25.
    const out = form({ dealerView: false, retail: true, draft: { purpose: "invitation" } });
    expect(out).toMatch(/Итого позиция: 5[\s\u00a0\u202f]000 /);
    expect(out).toContain("Цена по исключению: 25 лей / шт.");
    expect(out).toContain("Цена по исключению из формулы");
    expect(out).not.toMatch(/печать|резка/);
  });

  it("dealers: the total and a piece, no note (dealers without a dealer price keep the formula)", () => {
    const out = form({ dealerView: true, draft: { purpose: "invitation" } });
    expect(out).toContain("Итого позиция: 360 ");
    expect(out).not.toContain("исключени");
  });
});

describe("«Доп. работы»", () => {
  it("folded by default: no sheet to choose, lamination stays in sight", () => {
    const out = form({ dealerView: false });
    expect(out).toContain('aria-expanded="false"');
    expect(out).toContain("Доп. работы");
    expect(out).toContain(ru.admin.postcard.laminationMatte);
    expect(out).not.toContain(ru.admin.postcard.creaseLabel);
    expect(out).not.toContain(ru.admin.postcard.wholeSheet);
    expect(out).not.toContain("A3+ 320×450");
  });

  it("open when one of them is set; the sheet is asked for a whole sheet only", () => {
    const corners = form({ dealerView: true, draft: { roundedCorners: true } });
    expect(corners).toContain('aria-expanded="true"');
    expect(corners).toContain(ru.admin.postcard.creaseLabel);
    expect(corners).not.toContain("A3+ 320×450");
    const whole = form({ dealerView: true, draft: { wholeSheet: true, format: "A3+" } });
    expect(whole).toContain("A4+ 225×320");
    expect(whole).toContain("A3+ 320×450");
    expect(whole).not.toContain("за шт.");
  });
});
