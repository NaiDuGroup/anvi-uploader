import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { GUEST_PRODUCT_MAX_QUANTITY, isValidOrderPhone } from "@/lib/guestOrderLimits";
import { toOrderPriceDecimal } from "@/lib/orderPriceDecimal";
import { pillowFilesProblem } from "@/lib/pillow/pillowArtwork";
import { WALK_IN_PUZZLE_TYPE, isWalkInPuzzleItem } from "@/lib/puzzle/walkInPuzzle";
import { PUZZLES_CATEGORY_CODE, SUBLIMATION_FILE_PAPER_TYPE, SUBLIMATION_MAX_PIECES, SUBLIMATION_PRODUCT_TYPE } from "@/lib/sublimation/sublimationConstants";
import { SublimationLineError } from "@/lib/sublimation/sublimationLineCalc";
import { AdminOrderResolveError, buildOrderDenormalizedScalars, computeOrderProductTypeForAdmin } from "@/lib/adminOrderCreateHelpers";
import { isOrderUploadKey, orderConsentSchema, submitIdSchema, type AdminOrderLineInput } from "@/lib/validations";
import { createOrderWithResolvedLines, resolveOrderLines, type ResolvedOrderLines } from "./orderLines";
import type { WalkInThermosContact } from "./walkInThermosOrder";

/**
 * «Пазл» of the walk-in page: `POST /api/orders` with `productType: "puzzle"`.
 * The body names the puzzle, a quantity and the one print file the constructor
 * made (the exact print file of the card). Everything else is the server's: the
 * puzzle must be the product's (never a staff / dealer format), the print file
 * size and the price come from the stock card. The result is the
 * `sublimation_print` line staff create, so stock, the «Пазлы» sheets, edit and
 * cancellation work as for any other. Unknown fields (a price, a size) are refused.
 */
export const walkInPuzzleOrderSchema = z
  .object({
    productType: z.literal(WALK_IN_PUZZLE_TYPE),
    submitId: submitIdSchema.optional(),
    phone: z.string().trim().min(8).max(200).optional(),
    notes: z.string().max(500).optional(),
    puzzleVariantId: z.string().uuid(),
    quantity: z.number().int().min(1).max(SUBLIMATION_MAX_PIECES),
    file: z
      .object({
        fileName: z.string().trim().min(1).max(255),
        fileUrl: z.string().refine(isOrderUploadKey, { message: "invalid_file_key" }),
      })
      .strict()
      // A picture: the sheets lay out pictures only.
      .refine((f) => pillowFilesProblem(1, [{ ...f, fileKey: f.fileUrl }]) === null, { message: "puzzle_file" }),
    consent: orderConsentSchema.optional(),
  })
  .strict();

export type WalkInPuzzleOrder = z.infer<typeof walkInPuzzleOrderSchema>;

export function isWalkInPuzzleBody(body: unknown): boolean {
  return body != null && typeof body === "object" && (body as { productType?: unknown }).productType === WALK_IN_PUZZLE_TYPE;
}

/** Extra limits of a caller without a session, the same as for the pillow. */
export function walkInPuzzleGuestIssues(body: WalkInPuzzleOrder): string[] {
  return [
    ...(body.phone !== undefined && !isValidOrderPhone(body.phone) ? ["phone"] : []),
    ...(body.quantity > GUEST_PRODUCT_MAX_QUANTITY ? ["quantity"] : []),
  ];
}

/** The created order, or null when this puzzle cannot be ordered here. */
export async function createWalkInPuzzleOrder(
  body: WalkInPuzzleOrder,
  contact: WalkInThermosContact,
): Promise<{ id: string; orderNumber: number; publicToken: string | null } | null> {
  const variant = await prisma.stockVariant.findFirst({
    where: { id: body.puzzleVariantId, isActive: true, item: { isActive: true, category: { code: PUZZLES_CATEGORY_CODE, isActive: true } } },
    select: { id: true, item: { select: { sku: true } } },
  });
  if (!variant || !isWalkInPuzzleItem(variant.item.sku)) return null;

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
