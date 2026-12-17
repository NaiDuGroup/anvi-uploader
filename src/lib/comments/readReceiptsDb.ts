import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { MENTIONABLE_ROLES } from "./mentions";
import { chatSeenAt, type ThreadReads } from "./readReceipts";

type Db = Prisma.TransactionClient | typeof prisma;

export type ThreadReadRow = { threadKey: string; userId: string; seenThrough: Date; readAt: Date };

/** The order's thread watermarks of staff users (customers never read this discussion). */
export async function loadThreadReadRows(orderId: string, db: Db = prisma): Promise<ThreadReadRow[]> {
  return db.commentThreadRead.findMany({
    where: { orderId, user: { role: { in: [...MENTIONABLE_ROLES] } } },
    select: { threadKey: true, userId: true, seenThrough: true, readAt: true },
  });
}

export function toThreadReads(rows: readonly ThreadReadRow[]): ThreadReads {
  const out: ThreadReads = {};
  for (const r of rows) {
    (out[r.threadKey] ??= {})[r.userId] = { through: r.seenThrough.toISOString(), at: r.readAt.toISOString() };
  }
  return out;
}

/**
 * Move `userId`'s watermark of one thread (`threadKey`: line id, "" =
 * «Весь заказ») to `seenThrough`, stamped `at`. A watermark never moves back:
 * the conditional upsert leaves a newer row untouched. Callers skip the call
 * when they already know it would not move (no write per poll).
 */
export async function moveThreadWatermark(
  db: Db,
  input: { orderId: string; userId: string; threadKey: string; seenThrough: Date; at: Date },
): Promise<number> {
  return db.$executeRaw`
    INSERT INTO comment_thread_reads (id, order_id, thread_key, user_id, seen_through, read_at)
    VALUES (gen_random_uuid()::text, ${input.orderId}, ${input.threadKey}, ${input.userId}, ${input.seenThrough}, ${input.at})
    ON CONFLICT (order_id, user_id, thread_key)
    DO UPDATE SET seen_through = EXCLUDED.seen_through, read_at = EXCLUDED.read_at
    WHERE comment_thread_reads.seen_through < EXCLUDED.seen_through
  `;
}

/**
 * Client chat: the reader loaded / wrote in the chat.
 * - `readAt` (unread badges) is always set, as before;
 * - `seenThrough` (receipts) moves only for a real view (null = not on screen), never back;
 *   `seen_at` follows it only when it moves.
 * One statement.
 */
export async function markClientChatRead(
  db: Db,
  input: { orderId: string; userId: string; readAt: Date; seenThrough: Date | null },
): Promise<void> {
  const through = input.seenThrough;
  const seenAt = through ? input.readAt : null;
  await db.$executeRaw`
    INSERT INTO client_message_reads (id, order_id, user_id, read_at, seen_through, seen_at)
    VALUES (gen_random_uuid()::text, ${input.orderId}, ${input.userId}, ${input.readAt},
            ${through}::timestamp, ${seenAt}::timestamp)
    ON CONFLICT (order_id, user_id) DO UPDATE SET
      read_at = EXCLUDED.read_at,
      seen_at = CASE
        WHEN EXCLUDED.seen_through IS NOT NULL
         AND (client_message_reads.seen_through IS NULL OR client_message_reads.seen_through < EXCLUDED.seen_through)
        THEN EXCLUDED.seen_at ELSE client_message_reads.seen_at END,
      seen_through = CASE
        WHEN EXCLUDED.seen_through IS NOT NULL
         AND (client_message_reads.seen_through IS NULL OR client_message_reads.seen_through < EXCLUDED.seen_through)
        THEN EXCLUDED.seen_through ELSE client_message_reads.seen_through END
  `;
}

/**
 * Receipt of the client chat for one side's last message: when the OTHER side
 * first saw it (`side`: whose watermarks count). Only the time — never who.
 */
export async function clientChatReceipt(
  orderId: string,
  target: { id: string; createdAt: Date } | null,
  side: "customer" | "staff",
  db: Db = prisma,
): Promise<{ messageId: string; seenAt: string | null } | null> {
  if (!target) return null;
  const roleFilter = side === "customer" ? Prisma.sql`u.role = 'customer'` : Prisma.sql`u.role <> 'customer'`;
  const rows = await db.$queryRaw<Array<{ seen_through: Date; seen_at: Date }>>(Prisma.sql`
    SELECT r.seen_through, r.seen_at
    FROM client_message_reads r
    JOIN users u ON u.id = r.user_id
    WHERE r.order_id = ${orderId} AND r.seen_through IS NOT NULL AND r.seen_at IS NOT NULL AND ${roleFilter}
  `);
  return {
    messageId: target.id,
    seenAt: chatSeenAt(target, rows.map((r) => ({ seenThrough: r.seen_through, seenAt: r.seen_at }))),
  };
}

/** Does the order's client have a cabinet login (else «Клиент ещё не прочитал» would be noise)? */
export async function orderClientHasCabinet(orderId: string, db: Db = prisma): Promise<boolean> {
  const rows = await db.$queryRaw<Array<{ ok: boolean }>>`
    SELECT EXISTS (
      SELECT 1 FROM orders o JOIN users u ON u.studio_customer_id = o.client_id AND u.role = 'customer'
      WHERE o.id = ${orderId}
    ) AS ok
  `;
  return Boolean(rows[0]?.ok);
}
