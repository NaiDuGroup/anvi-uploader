import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));

const sheetPapers = vi.hoisted(() => ({
  rows: [] as {
    id: string;
    name: string;
    gsm: number | null;
    sheetWidthCm: number;
    sheetHeightCm: number;
    dealerPricePerSheet: number;
    isActive: boolean;
    sortOrder: number;
  }[],
}));
vi.mock("@/lib/businessCard/sheetPaperStock", () => ({
  findSheetPapersPricing: vi.fn(async () => sheetPapers.rows),
}));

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

describe("dealerLineTotalsMdl — paper print from the paper price list", () => {
  const paperLine = (files: { copies: number; color: string; paperType?: string; pageCount?: number }[]) =>
    ({ input: { productType: "paper_print", files: files.map((f) => ({ fileName: "a.pdf", fileUrl: "u", ...f })) } }) as unknown as ResolvedAdminOrderLine;
  const paper = (name: string, gsm: number | null, dealer: number, extra: Partial<(typeof sheetPapers.rows)[number]> = {}) => ({
    id: name,
    name,
    gsm,
    sheetWidthCm: 22.5,
    sheetHeightCm: 32,
    dealerPricePerSheet: dealer,
    isActive: true,
    sortOrder: 0,
    ...extra,
  });

  it("colour A4 / A5 / A6 on the lightest paper with a dealer price (per printed side, pieces share a sheet)", async () => {
    sheetPapers.rows = [
      paper("A4+ 300gr", null, 8),
      paper("A4+ 105gr", null, 7),
      paper("A3+ самоклейка Fedrigoni", null, 24, { sheetWidthCm: 32, sheetHeightCm: 45 }),
      paper("Tintoretto 300g", 300, 36, { sheetWidthCm: 32, sheetHeightCm: 45 }),
    ];
    const totals = await dealerLineTotalsMdl(
      [
        paperLine([{ copies: 3, color: "color", paperType: "A4" }]),
        paperLine([{ copies: 5, color: "color", paperType: "A5" }]),
        paperLine([{ copies: 4, color: "color", paperType: "A6", pageCount: 2 }]),
      ],
      new Map(),
    );
    // A4: 3 sides × 7; A5: ceil(5/2)=3 × 7; A6: ceil(8/4)=2 × 7.
    expect(totals).toEqual([21, 21, 14]);
  });

  it("lines of one format pool across the order (one file per line on the server)", async () => {
    sheetPapers.rows = [paper("A4+ 105gr", 105, 7)];
    const totals = await dealerLineTotalsMdl(
      [paperLine([{ copies: 1, color: "color", paperType: "A6" }]), paperLine([{ copies: 1, color: "color", paperType: "A6" }])],
      new Map(),
    );
    expect(totals).toEqual([3.5, 3.5]);
    expect(dealerOrderTotalMdl(totals)).toBe(7);
  });

  it("black & white, A3 and larger, custom sizes stay unpriced (the studio prices them)", async () => {
    sheetPapers.rows = [paper("A4+ 105gr", 105, 7)];
    const totals = await dealerLineTotalsMdl(
      [
        paperLine([{ copies: 1, color: "bw", paperType: "A4" }]),
        paperLine([{ copies: 1, color: "color", paperType: "A1" }]),
        paperLine([{ copies: 1, color: "color", paperType: "A3" }]),
        paperLine([{ copies: 1, color: "color", paperType: "other:30x40" }]),
      ],
      new Map(),
    );
    expect(totals).toEqual([null, null, null, null]);
  });

  it("no regular paper with a dealer price: unpriced, never 0", async () => {
    sheetPapers.rows = [paper("A4+ 105gr", 105, 0), paper("A4+ 150gr", 150, 7, { isActive: false })];
    expect(await dealerLineTotalsMdl([paperLine([{ copies: 2, color: "color", paperType: "A4" }])], new Map())).toEqual([null]);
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
    sheetPapers.rows = [];
    const totals = await dealerStoredLineTotalsMdl([
      { productType: "custom_item", customItemData: { name: "Пазл", quantity: 3 }, manualUnitPriceMdl: 80, files: [] },
      { productType: "custom_item", customItemData: { name: "Подушка", quantity: 2 }, files: [] },
      { productType: "paper_print", files: [{ copies: 1, color: "color", paperType: "A1", pageCount: null }] },
      { productType: "uv_print", uvLineData: { pricing: { totalSellPriceMdl: 120 } }, files: [] },
    ]);
    expect(totals).toEqual([240, null, null, 120]);
  });
});
