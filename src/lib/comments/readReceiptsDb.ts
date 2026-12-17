import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { MENTIONABLE_ROLES } from "./mentions";
import { threadKeyOf, type ThreadReads } from "./readReceipts";

type Db = Prisma.TransactionClient | typeof prisma;

/**
 * `userId` viewed the thread of `orderLineId` (null = «Весь заказ», which
 * reads every thread) at `at`. Never moves a read back in time, so two polls
 * finishing out of order are harmless. One statement, safe under concurrency.
 */
export async function markThreadRead(
  db: Db,
  input: { orderId: string; userId: string; orderLineId: string | null; at: Date },
): Promise<void> {
  const lineId = input.orderLineId ?? null;
  const key = threadKeyOf(lineId);
  await db.$executeRaw`
    INSERT INTO comment_thread_reads (id, order_id, order_line_id, thread_key, user_id, read_at)
    VALUES (gen_random_uuid()::text, ${input.orderId}, ${lineId}, ${key}, ${input.userId}, ${input.at})
    ON CONFLICT (order_id, user_id, thread_key)
    DO UPDATE SET read_at = GREATEST(comment_thread_reads.read_at, EXCLUDED.read_at)
  `;
}

/** The order's thread reads of staff users (customers never read this discussion). */
export async function loadThreadReads(orderId: string, db: Db = prisma): Promise<ThreadReads> {
  const rows = await db.commentThreadRead.findMany({
    where: { orderId, user: { role: { in: [...MENTIONABLE_ROLES] } } },
    select: { threadKey: true, userId: true, readAt: true },
  });
  const out: ThreadReads = {};
  for (const r of rows) (out[r.threadKey] ??= {})[r.userId] = r.readAt.toISOString();
  return out;
}

/**
 * Client chat of one order: the latest read of the client side (customer
 * users) and of the studio side (any staff). Each side sees only the other's.
 */
export async function loadClientChatReads(
  orderId: string,
  db: Db = prisma,
): Promise<{ clientReadAt: string | null; studioReadAt: string | null }> {
  const rows = await db.$queryRaw<Array<{ client: Date | null; studio: Date | null }>>`
    SELECT MAX(r.read_at) FILTER (WHERE u.role = 'customer') AS client,
           MAX(r.read_at) FILTER (WHERE u.role <> 'customer') AS studio
    FROM client_message_reads r
    JOIN users u ON u.id = r.user_id
    WHERE r.order_id = ${orderId}
  `;
  const row = rows[0];
  return {
    clientReadAt: row?.client ? row.client.toISOString() : null,
    studioReadAt: row?.studio ? row.studio.toISOString() : null,
  };
}
