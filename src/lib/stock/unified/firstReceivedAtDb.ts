import { Prisma, type PrismaClient } from "@prisma/client";
import { firstReceivedAtByItem, type FirstReceivedRow } from "@/lib/stock/unified/firstReceivedAt";

/**
 * First-arrival date of each stock item (see `firstReceivedAt.ts`), in one
 * grouped query for all of them. Dates only, no costs.
 */
export async function loadFirstReceivedAtByItem(
  db: Pick<PrismaClient, "$queryRaw">,
  itemIds: readonly string[],
): Promise<Map<string, string>> {
  if (itemIds.length === 0) return new Map();
  const rows = await db.$queryRaw<Array<{ item_id: string; received_at: Date | null; created_at: Date | null }>>(
    Prisma.sql`
      SELECT si.id AS item_id,
             MIN(COALESCE(r.purchased_at::timestamp, m.created_at)) AS received_at,
             si.created_at AS created_at
      FROM stock_items si
      LEFT JOIN stock_variants sv ON sv.item_id = si.id
      LEFT JOIN stock_movements m ON m.variant_id = sv.id AND m.kind = 'RECEIPT' AND m.delta > 0
      LEFT JOIN stock_receipts r ON r.id = m.receipt_id
      WHERE si.id IN (${Prisma.join(itemIds)})
      GROUP BY si.id, si.created_at
    `,
  );
  return firstReceivedAtByItem(
    rows.map((r): FirstReceivedRow => ({ itemId: r.item_id, receivedAt: r.received_at, createdAt: r.created_at })),
  );
}
