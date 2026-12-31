import type { Prisma } from "@prisma/client";
import { hasPhotoMagnets } from "@/lib/shop/photoLineRecord";
import { orderLineHistorySnapshot } from "@/lib/orderEditSnapshot";
import {
  NAME_HINTS_LEFT_ACTION,
  nameHintFindings,
  newNameHintFindings,
  type NameHintFinding,
} from "@/lib/orderTypeHint/nameHintTrace";

interface SavedOrder {
  notes: string | null;
  orderLines: readonly (Parameters<typeof orderLineHistorySnapshot>[0] & { setGroupId: string | null; shopLineData?: unknown })[];
}

function findingsOf(order: SavedOrder): NameHintFinding[] {
  return nameHintFindings(
    order.orderLines.map((line) => ({
      productType: line.productType,
      // Legacy lines the board cannot read: their file copies.
      quantity: orderLineHistorySnapshot(line).qty ?? line.files.reduce((sum, f) => sum + f.copies, 0),
      fileNames: line.files.map((f) => f.fileName).sort(),
      inGiftSet: line.setGroupId != null,
      magnet: hasPhotoMagnets(line.shopLineData),
    })),
    order.notes,
  );
}

/**
 * History entry «оставил(а) 1 шт, хотя в имени файла указано больше»: at most
 * one per save of the order wizard (staff or dealer), none when this save
 * changed nothing about it. `before` = the order before an edit.
 */
export async function logNameHintsLeft(
  tx: Prisma.TransactionClient,
  params: { orderId: string; userId: string; before: SavedOrder | null; after: SavedOrder },
): Promise<void> {
  const findings = newNameHintFindings(params.before ? findingsOf(params.before) : [], findingsOf(params.after));
  if (findings.length === 0) return;
  await tx.orderLog.create({
    data: {
      orderId: params.orderId,
      userId: params.userId,
      action: NAME_HINTS_LEFT_ACTION,
      metadata: { findings } as unknown as Prisma.InputJsonValue,
    },
  });
}
