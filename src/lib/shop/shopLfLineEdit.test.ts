import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { computeLfFinishing, type LfFinishingInput } from "@/lib/largeFormat/lfFinishing";
import { LF_KITS } from "@/lib/largeFormat/lfKits";
import type { LargeFormatLineData } from "@/lib/largeFormat/types";
import { isShopLfQuote, shopLfStaffSummaryRu, type ShopLfQuote } from "@/lib/storefront/largeFormat";
import { buildShopOrderView } from "./orderView";
import { shopLineDescriber } from "./orders";
import { buildRepeatLines } from "./account/accountRules";
import { shopLfQuoteAfterEdit, shopNotesAfterLfEdit } from "./shopLfLineEdit";
import { shopLineDataAfterEdit } from "./shopOrderEdit";

const FULL: LfFinishingInput = { hem: true, pockets: ["top"], eyelets: { mode: "count", count: 18 } };
const QUOTE: ShopLfQuote = { kind: "largeFormat", product: "banner", material: "banner", widthCm: 200, heightCm: 100, quantity: 2, finishing: FULL };
const DATA = { kind: "largeFormat", title: "Banner", optionsText: "200×100 cm · old", quantity: 2, unitPrice: 743, total: 1486, quote: QUOTE };

function saved(p: { finishing?: LfFinishingInput | null; name?: string; w?: number; h?: number; q?: number } = {}): LargeFormatLineData {
  const { finishing = FULL, name = "BANNER MATT 1.37*50m", w = 200, h = 100, q = 2 } = p;
  return {
    materialSnapshot: { name },
    printWidthCm: w,
    printHeightCm: h,
    quantity: q,
    ...(finishing ? { finishing: computeLfFinishing(finishing, w, h, q) } : {}),
  } as unknown as LargeFormatLineData;
}

const describeRo = shopLineDescriber({ variants: {}, garments: {}, prints: {} }, "ro");
const viewLine = (data: unknown) =>
  buildShopOrderView(
    { orderLines: [{ shopLineData: data }], createdAt: new Date(), price: 0, status: "NEW", paymentStatus: "pending" } as unknown as Parameters<typeof buildShopOrderView>[0],
    describeRo,
  ).lines[0]!;
const repeat = (data: unknown) => buildRepeatLines([{ shopLineData: data, files: [] }], () => ({ slug: "banner", image: null }));

describe("shopLfQuoteAfterEdit", () => {
  it("is the same quote while nothing changed (key order and empty finishing do not count)", () => {
    expect(shopLfQuoteAfterEdit(QUOTE, saved())).toBe(QUOTE);
    const plain = { ...QUOTE, finishing: {} };
    expect(shopLfQuoteAfterEdit(plain, saved({ finishing: null }))).toBe(plain);
    expect(shopLfQuoteAfterEdit({ kind: "mug" }, saved())).toBeNull();
  });

  it("follows finishing, size, pieces and material", () => {
    const { finishing: _f, ...bare } = QUOTE;
    void _f;
    expect(shopLfQuoteAfterEdit(QUOTE, saved({ finishing: null }))).toEqual(bare);
    expect(shopLfQuoteAfterEdit(QUOTE, saved({ w: 150, q: 3 }))).toEqual({ ...QUOTE, widthCm: 150, quantity: 3 });
    expect(shopLfQuoteAfterEdit(QUOTE, saved({ finishing: null, name: "ORACAL MATT 1.27*50m" }))).toEqual({
      ...bare,
      product: "autocolant",
      material: "oracal_matt",
    });
  });

  it("keeps a picked price-list size, and becomes a stand set", () => {
    const canvas = { kind: "largeFormat", product: "canvas", material: "canvas", widthCm: 50, heightCm: 70, quantity: 1, preset: true } as const;
    expect(shopLfQuoteAfterEdit(canvas, saved({ finishing: null, name: "Panza din bumbac 1.07*20m", w: 50, h: 70, q: 1 }))).toBe(canvas);
    const kit = LF_KITS.xbanner_80x180;
    const line = { ...saved({ finishing: null, w: 80, h: 180, q: 1 }), kit: { ...kit, unitPriceMdl: kit.priceMdl, printFormulaSellMdl: 0 } };
    expect(shopLfQuoteAfterEdit(QUOTE, line)).toEqual({ kind: "largeFormat", product: "xbanner", kit: "xbanner_80x180", quantity: 1 });
  });
});

describe("the buyer's line after a finishing edit", () => {
  it("«Без люверсов»: title, options, quote and the reorder follow", () => {
    const next = shopLineDataAfterEdit(DATA, { quantity: 2, total: 1140, lf: saved({ finishing: null }) }, "ro")!;
    expect(next).toMatchObject({ title: "Banner", optionsText: "200×100 cm", quantity: 2, total: 1140, unitPrice: 570, staffEdited: true });
    expect(viewLine(next)).toEqual({ title: "Banner", optionsText: "200×100 cm", quantity: 2, total: 1140 });
    expect(repeat(next).lines[0]!.quote).toEqual(next.quote);
    expect(next.quote).not.toHaveProperty("finishing");
  });

  it("also at the same price, or without one; an untouched line is left alone", () => {
    const corners: LfFinishingInput = { eyelets: { mode: "corners" } };
    for (const total of [1486, null]) {
      const next = shopLineDataAfterEdit(DATA, { quantity: 2, total, lf: saved({ finishing: corners }) }, "ru")!;
      expect(next).toMatchObject({ total: 1486, unitPrice: 743, quote: { finishing: corners } });
      expect(next.optionsText).toContain("200×100 см");
    }
    expect(shopLineDataAfterEdit(DATA, { quantity: 2, total: 1486, lf: saved() }, "ro")).toBeNull();
  });

  it("an exact number of eyelets reads on the order page and is ordered again", () => {
    const count: LfFinishingInput = { eyelets: { mode: "count", count: 7 } };
    const next = shopLineDataAfterEdit(DATA, { quantity: 2, total: 1189, lf: saved({ finishing: count }) }, "ro")!;
    expect(isShopLfQuote(next.quote)).toBe(true);
    expect(viewLine(next).optionsText).toMatch(/7/);
    expect(repeat(next).lines[0]!.quote).toMatchObject({ finishing: count });
  });

  it("a line the shop does not sell: the page shows the stored text, the reorder skips it", () => {
    const next = shopLineDataAfterEdit(DATA, { quantity: 2, total: 5000, lf: saved({ finishing: null, w: 700 }) }, "ro")!;
    expect(isShopLfQuote(next.quote)).toBe(false);
    expect(viewLine(next)).toMatchObject({ title: "Banner", optionsText: "700×100 cm" });
    expect(repeat(next)).toEqual({ lines: [], skipped: 1 });
  });
});

describe("shopNotesAfterLfEdit", () => {
  const row = (d: { quote: ShopLfQuote; note?: string }) => shopLfStaffSummaryRu(d.quote) + (d.note ? ` — прим.: ${d.note}` : "");
  const after = shopLineDataAfterEdit(DATA, { quantity: 2, total: 1140, lf: saved({ finishing: null }) }, "ro")!;
  const newRow = "Баннер 200×100 см, баннер Frontlit 440 г — 2 шт.";

  it("rewrites the banner's row only; other rows and typed text stay to the letter", () => {
    const notes = (r: string) => `Сайт · Оплата при получении · Самовывоз (звонить $& после 18)\n1) Cană — 1 шт.\n2) ${r}\nПромокод X: −50 MDL\n  клиент просил 18 люверсов `;
    const mug = { kind: "mug", title: "Cană", quote: { kind: "mug" } };
    expect(shopNotesAfterLfEdit(notes(row(DATA)), [{ before: mug, after: mug }, { before: DATA, after }])).toBe(notes(newRow));
  });

  it("keeps the customer's comment, line breaks included", () => {
    const d = { ...DATA, note: "срочно\n$1 (для фасада)" };
    const notes = `Сайт · Самовывоз\n1) ${row(d)}\nпозвонить`;
    expect(shopNotesAfterLfEdit(notes, [{ before: d, after: { ...after, note: d.note } }])).toBe(
      `Сайт · Самовывоз\n1) ${newRow} — прим.: срочно\n$1 (для фасада)\nпозвонить`,
    );
  });

  it("two equal banners: each row follows its own line", () => {
    const notes = `Сайт · Самовывоз\n1) ${row(DATA)}\n2) ${row(DATA)}`;
    expect(shopNotesAfterLfEdit(notes, [{ before: DATA, after: DATA }, { before: DATA, after }])).toBe(
      `Сайт · Самовывоз\n1) ${row(DATA)}\n2) ${newRow}`,
    );
  });

  it("not recognised with certainty: untouched", () => {
    const lines = [{ before: DATA, after }];
    for (const notes of [
      null,
      "",
      "позвонить",
      `1) ${row(DATA)}`,
      `Сайт · Самовывоз\n1) ${row(DATA)}, синие кольца`,
      `Сайт · Самовывоз\n1) ${row(DATA).replace("18 шт.", "20 шт.")}`,
      `Сайт · Самовывоз\n1) ${row(DATA)}\n2) ${row(DATA)}`,
      "Сайт · Самовывоз\n1) Баннер 200×100 см, бан… — 2 шт.",
    ]) {
      expect(shopNotesAfterLfEdit(notes, lines)).toBe(notes);
    }
    const same = `Сайт · Самовывоз\n1) ${row(DATA)}`;
    expect(shopNotesAfterLfEdit(same, [{ before: DATA, after: undefined }])).toBe(same);
  });

  it("a short row stays short; a note at its limit takes the short row, comment kept", () => {
    const bigger = shopLineDataAfterEdit(DATA, { quantity: 3, total: 2000, lf: saved({ q: 3 }) }, "ro")!;
    expect(shopNotesAfterLfEdit("Сайт · Самовывоз\n1) Баннер 200×100 см — 2 шт.", [{ before: DATA, after: bigger }])).toBe(
      "Сайт · Самовывоз\n1) Баннер 200×100 см — 3 шт.",
    );
    const bare = { ...after, note: "ок" };
    const notes = `Сайт · Самовывоз\n1) ${row(bare as unknown as typeof DATA)}`;
    expect(shopNotesAfterLfEdit(notes, [{ before: bare, after: { ...DATA, note: "ок" } }], notes.length)).toBe(
      "Сайт · Самовывоз\n1) Баннер 200×100 см — 2 шт. — прим.: ок",
    );
  });
});
