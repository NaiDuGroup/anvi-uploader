import "server-only";
import { z } from "zod";
import { GUEST_PRODUCT_MAX_QUANTITY, isValidOrderPhone } from "@/lib/guestOrderLimits";
import { pillowFilesProblem } from "@/lib/pillow/pillowArtwork";
import { WALK_IN_PUZZLE_TYPE, isWalkInPuzzleItem } from "@/lib/puzzle/walkInPuzzle";
import { PUZZLES_CATEGORY_CODE, SUBLIMATION_MAX_PIECES } from "@/lib/sublimation/sublimationConstants";
import { isOrderUploadKey, orderConsentSchema, submitIdSchema } from "@/lib/validations";
import { createWalkInFlatOrder, type WalkInFlatOrderAnswer } from "./walkInFlatOrder";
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
export function walkInPuzzleGuestIssues(body: Pick<WalkInPuzzleOrder, "phone" | "quantity">): string[] {
  return [
    ...(body.phone !== undefined && !isValidOrderPhone(body.phone) ? ["phone"] : []),
    ...(body.quantity > GUEST_PRODUCT_MAX_QUANTITY ? ["quantity"] : []),
  ];
}

/** The created order, or null when this puzzle cannot be ordered here. */
export function createWalkInPuzzleOrder(body: WalkInPuzzleOrder, contact: WalkInThermosContact): Promise<WalkInFlatOrderAnswer | null> {
  return createWalkInFlatOrder({ ...body, variantId: body.puzzleVariantId }, contact, {
    categoryCode: PUZZLES_CATEGORY_CODE,
    onSale: (item) => isWalkInPuzzleItem(item.sku),
  });
}
