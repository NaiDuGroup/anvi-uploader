/** «Собрать в календарь / блок»: the collated plan, its price, what is refused and what is told. */
import { describe, expect, it } from "vitest";
import { keepStoredSheetLinePricing } from "@/lib/businessCard/keepStoredSheetLinePricing";
import { toSheetLinePublicSummary } from "@/lib/businessCard/sheetLinePublicSummary";
import type { SheetPaperSnapshot } from "@/lib/businessCard/types";
import { en } from "@/lib/i18n/en";
import { ro } from "@/lib/i18n/ro";
import { ru } from "@/lib/i18n/ru";
import { diffPostcardPack, postcardPackSnapshot } from "./postcardPackHistory";
import { createAdminOrderSchema } from "@/lib/validations";
import { priceSheetRun, sheetLinePricingOf } from "@/lib/sheetProduct/sheetPrice";
import { effectiveSheetLine, workshopSheetAfterEdit, workshopSheetFacts } from "@/lib/sheetProduct/workshopSheet";
import { POSTCARD_DEFAULTS, parsePostcardSettings, postcardPackSheetsOfLine, postcardSpiralKey, postcardSpiralLeaves, postcardSpiralMdl, postcardStepsRu, postcardSummaryRu, quotePostcardPack } from "./postcard";
import { planPostcardPack, postcardAssemblyFacts, postcardPackSheetCount, type PostcardPackAssembly, type PostcardPackCard, type PostcardPackData } from "./postcardPack";
import { postcardPackIssue } from "./postcardPackFiles";
import { postcardPackSheetFiles } from "./postcardPackSheets";

const TOP: PostcardPackAssembly = { binding: "spiral", edge: "top" };
const pages = (n: number, books: number, group = "", back = false): PostcardPackCard[] =>
  Array.from({ length: n }, (_, i) => ({ front: `${group}p${i + 1}`, back: back ? `${group}b${i + 1}` : null, copies: books, group }));

/**
 * The workshop, by hand: the printed sheets in one stack (first on top, face
 * up), cut through, the piles put one on another in slot order. Top to bottom.
 */
function cutAndStack(cards: readonly PostcardPackCard[], perSheet: number): (string | null)[][] {
  const pack: PostcardPackData = { separateSets: true, cards: [...cards], assembly: TOP };
  const plan = planPostcardPack({ ...pack, perSheet });
  return [...new Set(cards.map((c) => c.group))].map((group) => {
    const stack = plan.filter((s) => s.group === group).flatMap((s) => Array.from({ length: s.count }, () => s));
    const behind = Array.from({ length: perSheet }, (_, i) => i);
    const piles = behind.map((slot) =>
      stack.flatMap((s) => {
        if (s.cells[slot] == null) return [];
        const files = postcardPackSheetFiles(s, pack, behind);
        return [`${files.front[slot]}/${files.back![slot] ?? "-"}`];
      }),
    );
    return piles.flat();
  });
}

describe("collated plan", () => {
  it("#11960: 13 leaves × 7, one per sheet → 91 sheets, 1..13 seven times", () => {
    const cards = pages(13, 7);
    const plan = planPostcardPack({ cards, perSheet: 1, separateSets: true, assembly: TOP });
    expect(postcardPackSheetCount(plan)).toBe(91);
    expect(plan.map((s) => s.cells[0])).toEqual(Array.from({ length: 91 }, (_, i) => i % 13));
  });

  for (const perSheet of [1, 2, 3, 4, 10]) {
    for (const [n, books] of [[13, 7], [12, 5], [7, 1], [2, 3], [1, 9], [31, 4], [3, 2]] as const) {
      for (const back of [false, true]) {
        it(`${perSheet} per sheet, ${n} leaves × ${books}${back ? ", two sides" : ""}: cut and stacked it is the books in order, on the fewest sheets`, () => {
          const cards = pages(n, books, "", back);
          const book = cards.map((c) => `${c.front}/${c.back ?? "-"}`);
          expect(cutAndStack(cards, perSheet)).toEqual([Array.from({ length: books }, () => book).flat()]);
          const plan = planPostcardPack({ cards, perSheet, separateSets: true, assembly: TOP });
          expect(postcardPackSheetCount(plan)).toBe(Math.ceil((n * books) / perSheet));
        });
      }
    }
  }

  it("sets are books of their own, one after another, never on one sheet", () => {
    const cards = [...pages(5, 3, "a"), ...pages(4, 3, "b")];
    expect(cutAndStack(cards, 2).map((b) => b.length)).toEqual([15, 12]);
    expect(cutAndStack(cards, 2)[1]!.slice(0, 5)).toEqual(["bp1/-", "bp2/-", "bp3/-", "bp4/-", "bp1/-"]);
    const plan = planPostcardPack({ cards, perSheet: 2, separateSets: false, assembly: TOP });
    expect(new Set(plan.map((s) => s.group))).toEqual(new Set(["a", "b"]));
  });

  it("without assembly the plan is the old one", () => {
    const cards = pages(4, 5);
    expect(planPostcardPack({ cards, perSheet: 9, separateSets: true })).toEqual([
      { cells: [0, 1, 2, 3, 0, 1, 2, 3, null], count: 2, group: "" },
      { cells: [0, 1, 2, 3, null, null, null, null, null], count: 1, group: "" },
    ]);
  });
});

const paper: SheetPaperSnapshot = {
  id: "3b0f3d5e-3f0e-4a57-9d2a-5f3f0f2f8a11", name: "A4+ 200gr", gsm: 200, sheetWidthCm: 22.5, sheetHeightCm: 32, costPerSheet: 1, retailPricePerSheet: 12, dealerPricePerSheet: 8,
};
const options = { purpose: "other", format: "A4+", wholeSheet: false, lamination: "none", creaseLines: 0, roundedCorners: false, figuredCut: false } as const;
const quote = (cards: PostcardPackCard[], assembly?: PostcardPackAssembly, customerType: "retail" | "dealer" = "retail") => {
  const q = quotePostcardPack({
    paperSnapshot: paper, avgPaperCostPerSheet: null, presetId: "pc_a4", trimWidthCm: 21, trimHeightCm: 29.7, options, customerType,
    pack: { separateSets: true, cards, ...(assembly ? { assembly } : {}) },
  });
  if (!q.ok) throw new Error(q.code);
  return q;
};

describe("price", () => {
  it("#11960 on 200 g: the sheet price (91 A4+, 910 print + 4 cut → 915) and 7 spirals × 35 on top = 1160 lei", () => {
    const q = quote(pages(13, 7), TOP);
    expect(q).toMatchObject({ sheetsUsed: 91, pieces: 91, totalMdl: 1160 });
    expect(q.data.sheetPricing).toMatchObject({ format: "A4+", printMdl: 910, cutMdl: 4, bindingMdl: 245 });
    expect(q.data.postcard).toMatchObject({ format: "A4+", pack: { assembly: TOP } });
    // The dealer price of a spiral is not known: the same table on top of the dealer's sheets.
    expect(quote(pages(13, 7), TOP, "dealer").totalMdl).toBe(quote(pages(13, 7), undefined, "dealer").totalMdl + 245);
  });

  it("without assembly every price is the common one; an unpriced paper stays without a price", () => {
    for (const cards of [pages(13, 7), pages(8, 4, "a", true)]) {
      for (const tier of ["retail", "dealer"] as const) {
        const q = quote(cards, undefined, tier);
        const run = priceSheetRun({
          trimWidthCm: 21, trimHeightCm: 29.7, quantity: q.pieces, sides: q.data.sides, customerType: tier, paper, settings: POSTCARD_DEFAULTS, finishing: options,
          sheetsFor: (perSheet) => postcardPackSheetCount(planPostcardPack({ cards, separateSets: true, perSheet })),
        })!;
        expect(q.totalMdl).toBe(run.totalMdl);
        expect(q.data.sheetPricing).toEqual(sheetLinePricingOf(run));
      }
    }
    const free = quotePostcardPack({
      paperSnapshot: { ...paper, retailPricePerSheet: 0 }, avgPaperCostPerSheet: null, presetId: "pc_a4", trimWidthCm: 21, trimHeightCm: 29.7, options, customerType: "retail",
      pack: { separateSets: true, cards: pages(13, 7), assembly: TOP },
    });
    expect(free.ok && [free.totalMdl, free.data.sheetPricing]).toEqual([0, undefined]);
  });

  it("the workshop's A3+: 2-up on 46 sheets, collated anew, the price untouched; back to A4+ as stored", () => {
    const { data } = quote(pages(13, 7), TOP);
    expect(workshopSheetFacts("postcard", data, null, "guillotine")).toMatchObject({ format: "A4+", perSheet: 1, sheets: 91, other: { format: "A3+", perSheet: 2, sheets: 46 }, cheaper: "A4+" });
    const a3 = effectiveSheetLine("postcard", data, "A3+");
    expect(a3).toMatchObject({ cardsPerSheet: 2, sheetsUsed: 46, totalSellPriceMdl: 1160, postcard: { format: "A3+", paperSheetsUsed: 92 } });
    const plan = postcardPackSheetsOfLine(a3);
    expect(plan.slice(0, 2).map((s) => s.cells)).toEqual([[0, 46 % 13], [1, 47 % 13]]);
    expect(plan.at(-1)!.cells).toEqual([45 % 13, null]);
    expect(postcardStepsRu(a3)).toEqual(["Печать Ricoh: 46 л. A3+, 1 стор.", "Гильотина: 2 на листе → 91 шт", "Пружина сверху: 7 шт"]);
    expect(effectiveSheetLine("postcard", data, "A4+")).toBe(data);
  });

  it("the workshop's sheet stays after an edit that keeps the plan, not when the pack becomes a calendar", () => {
    const prev = { productType: "postcard", data: quote(pages(13, 7), TOP).data, workshopSheet: "A3+" };
    const next = (assembly?: PostcardPackAssembly) => ({ productType: "postcard", data: quote(pages(13, 7), assembly).data });
    expect(workshopSheetAfterEdit(prev, next({ binding: "spiral", edge: "left" }))).toBe("A3+");
    expect(workshopSheetAfterEdit(prev, next())).toBeNull();
  });

  it("the spiral goes by the thickness of the book in plain 80 g leaves", () => {
    expect([[13, 200], [13, 105], [13, 300], [13, null], [20, 80], [21, 80], [8, 200], [9, 200], [1, 350]].map(([n, g]) => postcardSpiralLeaves(n!, g))).toEqual([
      33, 18, 49, 13, 20, 21, 20, 23, 5,
    ]);
    const spiral = (n: number, gsm: number | null) => postcardSpiralMdl({ cards: pages(n, 1), assembly: TOP }, gsm);
    expect([spiral(13, 200), spiral(13, 105), spiral(13, 300), spiral(13, null), spiral(20, 80), spiral(21, 80), spiral(300, 80)]).toEqual([35, 25, 40, 25, 25, 30, 80]);
    // Two sides: a leaf is one sheet.
    expect(postcardSpiralMdl({ cards: pages(13, 1, "", true), assembly: TOP }, 200)).toBe(35);
    expect(postcardSpiralMdl({ cards: [...pages(10, 2, "a"), ...pages(25, 2, "b")], assembly: TOP }, 80)).toBe(110);
    expect(postcardSpiralMdl({ cards: pages(13, 7), assembly: { binding: "none", edge: "left" } }, 200)).toBe(0);
  });

  it("a book thicker than the biggest spiral is refused, never priced by a smaller one", () => {
    expect(postcardSpiralMdl({ cards: pages(121, 1), assembly: TOP }, 200)).toBeNull();
    const q = quotePostcardPack({
      paperSnapshot: paper, avgPaperCostPerSheet: null, presetId: "pc_a4", trimWidthCm: 21, trimHeightCm: 29.7, options, customerType: "retail",
      pack: { separateSets: true, cards: pages(121, 1), assembly: TOP },
    });
    expect(q).toEqual({ ok: false, code: "postcard_pack_spiral_too_thick" });
    expect(quote(pages(120, 1), TOP).data.sheetPricing!.bindingMdl).toBe(80);
    expect(ru.postcardPack.errors.postcard_pack_spiral_too_thick).toContain("Без пружины");
  });

  it("a paper without a weight counts as 80 g", () => {
    const q = quotePostcardPack({
      paperSnapshot: { ...paper, gsm: null }, avgPaperCostPerSheet: null, presetId: "pc_a4", trimWidthCm: 21, trimHeightCm: 29.7, options, customerType: "retail",
      pack: { separateSets: true, cards: pages(13, 7), assembly: TOP },
    });
    expect(q.ok && q.data.sheetPricing!.bindingMdl).toBe(175);
  });

  it("settings override the table; a broken list is not taken", () => {
    expect(parsePostcardSettings({ spiralBinding: [{ maxLeaves: 300, priceMdl: 9 }] }).spiralBinding).toEqual([{ maxLeaves: 300, priceMdl: 9 }]);
    for (const bad of [[], [{ maxLeaves: 300 }], "x"]) {
      expect(parsePostcardSettings({ spiralBinding: bad }).spiralBinding).toBe(POSTCARD_DEFAULTS.spiralBinding);
    }
  });

  it("an edit keeps the sold price until the spiral, the books or the paper's weight change", () => {
    const sold = { ...quote(pages(13, 7), TOP).data, totalSellPriceMdl: 1000 };
    expect(keepStoredSheetLinePricing(quote(pages(13, 7), { binding: "spiral", edge: "left" }).data, sold).totalSellPriceMdl).toBe(1000);
    expect(keepStoredSheetLinePricing(quote(pages(13, 7)).data, sold).totalSellPriceMdl).toBe(915);
    // The same 91 sheets as other books.
    expect(keepStoredSheetLinePricing(quote(pages(7, 13), TOP).data, sold).totalSellPriceMdl).toBe(915 + 13 * 25);
    expect(postcardSpiralKey({ cards: pages(13, 7), assembly: TOP }, 200)).not.toBe(postcardSpiralKey({ cards: pages(13, 7), assembly: TOP }, 80));
    // A pack sold loose before calendars existed keeps its price, whatever today's is.
    const old = { ...quote(pages(13, 7)).data, totalSellPriceMdl: 777 };
    expect(keepStoredSheetLinePricing(quote(pages(13, 7)).data, old).totalSellPriceMdl).toBe(777);
  });
});

describe("unequal copies are refused", () => {
  const uneven = pages(3, 7).map((c, i) => ({ ...c, copies: i === 1 ? 6 : 7 }));
  const files = uneven.map((c) => ({ fileUrl: c.front, fileName: `${c.front}.pdf`, copies: c.copies, color: "color", paperType: "business_card_front" }));

  it("by the rule the resolver runs, and by the request schema", () => {
    expect(postcardPackIssue({ separateSets: true, cards: uneven, assembly: TOP }, { quantity: 20, cardSides: "one" })).toBe("postcard_pack_assembly_copies");
    expect(postcardPackIssue({ separateSets: true, cards: uneven }, { quantity: 20, cardSides: "one" })).toBeNull();
    const parse = (cards: PostcardPackCard[], quantity: number) =>
      createAdminOrderSchema.safeParse({
        phone: "069123456",
        lines: [{
          productType: "postcard", sheetPaperId: paper.id, quantity, cardSides: "one", cardPresetId: "pc_a4", customerType: "retail",
          postcard: { ...options, pack: { separateSets: true, cards, assembly: TOP } },
          files: files.map((f, i) => ({ ...f, copies: cards[i]!.copies })),
        }],
      });
    expect(JSON.stringify(parse(uneven, 20).error?.issues)).toContain("postcard_pack_assembly_copies");
    const ok = parse(pages(3, 7), 21);
    expect(ok.error?.issues).toBeUndefined();
    expect(ok.data!.lines![0]!.postcard!.pack!.assembly).toEqual(TOP);
  });
});

describe("what is told", () => {
  it("board steps, lists and cabinet: a calendar, not «Другое»", () => {
    const { data } = quote(pages(13, 7), TOP);
    expect(postcardSummaryRu(data)).toBe("Календарь · A4 21×29,7 см · A4+");
    expect(postcardStepsRu(data)).toEqual(["Печать Ricoh: 91 л. A4+, 1 стор.", "Гильотина: 1 на листе → 91 шт", "Пружина сверху: 7 шт"]);
    const summary = toSheetLinePublicSummary(data, { production: false })!;
    expect(ru.postcardPackBoard.assembly(summary.pack!.assembly!)).toBe("Календарь: 7 шт × 13 листов, пружина сверху");
    expect(ro.postcardPackBoard.assembly(summary.pack!.assembly!)).toBe("Calendar: 7 buc. × 13 foi, spirală sus");
    expect(en.postcardPackBoard.assembly(summary.pack!.assembly!)).toBe("Calendar: 7 pcs × 13 leaves, spiral on top");
  });

  it("several books, a block, and how the piles go together", () => {
    const two = postcardAssemblyFacts({ cards: [...pages(6, 2, "a"), ...pages(13, 2, "b")], assembly: { binding: "none", edge: "left" } })!;
    expect(ru.postcardPackBoard.assembly(two)).toBe("Блок: 2 вида по 2 шт × 6–13 листов, без пружины");
    const steps = ru.postcardPackBoard.assemblySteps(two, 2).join(" ");
    expect(steps).toContain("печатать 1 раз");
    expect(steps).toContain("1 сверху, под ней 2");
    expect(steps).toContain("Каждый набор — своя стопка");
    const one = ru.postcardPackBoard.assemblySteps(postcardAssemblyFacts({ cards: pages(13, 7), assembly: TOP })!, 1).join(" ");
    expect(one).toContain("страницы уже подобраны");
    expect(one).toContain("Пружина сверху");
  });

  it("history: made a calendar, more of them, taken apart", () => {
    const snap = (cards: PostcardPackCard[], assembly?: PostcardPackAssembly) => postcardPackSnapshot({ separateSets: true, cards, ...(assembly ? { assembly } : {}) }, []);
    expect(diffPostcardPack(null, snap(pages(13, 7), TOP))).toMatchObject({ became: 13, assembly: { books: 7, leaves: [13, 13] } });
    expect(diffPostcardPack(snap(pages(13, 7), TOP), snap(pages(13, 9), TOP))).toEqual({ assembly: { ...TOP, books: 9, titles: 1, leaves: [13, 13] } });
    expect(diffPostcardPack(snap(pages(13, 7), TOP), snap(pages(13, 7)))).toEqual({ assembly: null });
    expect(diffPostcardPack(snap(pages(13, 7), TOP), snap(pages(13, 7), TOP))).toBeNull();
  });
});
