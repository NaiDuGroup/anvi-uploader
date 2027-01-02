import type { Prisma } from "@prisma/client";
import { allocateMugVariantProcurementBacklog } from "@/lib/mug/mugOrderStock";
import { allocateNotebookVariantProcurementBacklog } from "@/lib/notebook/notebookOrderStock";
import { allocatePenVariantProcurementBacklog } from "@/lib/pen/penOrderStock";
import { HEAVY_TX_OPTIONS, prisma } from "@/lib/prisma";
import { allocateStockItemProcurementBacklog } from "@/lib/stockItem/stockItemOrderStock";
import { allocateSublimationProcurementBacklog } from "@/lib/sublimation/sublimationProcurementBacklog";
import { allocateMaterialProcurementBacklog } from "./materialOrderStock";

/**
 * After a receipt on a unified variant: mug / pen / notebook / wide-format roll /
 * sheet paper / assembled sublimation (pillow) / «Товар со склада» orders that waited for it take
 * their stock now (no-op for variants no order waits for).
 *
 * The waiting orders are locked first and read after that, so two receipts for
 * one order (its cover and its insert) settle it one after the other instead of
 * overwriting each other's procurement list. Lock order is order → variant, as
 * in every order edit: run this in its own transaction AFTER the receipt
 * committed ({@link allocateBacklogAfterReceipt}), not while the receipt still
 * holds the variant.
 */
export async function allocateVariantProcurementBacklog(
  tx: Prisma.TransactionClient,
  params: { variantId: string; createdById: string | null },
): Promise<void> {
  await tx.$queryRaw`
    SELECT id FROM orders
    WHERE needs_procurement AND deleted_at IS NULL AND position(${params.variantId} IN procurement_meta::text) > 0
    ORDER BY id
    FOR UPDATE
  `;
  await allocatePenVariantProcurementBacklog(tx, params);
  await allocateNotebookVariantProcurementBacklog(tx, params);
  await allocateMugVariantProcurementBacklog(tx, params);
  await allocateMaterialProcurementBacklog(tx, params);
  await allocateSublimationProcurementBacklog(tx, params);
  await allocateStockItemProcurementBacklog(tx, params);
}

/**
 * {@link allocateVariantProcurementBacklog} for each received variant, each in
 * its own transaction. The receipt is already saved: a failure is logged and
 * the orders keep waiting for the next receipt.
 */
export async function allocateBacklogAfterReceipt(
  variantIds: readonly string[],
  createdById: string | null,
): Promise<void> {
  for (const variantId of new Set(variantIds)) {
    try {
      await prisma.$transaction((tx) => allocateVariantProcurementBacklog(tx, { variantId, createdById }), HEAVY_TX_OPTIONS);
    } catch (error) {
      console.error(`allocate backlog after receipt of ${variantId}:`, error);
    }
  }
}
