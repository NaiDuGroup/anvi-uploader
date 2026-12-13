import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { GUEST_PRODUCT_MAX_QUANTITY, isValidOrderPhone } from "@/lib/guestOrderLimits";
import { toOrderPriceDecimal } from "@/lib/orderPriceDecimal";
import { pillowFilesProblem } from "@/lib/pillow/pillowArtwork";
import { WALK_IN_PILLOW_TYPE, isWalkInPillowItem } from "@/lib/pillow/walkInPillow";
import {
  PILLOWS_CATEGORY_CODE,
  SUBLIMATION_FILE_PAPER_TYPE,
  SUBLIMATION_MAX_PIECES,
  SUBLIMATION_PRODUCT_TYPE,
  SUBLIMATION_SIDES,
  sublimationSideFilePaperType,
} from "@/lib/sublimation/sublimationConstants";
import { SublimationLineError } from "@/lib/sublimation/sublimationLineCalc";
import { AdminOrderResolveError, buildOrderDenormalizedScalars, computeOrderProductTypeForAdmin } from "@/lib/adminOrderCreateHelpers";
import { isOrderUploadKey, orderConsentSchema, submitIdSchema, type AdminOrderLineInput } from "@/lib/validations";
import { createOrderWithResolvedLines, resolveOrderLines, type ResolvedOrderLines } from "./orderLines";
import type { WalkInThermosContact } from "./walkInThermosOrder";

/**
 * «Подушка» of the walk-in page: `POST /api/orders` with `productType:
 * "pillow"`. The body names a cover, a quantity and one uploaded file per
 * printed side (front; back too = printed on both sides). Everything else is
 * the server's: the cover must be one of the product's, the print size, the
 * insert and the price (second side included) come from the stock card. The
 * result is the `sublimation_print` line staff create, so stock, the A3 print
 * sheets, edit and cancellation work as for any other. Unknown fields (a
 * price, a size) are refused.
 */
export const walkInPillowOrderSchema = z
  .object({
    productType: z.literal(WALK_IN_PILLOW_TYPE),
    submitId: submitIdSchema.optional(),
    phone: z.string().trim().min(8).max(200).optional(),
    notes: z.string().max(500).optional(),
    pillowVariantId: z.string().uuid(),
    quantity: z.number().int().min(1).max(SUBLIMATION_MAX_PIECES),
    files: z
      .array(
        z
          .object({
            side: z.enum(SUBLIMATION_SIDES),
            fileName: z.string().trim().min(1).max(255),
            fileUrl: z.string().refine(isOrderUploadKey, { message: "invalid_file_key" }),
          })
          .strict(),
      )
      .min(1)
      .max(2)
      // One picture for the front, at most one for the back.
      .refine((files) => pillowFilesProblem(files.length === 2 ? 2 : 1, files.map((f) => ({ ...f, fileKey: f.fileUrl }))) === null, { message: "pillow_files" }),
    consent: orderConsentSchema.optional(),
  })
  .strict();

export type WalkInPillowOrder = z.infer<typeof walkInPillowOrderSchema>;

export function isWalkInPillowBody(body: unknown): boolean {
  return body != null && typeof body === "object" && (body as { productType?: unknown }).productType === WALK_IN_PILLOW_TYPE;
}

/** Extra limits of a caller without a session, the same as for the pen (`guestOrderFieldIssues`). */
export function walkInPillowGuestIssues(body: WalkInPillowOrder): string[] {
  return [
    ...(body.phone !== undefined && !isValidOrderPhone(body.phone) ? ["phone"] : []),
    ...(body.quantity > GUEST_PRODUCT_MAX_QUANTITY ? ["quantity"] : []),
  ];
}

/** The created order, or null when the cover (or its back) cannot be ordered here. */
export async function createWalkInPillowOrder(
  body: WalkInPillowOrder,
  contact: WalkInThermosContact,
): Promise<{ id: string; orderNumber: number; publicToken: string | null } | null> {
  const variant = await prisma.stockVariant.findFirst({
    where: { id: body.pillowVariantId, isActive: true, item: { isActive: true, category: { code: PILLOWS_CATEGORY_CODE, isActive: true } } },
    select: { id: true, item: { select: { sku: true } } },
  });
  if (!variant || !isWalkInPillowItem(variant.item.sku)) return null;

  const twoSided: boolean = body.files.length === 2;
  const line: AdminOrderLineInput = {
    productType: SUBLIMATION_PRODUCT_TYPE,
    customerType: contact.isDealer ? "dealer" : "retail",
    sublimation: { source: "stock", variantId: variant.id, quantity: body.quantity, ...(twoSided ? { sides: 2 as const } : {}) },
    files: SUBLIMATION_SIDES.flatMap((side) => body.files.filter((f) => f.side === side)).map((f) => ({
      fileName: f.fileName,
      fileUrl: f.fileUrl,
      copies: body.quantity,
      color: "color" as const,
      paperType: twoSided ? sublimationSideFilePaperType(f.side) : SUBLIMATION_FILE_PAPER_TYPE,
    })),
  };
  let lines: ResolvedOrderLines;
  try {
    lines = await resolveOrderLines([line]);
  } catch (e) {
    // The back of a cover without a second-side price, a card without a price.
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
