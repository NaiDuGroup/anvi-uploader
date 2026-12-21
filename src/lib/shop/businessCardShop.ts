import { AdminOrderResolveError, resolveSheetProductLine } from "@/lib/adminOrderCreateHelpers";
import { prisma } from "@/lib/prisma";
import { getOrCreateAccountingSettings } from "@/lib/accounting/accountingSettings";
import { parsePostcardSettings } from "@/lib/postcard/postcard";
import { isA3NativePaper } from "@/lib/businessCard/a3NativePaper";
import { sheetPaperGsm } from "@/lib/businessCard/defaultSheetPaper";
import type { PublicBusinessCardLineInput } from "@/lib/publicQuote/publicQuoteSchema";
import {
  SHOP_BC_PAPER_GSM,
  SHOP_BC_PRESET_ID,
  isShopBcPack,
  isShopBcSides,
  shopBcFitOf,
  shopBcTotalMdl,
} from "@/lib/storefront/businessCards";

/**
 * Storefront business-card pack → the studio's sheet-product line. Used by
 * the public quote and by the checkout, so the quoted price is exactly the
 * one stored on the order line.
 */

export interface ShopPaperRow {
  id: string;
  name: string;
  gsm: number | null;
  /** Sheet size: A3+-only papers (`isA3NativePaper`) are never picked for the shop. */
  sheetWidthCm?: number | { toString(): string } | null;
  sheetHeightCm?: number | { toString(): string } | null;
}

/** The default business-card paper among the active ones (first by sort order); null when none weighs 350 g. */
export function pickShopBusinessCardPaper(papers: readonly ShopPaperRow[]): ShopPaperRow | null {
  return papers.find((p) => sheetPaperGsm(p) === SHOP_BC_PAPER_GSM && !isA3NativePaper(p)) ?? null;
}

async function findShopBusinessCardPaper(): Promise<(ShopPaperRow & { retailPricePerSheet: number }) | null> {
  const papers = await prisma.sheetPaper.findMany({
    where: { isActive: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: { id: true, name: true, gsm: true, sheetWidthCm: true, sheetHeightCm: true, retailPricePerSheet: true },
  });
  const paper = pickShopBusinessCardPaper(papers);
  return papers.find((p) => p.id === paper?.id) ?? null;
}

/**
 * Resolve a `pricing: "shopPack"` line: the default paper, 90×50, the pack
 * as the run and the shop price at that paper's rate. Throws {@link AdminOrderResolveError}.
 */
export async function resolveShopBusinessCardLine(line: PublicBusinessCardLineInput) {
  const opts = { lamination: line.lamination ?? null, corners: line.corners ?? null };
  if (!isShopBcPack(line.quantity) || !isShopBcSides(line.sides)) throw new AdminOrderResolveError("bc_shop_pack");
  const paper = await findShopBusinessCardPaper();
  if (!paper) throw new AdminOrderResolveError("bc_paper_not_found");
  const acct = await getOrCreateAccountingSettings();
  const total = shopBcTotalMdl(line.quantity, line.sides, opts, {
    paperRetailRate: { [SHOP_BC_PAPER_GSM]: Number(paper.retailPricePerSheet) },
    postcard: parsePostcardSettings((acct.productionCosts as Record<string, unknown> | null)?.postcard),
  });
  // A paper without a price is no paper to sell on.
  if (total == null) throw new AdminOrderResolveError("bc_paper_not_found");
  const resolved = await resolveSheetProductLine({
    productType: "business_card",
    sheetPaperId: paper.id,
    quantity: line.quantity,
    sides: line.sides,
    cardPresetId: SHOP_BC_PRESET_ID,
    customerType: "retail",
    shopPack: { totalSellPriceMdl: total },
  });
  const finishing = {
    ...(line.lamination ? { lamination: line.lamination } : {}),
    ...(line.corners ? { roundedCorners: true } : {}),
  };
  // The imposition crops / fits each face as the customer chose (default: crop to fill).
  return {
    ...resolved,
    businessCardLineData: {
      ...resolved.businessCardLineData,
      artworkFit: shopBcFitOf(line),
      ...(Object.keys(finishing).length ? { shopFinishing: finishing } : {}),
    },
  };
}
