import { describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";
import {
  mugPriceTiersInputSchema,
  reconcileMugPrices,
  updateMugCatalogItem,
} from "./mugCatalogWrite";
import type { MugVariantWithItem } from "./mugVariant";

const TIERS = [
  { minQty: 1, priceMdl: 120 },
  { minQty: 2, priceMdl: 90 },
  { minQty: 10, priceMdl: 70 },
];

describe("reconcileMugPrices", () => {
  it("leaves everything alone when neither price is in the patch", () => {
    expect(reconcileMugPrices({ priceTiers: TIERS }, {})).toEqual({});
  });

  it("a mug without tiers just takes the new retail price", () => {
    expect(reconcileMugPrices({ priceTiers: null }, { sellPrice: 95 })).toEqual({ sellPrice: 95 });
  });

  it("retail edit moves the «от 1» tier too", () => {
    expect(reconcileMugPrices({ priceTiers: TIERS }, { sellPrice: 130 })).toEqual({
      sellPrice: 130,
      priceTiers: [
        { minQty: 1, priceMdl: 130 },
        { minQty: 2, priceMdl: 90 },
        { minQty: 10, priceMdl: 70 },
      ],
    });
  });

  it("retail equal to the «от 1» tier writes no tiers", () => {
    expect(reconcileMugPrices({ priceTiers: TIERS }, { sellPrice: 120 })).toEqual({ sellPrice: 120 });
  });

  it("clearing retail keeps the tiers", () => {
    expect(reconcileMugPrices({ priceTiers: TIERS }, { sellPrice: null })).toEqual({ sellPrice: null });
  });

  it("saved tiers set retail to their «от 1» price, sorted, over a stale retail", () => {
    const out = reconcileMugPrices(
      { priceTiers: null },
      {
        sellPrice: 999,
        priceTiers: [
          { minQty: 10, priceMdl: 70 },
          { minQty: 1, priceMdl: 110 },
        ],
      },
    );
    expect(out).toEqual({
      sellPrice: 110,
      priceTiers: [
        { minQty: 1, priceMdl: 110 },
        { minQty: 10, priceMdl: 70 },
      ],
    });
  });

  it("an empty tier list clears the tiers and keeps the given retail", () => {
    expect(reconcileMugPrices({ priceTiers: TIERS }, { priceTiers: [], sellPrice: 100 })).toEqual({
      priceTiers: null,
      sellPrice: 100,
    });
    expect(reconcileMugPrices({ priceTiers: TIERS }, { priceTiers: null })).toEqual({ priceTiers: null });
  });
});

describe("mugPriceTiersInputSchema", () => {
  it("accepts an empty list and proper tiers", () => {
    expect(mugPriceTiersInputSchema.safeParse([]).success).toBe(true);
    expect(mugPriceTiersInputSchema.safeParse(TIERS).success).toBe(true);
  });

  it("rejects repeated quantities, a missing «от 1», zero prices and bad quantities", () => {
    expect(
      mugPriceTiersInputSchema.safeParse([
        { minQty: 1, priceMdl: 120 },
        { minQty: 1, priceMdl: 90 },
      ]).success,
    ).toBe(false);
    expect(mugPriceTiersInputSchema.safeParse([{ minQty: 2, priceMdl: 90 }]).success).toBe(false);
    expect(
      mugPriceTiersInputSchema.safeParse([
        { minQty: 1, priceMdl: 120 },
        { minQty: 5, priceMdl: 0 },
      ]).success,
    ).toBe(false);
    expect(mugPriceTiersInputSchema.safeParse([{ minQty: 0, priceMdl: 120 }]).success).toBe(false);
    expect(mugPriceTiersInputSchema.safeParse([{ minQty: 1.5, priceMdl: 120 }]).success).toBe(false);
  });
});

describe("updateMugCatalogItem prices", () => {
  function existing(priceTiers: unknown): MugVariantWithItem {
    return {
      id: "v1",
      itemId: "i1",
      options: { colorHex: "#ffffff" },
      priceTiers,
      sellPrice: new Prisma.Decimal(120),
      item: { id: "i1", attributes: {} },
    } as unknown as MugVariantWithItem;
  }

  function fakeTx(row: MugVariantWithItem) {
    const variantUpdates: Prisma.StockVariantUpdateInput[] = [];
    const tx = {
      stockItem: { update: async () => ({}) },
      stockVariant: {
        update: async ({ data }: { data: Prisma.StockVariantUpdateInput }) => {
          variantUpdates.push(data);
          return {};
        },
        findFirst: async () => row,
      },
    } as unknown as Prisma.TransactionClient;
    return { tx, variantUpdates };
  }

  it("retail edit on a tiered mug rewrites the «от 1» tier", async () => {
    const row = existing(TIERS);
    const { tx, variantUpdates } = fakeTx(row);
    await updateMugCatalogItem(tx, row, { sellPrice: 100 }, null);
    expect(variantUpdates).toHaveLength(1);
    expect(variantUpdates[0]!.sellPrice?.toString()).toBe("100");
    expect(variantUpdates[0]!.priceTiers).toEqual([
      { minQty: 1, priceMdl: 100 },
      { minQty: 2, priceMdl: 90 },
      { minQty: 10, priceMdl: 70 },
    ]);
  });

  it("tier save sets retail to the «от 1» price; empty list stores NULL", async () => {
    const row = existing(null);
    const { tx, variantUpdates } = fakeTx(row);
    await updateMugCatalogItem(tx, row, { priceTiers: TIERS }, null);
    expect(variantUpdates[0]!.sellPrice?.toString()).toBe("120");
    expect(variantUpdates[0]!.priceTiers).toEqual(TIERS);

    await updateMugCatalogItem(tx, existing(TIERS), { priceTiers: [] }, null);
    expect(variantUpdates[1]!.priceTiers).toBe(Prisma.DbNull);
    expect(variantUpdates[1]!.sellPrice).toBeUndefined();
  });

  it("a mug without tiers keeps tiers untouched on a retail edit", async () => {
    const row = existing(null);
    const { tx, variantUpdates } = fakeTx(row);
    await updateMugCatalogItem(tx, row, { sellPrice: 80 }, null);
    expect(variantUpdates[0]!.sellPrice?.toString()).toBe("80");
    expect(variantUpdates[0]!).not.toHaveProperty("priceTiers");
  });
});
