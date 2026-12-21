import "server-only";
import { prisma } from "@/lib/prisma";
import { assertArtworkOfLines } from "@/lib/files/lineArtworkServer";
import { toOrderPriceDecimal } from "@/lib/orderPriceDecimal";
import { SUBLIMATION_FILE_PAPER_TYPE, SUBLIMATION_PRODUCT_TYPE } from "@/lib/sublimation/sublimationConstants";
import { SublimationLineError } from "@/lib/sublimation/sublimationLineCalc";
import { AdminOrderResolveError, buildOrderDenormalizedScalars, computeOrderProductTypeForAdmin } from "@/lib/adminOrderCreateHelpers";
import type { AdminOrderLineInput } from "@/lib/validations";
import { createOrderWithResolvedLines, resolveOrderLines, type ResolvedOrderLines } from "./orderLines";
import type { WalkInThermosContact } from "./walkInThermosOrder";

/** One flat sublimation blank ordered on a walk-in page (`/puzzle`, `/mousepad`), its body already checked. */
export interface WalkInFlatOrder {
  variantId: string;
  quantity: number;
  notes?: string;
  file: { fileName: string; fileUrl: string };
}

export interface WalkInFlatOrderAnswer {
  id: string;
  orderNumber: number;
  publicToken: string | null;
}

/**
 * The `sublimation_print` line staff create: size and price from the stock
 * card, so stock, the board sheets, edit and cancellation work as for any
 * other. Null when this blank cannot be ordered here. A file that is not the
 * print's exact size is refused where the product has that rule (mouse pads;
 * `ArtworkSizeError`).
 */
export async function createWalkInFlatOrder(
  body: WalkInFlatOrder,
  contact: WalkInThermosContact,
  product: { categoryCode: string; onSale: (item: { sku: string; shopListing: unknown }) => boolean },
): Promise<WalkInFlatOrderAnswer | null> {
  const variant = await prisma.stockVariant.findFirst({
    where: { id: body.variantId, isActive: true, item: { isActive: true, category: { code: product.categoryCode, isActive: true } } },
    select: { id: true, item: { select: { sku: true, shopListing: true } } },
  });
  if (!variant || !product.onSale(variant.item)) return null;

  const line: AdminOrderLineInput = {
    productType: SUBLIMATION_PRODUCT_TYPE,
    customerType: contact.isDealer ? "dealer" : "retail",
    sublimation: { source: "stock", variantId: variant.id, quantity: body.quantity },
    files: [{ fileName: body.file.fileName, fileUrl: body.file.fileUrl, copies: body.quantity, color: "color" as const, paperType: SUBLIMATION_FILE_PAPER_TYPE }],
  };
  let lines: ResolvedOrderLines;
  try {
    lines = await resolveOrderLines([line]);
  } catch (e) {
    // A card without a price or without its print file.
    if (e instanceof AdminOrderResolveError || e instanceof SublimationLineError) return null;
    throw e;
  }
  const { resolved } = lines;
  await assertArtworkOfLines(resolved, { strict: !contact.isDealer });
  const pricing = resolved[0]!.sublimationExtras!.sublimationLineData.pricing;
  // No price for this caller (a dealer before the studio set one): the studio prices it.
  const total: number | null = !pricing.priceNotSet && pricing.totalSellPriceMdl > 0 ? pricing.totalSellPriceMdl : null;

  const order = await createOrderWithResolvedLines({
    order: {
      phone: contact.phone,
      notes: body.notes,
      ...buildOrderDenormalizedScalars(computeOrderProductTypeForAdmin(resolved), resolved),
      ...(total != null ? { price: toOrderPriceDecimal(total) ?? undefined } : {}),
      status: contact.isDealer ? "SENT_TO_WORKSHOP" : "NEW",
      isWorkshop: contact.isDealer,
      ...(contact.customerId
        ? { createdBy: contact.customerId, ...(contact.isDealer ? { sentToWorkshopBy: contact.customerId } : {}) }
        : {}),
      ...(contact.clientName ? { clientName: contact.clientName } : {}),
      clientId: contact.clientId ?? undefined,
      publicToken: contact.publicToken,
      expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
      ...(contact.consent ?? {}),
    },
    resolved,
    actorId: contact.customerId,
  });
  return { id: order.id, orderNumber: order.orderNumber, publicToken: order.publicToken };
}
