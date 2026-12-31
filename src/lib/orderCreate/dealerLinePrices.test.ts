import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/uv/uvCatalog", async () => {
  const f = await import("@/lib/uv/uvTestFixtures");
  // A notebook in the UV catalog: 250 retail / 180 dealer, back cover +70 / +40; a second one without a dealer back price.
  const notebook = {
    ...f.PEN,
    id: "nb-1",
    categoryCode: "notebooks",
    priceTiers: [{ minQty: 1, priceMdl: 250 }],
    dealerPriceMdl: 180,
    printArea: { widthCm: 14.8, heightCm: 21 },
    secondSidePriceMdl: 70,
    secondSideDealerPriceMdl: 40,
  };
  return {
    loadUvCatalog: async () => ({
      ...f.CATALOG,
      items: [notebook, { ...notebook, id: "nb-2", secondSideDealerPriceMdl: null }],
    }),
  };
});



import type { ResolvedAdminOrderLine } from "@/lib/adminOrderCreateHelpers";
import { dealerFreeLines, dealerLineTotalsMdl, dealerOrderTotalMdl, dealerStoredLineTotalsMdl } from "./dealerLinePrices";

function line(productType: string, extras: Partial<ResolvedAdminOrderLine> = {}): ResolvedAdminOrderLine {
  return {
    input: { productType, files: [{ fileName: "a.pdf", fileUrl: "u", copies: 1 }] },
    ...extras,
  } as unknown as ResolvedAdminOrderLine;
}

const sheet = (pricePerSheetMdl: number, totalSellPriceMdl: number) =>
  line("business_card", {
    businessCardExtras: {
      businessCardLineData: { pricePerSheetMdl, totalSellPriceMdl },
    } as unknown as ResolvedAdminOrderLine["businessCardExtras"],
  });

const uv = (totalSellPriceMdl: number, priceNotSet?: boolean) =>
  line("uv_print", {
    uvExtras: {
      uvLineData: { pricing: { totalSellPriceMdl, ...(priceNotSet ? { priceNotSet } : {}) } },
    } as unknown as ResolvedAdminOrderLine["uvExtras"],
  });

const sublimation = (totalSellPriceMdl: number, priceNotSet?: boolean) =>
  line("sublimation_print", {
    sublimationExtras: {
      sublimationLineData: { pricing: { totalSellPriceMdl, ...(priceNotSet ? { priceNotSet } : {}) } },
    } as unknown as ResolvedAdminOrderLine["sublimationExtras"],
  });

describe("dealerLineTotalsMdl", () => {
  it("prices a sheet line from its paper rate", async () => {
    expect(await dealerLineTotalsMdl([sheet(5, 40)], new Map())).toEqual([40]);
  });

  it("sheet paper without a price is unpriced, never 0", async () => {
    expect(await dealerLineTotalsMdl([sheet(0, 0)], new Map())).toEqual([null]);
    // A line minimum alone does not price a paper without a rate.
    expect(await dealerLineTotalsMdl([sheet(0, 150)], new Map())).toEqual([null]);
  });

  it("paper print and unpriced UV / sublimation print are null", async () => {
    expect(
      await dealerLineTotalsMdl([line("paper_print"), uv(0, true), sublimation(0, true), sublimation(0)], new Map()),
    ).toEqual([null, null, null, null]);
    expect(await dealerLineTotalsMdl([uv(120), sublimation(90)], new Map())).toEqual([120, 90]);
  });

  it("large format: the group share, else null for a 0 total", async () => {
    expect(await dealerLineTotalsMdl([line("large_format_print")], new Map([[0, 300]]))).toEqual([300]);
    expect(await dealerLineTotalsMdl([line("large_format_print")], new Map([[0, 0]]))).toEqual([null]);
  });
});

describe("dealerOrderTotalMdl", () => {
  it("sums priced lines", () => {
    expect(dealerOrderTotalMdl([40, 120.5])).toBe(160.5);
  });

  it("null when any line has no price or a 0 price (never a free line)", () => {
    expect(dealerOrderTotalMdl([])).toBeNull();
    expect(dealerOrderTotalMdl([null])).toBeNull();
    expect(dealerOrderTotalMdl([200, null])).toBeNull();
    expect(dealerOrderTotalMdl([200, 0])).toBeNull();
    expect(dealerOrderTotalMdl([0])).toBeNull();
  });
});

describe("«Набор» box line (dealer)", () => {
  const setLine = (productType: string, role: string, lineTotalMdl: number) =>
    line(productType, { giftSetExtras: { setGroupId: "g", setData: { role, lineTotalMdl } } } as unknown as Partial<ResolvedAdminOrderLine>);
  it("the box line is 0 «входит в набор» and left out of the order total", async () => {
    const resolved = [setLine("notebook", "notebook", 392), setLine("pen", "pen", 206), setLine("set_box", "box", 0)];
    const totals = await dealerLineTotalsMdl(resolved, new Map());
    expect(totals).toEqual([392, 206, 0]);
    expect(dealerFreeLines(resolved)).toEqual([false, false, true]);
    expect(dealerOrderTotalMdl(totals, dealerFreeLines(resolved))).toBe(598);
    // Without the mask a 0 line is still never summed as free.
    expect(dealerOrderTotalMdl(totals)).toBeNull();
  });

  it("set C: thermos / notebook / pen carry the dealer set price, the set item's stock line is 0 and left out", async () => {
    // Dealer price 450 × 2 sets split 233 / 142 / 75 per set.
    const resolved = [
      setLine("uv_print", "ready", 466),
      setLine("notebook", "ready", 284),
      setLine("pen", "ready", 150),
      setLine("set_box", "box", 0),
    ];
    const totals = await dealerLineTotalsMdl(resolved, new Map());
    expect(totals).toEqual([466, 284, 150, 0]);
    expect(dealerFreeLines(resolved)).toEqual([false, false, false, true]);
    expect(dealerOrderTotalMdl(totals, dealerFreeLines(resolved))).toBe(900);
  });
});

describe("dealerLineTotalsMdl — paper print is never list-priced for dealers", () => {
  const paperLine = (files: { copies: number; color: string; paperType?: string }[]) =>
    ({ input: { productType: "paper_print", files: files.map((f) => ({ fileName: "a.pdf", fileUrl: "u", ...f })) } }) as unknown as ResolvedAdminOrderLine;

  it("colour A4 / A6, B&W, A1: all unpriced — the studio prices them (owner 2026-12-12)", async () => {
    const totals = await dealerLineTotalsMdl(
      [
        paperLine([{ copies: 3, color: "color", paperType: "A4" }]),
        paperLine([{ copies: 1, color: "color", paperType: "A6" }]),
        paperLine([{ copies: 1, color: "bw", paperType: "A4" }]),
        paperLine([{ copies: 1, color: "color", paperType: "A1" }]),
      ],
      new Map(),
    );
    expect(totals).toEqual([null, null, null, null]);
    expect(dealerOrderTotalMdl(totals)).toBeNull();
  });
});

describe("dealerLineTotalsMdl — «Другое изделие» and staff prices", () => {
  const custom = (quantity: number, manualUnitPriceMdl?: number | null) =>
    ({
      input: { productType: "custom_item", quantity, customItem: { name: "Подушка" }, files: [] },
      customItemExtras: { customItemData: { name: "Подушка", quantity } },
      ...(manualUnitPriceMdl !== undefined ? { manualUnitPriceMdl } : {}),
    }) as unknown as ResolvedAdminOrderLine;

  it("an unpriced «Другое изделие» is null, so the order total is null", async () => {
    const totals = await dealerLineTotalsMdl([custom(5), uv(120)], new Map());
    expect(totals).toEqual([null, 120]);
    expect(dealerOrderTotalMdl(totals)).toBeNull();
  });

  it("the studio's price per piece × the line quantity prices it", async () => {
    const totals = await dealerLineTotalsMdl([custom(5, 80), uv(120)], new Map());
    expect(totals).toEqual([400, 120]);
    expect(dealerOrderTotalMdl(totals)).toBe(520);
  });

  it("a staff manual price wins on paper print and on a UV line without a rate", async () => {
    const paper = { ...line("paper_print"), manualUnitPriceMdl: 12 } as ResolvedAdminOrderLine;
    const uvManual = line("uv_print", {
      uvExtras: {
        uvLineData: { pricing: { totalSellPriceMdl: 300, priceNotSet: true }, manualTotalSellPriceMdl: 300 },
      } as unknown as ResolvedAdminOrderLine["uvExtras"],
    });
    expect(await dealerLineTotalsMdl([paper, uvManual], new Map())).toEqual([12, 300]);
  });
});

describe("dealerStoredLineTotalsMdl (cabinet: which stored lines wait for the studio)", () => {
  it("reads stored snapshots and staff prices", async () => {
    const totals = await dealerStoredLineTotalsMdl([
      { productType: "custom_item", customItemData: { name: "Пазл", quantity: 3 }, manualUnitPriceMdl: 80, shopLineData: null, files: [] },
      { productType: "custom_item", customItemData: { name: "Подушка", quantity: 2 }, shopLineData: null, files: [] },
      { productType: "paper_print", shopLineData: null, files: [{ fileName: "a.jpg", fileUrl: "k/a.jpg", copies: 1, color: "color", paperType: "A1", pageCount: null }] },
      { productType: "uv_print", uvLineData: { pricing: { totalSellPriceMdl: 120 } }, shopLineData: null, files: [] },
    ]);
    expect(totals).toEqual([240, null, null, 120]);
  });
});

describe("notebook «Печать с двух сторон» (dealer)", () => {
  const nb = (variantId: string, copies: number, twoSided: boolean, manualUnitPriceMdl?: number) =>
    ({
      input: {
        productType: "notebook",
        files: [
          { fileName: "f.png", fileUrl: "u", copies, ...(twoSided ? { paperType: "notebook:front" } : {}) },
          ...(twoSided ? [{ fileName: "b.png", fileUrl: "u2", copies, paperType: "notebook:back" }] : []),
        ],
      },
      notebookExtras: { stockVariantId: variantId, notebookProductSnapshot: {} },
      ...(manualUnitPriceMdl != null ? { manualUnitPriceMdl } : {}),
    }) as unknown as ResolvedAdminOrderLine;

  it("one-sided: dealer price × pieces; two-sided: +40 per notebook, the back file not counted as pieces", async () => {
    expect(await dealerLineTotalsMdl([nb("nb-1", 3, false), nb("nb-1", 3, true)], new Map())).toEqual([540, 660]);
  });

  it("no dealer back price on the card: the studio prices the line", async () => {
    expect(await dealerLineTotalsMdl([nb("nb-2", 3, true), nb("nb-2", 3, false)], new Map())).toEqual([null, 540]);
  });

  it("a staff «ручная цена» per piece wins (× pieces, not × files)", async () => {
    expect(await dealerLineTotalsMdl([nb("nb-2", 3, true, 200)], new Map())).toEqual([600]);
  });
});
