import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/businessCard/sheetPaperStock", () => ({
  findSheetPaperPricing: vi.fn(async () => ({
    id: "paper-sticker",
    name: "Самоклейка Fedrigoni",
    isActive: true,
    sheetWidthCm: 32,
    sheetHeightCm: 45,
    costPerSheet: 5,
    retailPricePerSheet: 0,
    dealerPricePerSheet: 0,
    avgCostPerSheet: 4,
  })),
}));
vi.mock("@/lib/accounting/accountingSettings", () => ({
  getOrCreateAccountingSettings: vi.fn(async () => ({ productionCosts: {} })),
}));

import { resolveAdminOrderLineProducts } from "@/lib/adminOrderCreateHelpers";
import type { AdminOrderLineInput } from "@/lib/validations";

/** Prod #12112 as one pack; the copies sent do not match the sheets (a stale tab, a typo). */
function packLine(quantityMode: "sheets" | "pieces", copies: number[]): AdminOrderLineInput {
  const sizes = [30, 40, 40, 30];
  return {
    productType: "sticker_sheet",
    sheetPaperId: "paper-sticker",
    quantity: copies.reduce((s, c) => s + c, 0),
    customerType: "retail",
    sticker: { shape: "circle", widthMm: 30, heightMm: 30, cut: true, format: "A4+", quantityMode, pooled: true },
    files: copies.map((c, i) => ({
      fileName: `stickere_${sizes[i]! / 10}x${sizes[i]! / 10}_cm_5_foi_A4.png`,
      fileUrl: `uploads/${i}.png`,
      copies: c,
      color: "color" as const,
      paperType: "business_card_front",
      stickerSize: { widthMm: sizes[i]!, heightMm: sizes[i]! },
    })),
  } as AdminOrderLineInput;
}

describe("server: a sticker pack «листов» is laid out and priced from its sheets", () => {
  it("prod #12112: 400 lei, 20 A4+; the files get sheets × per sheet even when other pieces were sent", async () => {
    const r = await resolveAdminOrderLineProducts(packLine("sheets", [231, 120, 100, 230]));
    const data = r.businessCardExtras!.businessCardLineData as unknown as { quantity: number; sheetsUsed: number; totalSellPriceMdl: number; stickerSheet: { quantityMode: string } };
    expect(r.input.files.map((f) => f.copies)).toEqual([276, 120, 120, 230]);
    expect(r.input.quantity).toBe(746);
    expect([data.quantity, data.sheetsUsed, data.stickerSheet.quantityMode]).toEqual([746, 22, "sheets"]);
    const exact = await resolveAdminOrderLineProducts(packLine("sheets", [230, 120, 120, 230]));
    const exactData = exact.businessCardExtras!.businessCardLineData as unknown as { sheetsUsed: number; totalSellPriceMdl: number };
    expect(exact.input.files.map((f) => f.copies)).toEqual([230, 120, 120, 230]);
    expect([exactData.sheetsUsed, exactData.totalSellPriceMdl]).toEqual([20, 400]);
  });

  it("«штук»: the sent pieces stand", async () => {
    const r = await resolveAdminOrderLineProducts(packLine("pieces", [231, 120, 100, 230]));
    expect(r.input.files.map((f) => f.copies)).toEqual([231, 120, 100, 230]);
    expect(r.input.quantity).toBe(681);
  });
});
