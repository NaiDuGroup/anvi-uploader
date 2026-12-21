import { describe, expect, it } from "vitest";
import { parsePostcardSettings, POSTCARD_DEFAULTS, quotePostcardPack } from "@/lib/postcard/postcard";
import type { PostcardPackCard } from "@/lib/postcard/postcardPack";
import { fullLastSheetQuantity, priceSheetRun, type SheetPriceInput } from "./sheetPrice";

/** 12 retail / 8 dealer (200–350 g); 10 / 7 (105–150 g). */
const HEAVY = { retailPricePerSheet: 12, dealerPricePerSheet: 8 };
const LIGHT = { retailPricePerSheet: 10, dealerPricePerSheet: 7 };
const TEXTURED = {
  name: "Tintoretto Gesso 300g",
  sheetWidthCm: 32,
  sheetHeightCm: 45,
  retailPricePerSheet: 36,
  dealerPricePerSheet: 30,
  retailPriceTwoSidesPerSheet: 42,
  dealerPriceTwoSidesPerSheet: null,
};

const run = (size: readonly [number, number], quantity: number, more: Partial<SheetPriceInput> = {}) =>
  priceSheetRun({
    trimWidthCm: size[0],
    trimHeightCm: size[1],
    quantity,
    sides: "one",
    customerType: "retail",
    paper: HEAVY,
    settings: POSTCARD_DEFAULTS,
    ...more,
  })!;
const total = (...a: Parameters<typeof run>): number => run(...a).totalMdl;
const CARD = [9, 5] as const;

describe("the approved table (owner, 2026-12-21)", () => {
  it.each([
    [48, 60, 75],
    [100, 120, 150],
    [120, 135, null],
    [200, 220, 270],
    [500, 515, 640],
    [1000, 850, 850],
  ])("9 × 5, %i pcs: %i one side, %s two sides", (quantity, one, two) => {
    expect(total(CARD, quantity)).toBe(one);
    if (two != null) expect(total(CARD, quantity, { sides: "two" })).toBe(two);
  });

  it("dealer 9 × 5 × 100: 85 / 100", () => {
    expect(total(CARD, 100, { customerType: "dealer" })).toBe(85);
    expect(total(CARD, 100, { customerType: "dealer", sides: "two" })).toBe(100);
  });

  it.each([
    [[10, 15], 100, 310, 385],
    [[10, 15], 200, 510, 635],
    [[5, 7], 100, 100, 120],
    [[14.8, 21], 100, 505, 630],
  ] as const)("300 g %j × %i: %i / %i", (size, quantity, one, two) => {
    expect(total(size, quantity)).toBe(one);
    expect(total(size, quantity, { sides: "two" })).toBe(two);
  });

  it("8 × 13 × 200, 105 g, two sides: 20 sheets A3+, 360 dealer / 510 retail", () => {
    const dealer = run([8, 13], 200, { customerType: "dealer", sides: "two", paper: LIGHT });
    expect(dealer.totalMdl).toBe(360);
    expect(dealer.sheet).toMatchObject({ format: "A3+", perSheet: 10, sheets: 20, a4Sheets: 40, stacks: 1, printMdl: 350, cutMdl: 8.4 });
    expect(total([8, 13], 200, { sides: "two", paper: LIGHT })).toBe(510);
  });
});

describe("sheets and cuts", () => {
  it("a 4 × 3 sheet of business cards takes 12 cuts, a second stack from 51 sheets", () => {
    const a4 = (quantity: number) => run(CARD, quantity).options.find((o) => o.format === "A4+")!;
    expect(a4(600)).toMatchObject({ columns: 4, rows: 3, cuts: 12, sheets: 50, stacks: 1, cutMdl: 12 });
    expect(a4(612)).toMatchObject({ sheets: 51, stacks: 2, cutMdl: 24 });
  });

  it("a size that only fits A3+ is priced there; one that fits neither has no price", () => {
    expect(run([29.7, 42], 10).sheet).toMatchObject({ format: "A3+", perSheet: 1, a4Sheets: 20 });
    expect(run([29.7, 42], 10).options).toHaveLength(1);
    expect(priceSheetRun({ trimWidthCm: 40, trimHeightCm: 50, quantity: 1, sides: "one", customerType: "retail", paper: HEAVY, settings: POSTCARD_DEFAULTS })).toBeNull();
  });

  it("no quantity, no price", () => {
    for (const quantity of [0, -1, 1.5, Number.NaN]) {
      expect(priceSheetRun({ trimWidthCm: 9, trimHeightCm: 5, quantity, sides: "one", customerType: "retail", paper: HEAVY, settings: POSTCARD_DEFAULTS })).toBeNull();
    }
  });

  it("a size typed lying or standing costs the same", () => {
    for (const [w, h] of [[9, 5], [3, 9], [4.5, 12], [10.5, 16], [21, 29.7]] as const) {
      for (const quantity of [100, 300, 1000]) expect(total([w, h], quantity)).toBe(total([h, w], quantity));
    }
  });

  it("the run that fills the last sheet costs the same", () => {
    for (const size of [CARD, [10.5, 14.8], [8, 13], [21, 29.7]] as const) {
      for (const quantity of [10, 50, 100, 250, 500]) {
        const p = run(size, quantity);
        const full = fullLastSheetQuantity(p.sheet);
        expect(full).toBeGreaterThanOrEqual(quantity);
        expect(total(size, full)).toBe(p.totalMdl);
      }
    }
  });
});

describe("a bigger run never costs less", () => {
  const finishings = [null, { lamination: "matte", creaseLines: 1, roundedCorners: true }] as const;
  for (const size of [CARD, [8.5, 5.5], [10, 15], [8, 13], [14.8, 21], [5, 7]] as const) {
    it(`${size.join(" × ")}, 1–3000 pcs`, () => {
      const drops: string[] = [];
      for (const customerType of ["retail", "dealer"] as const) {
        for (const sides of ["one", "two"] as const) {
          for (const paper of [HEAVY, LIGHT]) {
            for (const finishing of finishings) {
              let last = 0;
              for (let quantity = 1; quantity <= 3000; quantity++) {
                const now = total(size, quantity, { customerType, sides, paper, finishing });
                if (now < last) drops.push(`${customerType} ${sides} ${quantity}: ${last} → ${now}`);
                last = now;
              }
            }
          }
        }
      }
      expect(drops).toEqual([]);
    });
  }
});

describe("1000 cards for 850", () => {
  it("covers 9 × 5 and 8.5 × 5.5 either way, both sides, and the runs between", () => {
    for (const size of [[9, 5], [5, 9], [8.5, 5.5], [5.5, 8.5]] as const) {
      expect(total(size, 1000, { sides: "two" })).toBe(850);
      expect(total(size, 2000, { sides: "two" })).toBe(1700);
    }
    expect(run(CARD, 1000).capped).toBe(true);
    // 850 + the price of the other 100 (150); of 900 — never more than the next thousand.
    expect(total(CARD, 1100, { sides: "two" })).toBe(1000);
    expect(total(CARD, 1900, { sides: "two" })).toBe(1700);
    // The sheet price itself when it is lower: 940, not 850 + 120.
    expect(run(CARD, 1100)).toMatchObject({ totalMdl: 940, capped: false });
    expect(total(CARD, 900, { sides: "two" })).toBe(850);
  });

  it("not on A3+-only textured paper: 1000 cards cost their 42 sheets", () => {
    const p = run(CARD, 1000, { paper: TEXTURED });
    expect(p).toMatchObject({ capped: false, sheet: { sheets: 42, printMdl: 1512 } });
    expect(p.totalMdl).toBe(1535); // + 20 cuts
    expect(total(CARD, 1000, { paper: TEXTURED, sides: "two" })).toBeGreaterThan(850);
  });

  it("dealers too: 1000 two-sided cards are 850, one-sided stay at their lower sheet price", () => {
    expect(run(CARD, 1000, { customerType: "dealer", sides: "two" })).toMatchObject({ totalMdl: 850, capped: true });
    expect(run(CARD, 1000, { customerType: "dealer" })).toMatchObject({ totalMdl: 690, capped: false });
  });

  it("a dealer never pays more than a client", () => {
    for (const paper of [HEAVY, LIGHT])
      for (const size of [CARD, [8.5, 5.5], [5, 7], [8, 13], [10, 15], [14.8, 21], [21, 29.7]] as [number, number][])
        for (const sides of ["one", "two"] as const)
          for (let q = 1; q <= 4000; q += q < 60 ? 1 : 37)
            expect(total(size, q, { paper, sides, customerType: "dealer" }), `${size} ${sides} ${q}`).toBeLessThanOrEqual(total(size, q, { paper, sides }));
  });

  it("not for other sizes or laminated cards; corners come on top", () => {
    expect(total([9, 5.5], 1000)).toBeGreaterThan(850);
    expect(total(CARD, 1000, { finishing: { lamination: "gloss" } })).toBeGreaterThan(850);
    expect(total(CARD, 1000, { finishing: { roundedCorners: true } })).toBe(1350);
    expect(total(CARD, 1100, { sides: "two", finishing: { roundedCorners: true } })).toBe(850 + 150 + 550);
  });
});

describe("minimum, rounding, whole sheets, papers", () => {
  it("one card: the line minimum, 30 retail / 20 dealer; totals end in 0 or 5", () => {
    expect(total(CARD, 1)).toBe(30);
    expect(total(CARD, 1, { customerType: "dealer" })).toBe(20);
    for (const quantity of [7, 61, 133, 777]) expect(total([10, 15], quantity, { customerType: "dealer" }) % 5).toBe(0);
  });

  it("whole sheets: no cutting, no minimum, no rounding to 5", () => {
    const one = run([0, 0], 1, { wholeSheet: "A4+" });
    expect(one.totalMdl).toBe(12);
    expect(one.sheet).toMatchObject({ cuts: 0, stacks: 0, cutMdl: 0, sheets: 1 });
    expect(total([0, 0], 7, { wholeSheet: "A3+" })).toBe(168);
    expect(total([0, 0], 7, { wholeSheet: "A3+", customerType: "dealer", sides: "two" })).toBe(140);
  });

  it("A3+-only paper: A3+ at its own one- / two-side price, no tiers, cutting added", () => {
    const one = run([14.8, 21], 400, { paper: TEXTURED });
    expect(one.options.map((o) => o.format)).toEqual(["A3+"]);
    // 100 sheets × 36, (2 + 2) × 2 − 2 = 6 cuts × 2 stacks = 12.
    expect(one.sheet).toMatchObject({ sheets: 100, printMdl: 3600, cutMdl: 12 });
    expect(one.totalMdl).toBe(3615);
    expect(run([14.8, 21], 400, { paper: TEXTURED, sides: "two" }).sheet.printMdl).toBe(4200);
    const dealer = run([14.8, 21], 400, { paper: TEXTURED, sides: "two", customerType: "dealer" });
    expect(dealer).toMatchObject({ twoSidesRateFallback: true });
    expect(dealer.sheet.printMdl).toBe(6000);
  });

  it("a paper without a price stays without one: no minimum, no cutting, no finishing alone", () => {
    const p = run(CARD, 100, { paper: { retailPricePerSheet: 0, dealerPricePerSheet: 8 }, finishing: { lamination: "gloss", roundedCorners: true } });
    expect(p).toMatchObject({ priced: false, totalMdl: 0, laminationMdl: 0, cornersMdl: 0 });
    expect(p.sheet).toMatchObject({ printMdl: 0, cutMdl: 0 });
  });

  it("the numbers are settings", () => {
    const settings = parsePostcardSettings({ twoSidesPrintFactor: 2, cutRateRetailMdl: 2, cutStackSheets: 5, roundingStepMdl: 1, smallCardCapPer1000Mdl: 700 });
    // 9 sheets: 108 × 2 + 12 cuts × 2 stacks × 2.
    expect(total(CARD, 100, { settings, sides: "two" })).toBe(264);
    expect(total(CARD, 1000, { settings })).toBe(700);
    expect(parsePostcardSettings({ cutStackSheets: 0, twoSidesPrintFactor: 0.5 })).toEqual(POSTCARD_DEFAULTS);
  });
});

describe("«Пакет файлов»", () => {
  const paperSnapshot = { id: "p", name: "300", sheetWidthCm: 22.5, sheetHeightCm: 32, costPerSheet: 1, ...HEAVY };
  const quote = (cards: PostcardPackCard[], trimWidthCm: number, trimHeightCm: number) => {
    const q = quotePostcardPack({
      paperSnapshot,
      avgPaperCostPerSheet: null,
      presetId: "custom",
      trimWidthCm,
      trimHeightCm,
      options: { purpose: "card", format: "A4+", wholeSheet: false, lamination: "none", creaseLines: 0, roundedCorners: false, figuredCut: false },
      customerType: "retail",
      pack: { separateSets: true, cards },
    });
    if (!q.ok) throw new Error(q.code);
    return q;
  };
  const deck = (sets: number, designs: number, copies: number): PostcardPackCard[] =>
    Array.from({ length: sets }, (_, g) =>
      Array.from({ length: designs }, (_, i) => ({ front: `${g}-${i}`, back: null, copies, group: `s${g}` })),
    ).flat();

  it("one set costs what the same run of one design does, on the same sheet", () => {
    const q = quote(deck(1, 1, 200), 8, 13);
    const p = run([8, 13], 200);
    expect(q.totalMdl).toBe(p.totalMdl);
    expect(q.data.postcard!.format).toBe(p.sheet.format);
    expect(q.sheetsUsed).toBe(p.sheet.sheets);
  });

  it("many small sets: the sheets of the plan are paid, on the cheaper of both", () => {
    // 6 sets × 4 cards 10 × 15: 6 A4+ sheets, or 6 half-empty A3+.
    const q = quote(deck(6, 4, 1), 10, 15);
    expect(q.data.postcard!.format).toBe("A4+");
    expect(q.sheetsUsed).toBe(6);
    // 72 print + 6 cuts, not the 5 / 10 lei less a pooled run would cost.
    expect(q.totalMdl).toBe(80);
  });
});
