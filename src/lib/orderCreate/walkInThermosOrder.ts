import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { GUEST_PRODUCT_MAX_QUANTITY, isValidOrderPhone } from "@/lib/guestOrderLimits";
import { toOrderPriceDecimal } from "@/lib/orderPriceDecimal";
import { THERMOS_CATEGORY_CODE } from "@/lib/orderTypeHint/orderTypeHint";
import { WALK_IN_THERMOS_TYPE, isWalkInThermosVariant, walkInThermosZone } from "@/lib/thermos/walkInThermos";
import { stockItemPrintArea } from "@/lib/uv/stockItems";
import { UV_DTF_WHITE_LAYERS, UV_MAX_PIECES, uvZoneFilePaperType } from "@/lib/uv/uvConstants";
import { uvLineInputSchema } from "@/lib/uv/uvLineInput";
import { parseUvPrintNorms } from "@/lib/uv/uvPrintNorms";
import { buildOrderDenormalizedScalars, computeOrderProductTypeForAdmin } from "@/lib/adminOrderCreateHelpers";
import { isOrderUploadKey, orderConsentSchema, submitIdSchema, type AdminOrderLineInput } from "@/lib/validations";
import { assertArtworkOfLines } from "@/lib/files/lineArtworkServer";
import { createOrderWithResolvedLines, resolveOrderLines } from "./orderLines";

/**
 * «Термос» of the walk-in page: `POST /api/orders` with `productType:
 * "thermos"`. The body names a colour, a quantity and one uploaded file;
 * everything else is the server's — the variant must be one of the product's
 * colours in the stock category `thermoses`, the size, white and varnish come
 * from the item card and the price from the catalog (print included). The
 * result is the `uv_print` line staff create, so stock, board, price, edit and
 * cancellation work as for any other. Unknown fields (a price, a size, zones)
 * are refused.
 */
export const walkInThermosOrderSchema = z
  .object({
    productType: z.literal(WALK_IN_THERMOS_TYPE),
    submitId: submitIdSchema.optional(),
    phone: z.string().trim().min(8).max(200).optional(),
    notes: z.string().max(500).optional(),
    thermosVariantId: z.string().uuid(),
    quantity: z.number().int().min(1).max(UV_MAX_PIECES),
    file: z
      .object({
        fileName: z.string().trim().min(1).max(255),
        fileUrl: z.string().refine(isOrderUploadKey, { message: "invalid_file_key" }),
      })
      .strict(),
    consent: orderConsentSchema.optional(),
  })
  .strict();

export type WalkInThermosOrder = z.infer<typeof walkInThermosOrderSchema>;

export function isWalkInThermosBody(body: unknown): boolean {
  return body != null && typeof body === "object" && (body as { productType?: unknown }).productType === WALK_IN_THERMOS_TYPE;
}

/** Extra limits of a caller without a session, the same as for the pen (`guestOrderFieldIssues`). */
export function walkInThermosGuestIssues(body: WalkInThermosOrder): string[] {
  return [
    ...(body.phone !== undefined && !isValidOrderPhone(body.phone) ? ["phone"] : []),
    ...(body.quantity > GUEST_PRODUCT_MAX_QUANTITY ? ["quantity"] : []),
  ];
}

export interface WalkInThermosContact {
  /** `OrderSubmission.publicToken`. */
  publicToken: string;
  phone: string;
  clientId: string | null | undefined;
  clientName: string | null | undefined;
  /** Cabinet user; null for a guest (or staff filling the page in for one). */
  customerId: string | null;
  isDealer: boolean;
  consent: { consentAt: Date; consentVersion: string } | null;
}

/** The created order, or null when the colour is not one that can be ordered here. */
export async function createWalkInThermosOrder(
  body: WalkInThermosOrder,
  contact: WalkInThermosContact,
): Promise<{ id: string; orderNumber: number; publicToken: string | null } | null> {
  const variant = await prisma.stockVariant.findFirst({
    where: { id: body.thermosVariantId, isActive: true, item: { isActive: true, category: { code: THERMOS_CATEGORY_CODE, isActive: true } } },
    select: { id: true, sku: true, item: { select: { sku: true, attributes: true } } },
  });
  if (!variant || !isWalkInThermosVariant(variant.item.sku, variant.sku)) return null;

  const norms = parseUvPrintNorms(variant.item.attributes);
  const line: AdminOrderLineInput = {
    productType: "uv_print",
    customerType: contact.isDealer ? "dealer" : "retail",
    uv: uvLineInputSchema.parse({
      source: "stock",
      ...(norms.transfer ? { technique: "transfer" } : {}),
      variantId: variant.id,
      quantity: body.quantity,
      zones: [walkInThermosZone(stockItemPrintArea(variant.item.attributes), norms.transfer ? { ...norms, whiteLayers: UV_DTF_WHITE_LAYERS } : norms)],
    }),
    files: [{ ...body.file, copies: body.quantity, color: "color", paperType: uvZoneFilePaperType("main") }],
  };
  const { resolved } = await resolveOrderLines([line]);
  await assertArtworkOfLines(resolved, { strict: !contact.isDealer });
  const pricing = resolved[0]!.uvExtras!.uvLineData.pricing;
  // No price on the card: the studio sets it, as for a pen without one.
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
