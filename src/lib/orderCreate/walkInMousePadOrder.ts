import "server-only";
import { z } from "zod";
import { WALK_IN_MOUSE_PAD_TYPE, isMousePadOnSale } from "@/lib/mousePad/walkInMousePad";
import { MOUSE_PADS_CATEGORY_CODE } from "@/lib/sublimation/sublimationConstants";
import { createWalkInFlatOrder, type WalkInFlatOrderAnswer } from "./walkInFlatOrder";
import { walkInPuzzleGuestIssues, walkInPuzzleOrderSchema } from "./walkInPuzzleOrder";
import type { WalkInThermosContact } from "./walkInThermosOrder";

/**
 * «Коврик для мыши» of the walk-in page: `POST /api/orders` with
 * `productType: "mousepad"`, the puzzle's body with the pad's variant. The pad
 * must be switched on for the site («Показывать на сайте»), and the file must
 * be the print's own 24 × 20 cm, whoever made it.
 */
export const walkInMousePadOrderSchema = walkInPuzzleOrderSchema
  .omit({ productType: true, puzzleVariantId: true })
  .extend({ productType: z.literal(WALK_IN_MOUSE_PAD_TYPE), mousepadVariantId: z.string().uuid() })
  .strict();

export type WalkInMousePadOrder = z.infer<typeof walkInMousePadOrderSchema>;

export function isWalkInMousePadBody(body: unknown): boolean {
  return body != null && typeof body === "object" && (body as { productType?: unknown }).productType === WALK_IN_MOUSE_PAD_TYPE;
}

/** Extra limits of a caller without a session, the same as for the puzzle. */
export const walkInMousePadGuestIssues = (body: WalkInMousePadOrder): string[] => walkInPuzzleGuestIssues(body);

/** The created order, or null when the pad cannot be ordered now. */
export function createWalkInMousePadOrder(body: WalkInMousePadOrder, contact: WalkInThermosContact): Promise<WalkInFlatOrderAnswer | null> {
  return createWalkInFlatOrder({ ...body, variantId: body.mousepadVariantId }, contact, { categoryCode: MOUSE_PADS_CATEGORY_CODE, onSale: isMousePadOnSale });
}
