import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * «Набор» C on the server: the set item's colour variant is resolved for the
 * stock line (its SKU = what is written off), print lines get the set price
 * split, the stock line 0; a stock UV item as the thermos is refused.
 */
vi.mock("server-only", () => ({}));
const findMany = vi.fn();
vi.mock("@/lib/prisma", () => ({ prisma: { stockVariant: { findMany: (...a: unknown[]) => findMany(...a) } } }));
let storedTemplates: unknown = null;
vi.mock("@/lib/accounting/accountingSettings", () => ({
  getOrCreateAccountingSettings: async () => ({ giftSetTemplates: storedTemplates }),
  invalidateAccountingSettings: () => {},
}));

import type { ResolvedAdminOrderLine } from "@/lib/adminOrderCreateHelpers";
import { DEFAULT_GIFT_SET_TEMPLATES } from "./giftSet";
import { applyGiftSetsToResolved } from "./giftSetServer";

const VAR = "11111111-1111-4111-8111-111111111111";
const variant = { id: VAR, sku: "GIFT-SET-THERMOS-BLACK", label: "чёрный", options: { color: "чёрный", colorHex: "#1f2937" }, item: { sku: "GIFT-SET-THERMOS" } };

beforeEach(() => {
  storedTemplates = null;
  findMany.mockReset();
  findMany.mockImplementation(async (args: { where: { id?: { in: string[] }; sku?: { in: string[] } } }) => {
    if (args.where.id) return args.where.id.in.includes(VAR) ? [variant] : [];
    if (args.where.sku) return args.where.sku.in.includes(variant.sku) ? [{ id: VAR, sku: variant.sku }] : [];
    return [];
  });
});

const set = (role: "ready" | "box", zoneId?: string) => ({
  groupId: "g",
  templateId: "pen_notebook_thermos",
  quantity: 2,
  role,
  ...(zoneId ? { zoneId } : {}),
  readyVariantId: VAR,
});
const file = { fileName: "a.png", fileUrl: "k", copies: 2, color: "color" };
const uvData = (source: "client" | "stock") => ({
  source,
  quantity: 2,
  ...(source === "client" ? { clientItem: { description: "x" } } : {}),
  zones: [],
  pricing: { totalSellPriceMdl: 1 },
  costs: { totalCostMdl: 10 },
});

function lines(thermosSource: "client" | "stock" = "client", withUnit = true): ResolvedAdminOrderLine[] {
  const out = [
    { input: { productType: "uv_print", set: set("ready", "thermos"), uv: { source: thermosSource, quantity: 2 }, files: [file] }, uvExtras: { uvLineData: uvData(thermosSource) } },
    { input: { productType: "notebook", set: set("ready", "notebook"), notebookOther: true, files: [file] }, notebookExtras: { stockVariantId: null } },
    { input: { productType: "pen", set: set("ready", "pen"), penOther: true, files: [file] }, penExtras: { stockVariantId: null } },
    ...(withUnit ? [{ input: { productType: "set_box", set: set("box"), quantity: 2, files: [] } }] : []),
  ];
  return out as unknown as ResolvedAdminOrderLine[];
}

describe("applyGiftSetsToResolved — set C with its stock line", () => {
  it("print lines carry 311 / 189 / 100 per set; the stock line writes off the colour variant at 0", async () => {
    const r = lines();
    await applyGiftSetsToResolved(r, { allowManualPrice: false });
    expect((r[0]!.uvExtras!.uvLineData as unknown as { pricing: { totalSellPriceMdl: number } }).pricing.totalSellPriceMdl).toBe(622);
    expect(r[1]!.manualUnitPriceMdl).toBe(189);
    expect(r[2]!.manualUnitPriceMdl).toBe(100);
    expect(r[3]!.manualUnitPriceMdl).toBeNull();
    expect(r[3]!.setBoxExtras).toEqual({ stockVariantId: VAR });
    expect(r[3]!.giftSetExtras!.setData).toMatchObject({ role: "box", boxSku: "GIFT-SET-THERMOS-BLACK", lineTotalMdl: 0, readyColourLabel: "чёрный" });
    // Nothing hidden on the print lines.
    for (const i of [0, 1, 2]) {
      expect(r[i]!.giftSetExtras!.setData.boxSku).toBeNull();
      expect(r[i]!.giftSetExtras!.setData.setItemSku ?? null).toBeNull();
    }
    expect((r[1]!.notebookExtras!.notebookProductSnapshot as { nameRu: string }).nameRu).toBe("Блокнот из набора · чёрный");
  });

  it("prices the set by the colour variant's stock card: dealer 310, retail 600 (#12193)", async () => {
    const priced = { ...variant, sellPrice: { toString: () => "600" }, dealerPrice: { toString: () => "310" }, priceTiers: null };
    findMany.mockImplementation(async (args: { where: { id?: { in: string[] }; sku?: { in: string[] } } }) => {
      if (args.where.id) return [priced];
      if (args.where.sku) return [{ id: VAR, sku: variant.sku }];
      return [];
    });
    const dealer = lines();
    for (const l of dealer) (l.input as { customerType?: string }).customerType = "dealer";
    await applyGiftSetsToResolved(dealer, { allowManualPrice: false });
    expect(dealer[0]!.giftSetExtras!.setData).toMatchObject({ unitPriceMdl: 310, priceSource: "dealer", customerType: "dealer" });
    const total = (r: ResolvedAdminOrderLine[]) =>
      (r[0]!.uvExtras!.uvLineData as unknown as { pricing: { totalSellPriceMdl: number } }).pricing.totalSellPriceMdl +
      (r[1]!.manualUnitPriceMdl ?? 0) * 2 +
      (r[2]!.manualUnitPriceMdl ?? 0) * 2;
    expect(total(dealer)).toBe(620);
    const retail = lines();
    await applyGiftSetsToResolved(retail, { allowManualPrice: false });
    expect(retail[0]!.giftSetExtras!.setData).toMatchObject({ unitPriceMdl: 600, priceSource: "retail" });
    expect(total(retail)).toBe(1200);
  });

  it("refuses a stock UV item as the thermos (no arbitrary stock item through the thermos line)", async () => {
    await expect(applyGiftSetsToResolved(lines("stock"), { allowManualPrice: false })).rejects.toMatchObject({ message: "gift_set_item_mismatch" });
  });

  it("refuses a C set without its stock line (old 3-line shape)", async () => {
    await expect(applyGiftSetsToResolved(lines("client", false), { allowManualPrice: false })).rejects.toMatchObject({ message: "gift_set_box_mismatch" });
  });

  it("refuses a stock line whose variant is not the template's set item", async () => {
    const r = lines();
    (r[3]!.input.set as { readyVariantId: string }).readyVariantId = "22222222-2222-4222-8222-222222222222";
    await expect(applyGiftSetsToResolved(r, { allowManualPrice: false })).rejects.toMatchObject({ message: "gift_set_item_mismatch" });
  });
});

describe("applyGiftSetsToResolved — sold-out colours", () => {
  const sellOut = (...skus: string[]): void => {
    storedTemplates = DEFAULT_GIFT_SET_TEMPLATES.map((t) => (t.kind === "ready" ? { ...t, soldOutSkus: skus } : t));
  };
  const saved = (variantId: string, quantity: number) => new Map([["g", { variantId, quantity }]]);

  it("refuses a new set in a sold-out colour, for staff and dealers", async () => {
    sellOut("GIFT-SET-THERMOS-BLACK");
    for (const allowManualPrice of [true, false]) {
      await expect(applyGiftSetsToResolved(lines(), { allowManualPrice })).rejects.toMatchObject({ message: "gift_set_colour_sold_out" });
    }
  });

  it("another colour marked: the order goes in", async () => {
    sellOut("GIFT-SET-THERMOS-GOLD");
    await expect(applyGiftSetsToResolved(lines(), { allowManualPrice: false })).resolves.toBeUndefined();
  });

  it("edit: the saved colour stays, a switch to it or more sets are refused", async () => {
    sellOut("GIFT-SET-THERMOS-BLACK");
    const edit = (storedReady: ReturnType<typeof saved>) => applyGiftSetsToResolved(lines(), { allowManualPrice: true, storedReady });
    await expect(edit(saved(VAR, 2))).resolves.toBeUndefined();
    await expect(edit(saved(VAR, 5))).resolves.toBeUndefined();
    await expect(edit(saved(VAR, 1))).rejects.toMatchObject({ message: "gift_set_sold_out_quantity" });
    await expect(edit(saved("22222222-2222-4222-8222-222222222222", 2))).rejects.toMatchObject({ message: "gift_set_colour_sold_out" });
    // Saved in another set of the order: does not cover this one.
    await expect(edit(new Map([["other", { variantId: VAR, quantity: 9 }]]))).rejects.toMatchObject({ message: "gift_set_colour_sold_out" });
  });
});
