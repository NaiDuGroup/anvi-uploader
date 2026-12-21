import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { MENTIONABLE_ROLES } from "./mentions";
import { WHOLE_ORDER_THREAD_KEY, type FirstSeen, type ThreadReads } from "./readReceipts";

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
 * when they already know it would not move (no write per poll). A move that
 * happens is also logged in `read_receipt_moves` (same statement) — the
 * first-seen time of each message comes from that log.
 */
export async function moveThreadWatermark(
  db: Db,
  input: { orderId: string; userId: string; threadKey: string; seenThrough: Date; at: Date },
): Promise<number> {
  return db.$executeRaw`
    WITH moved AS (
      INSERT INTO comment_thread_reads (id, order_id, thread_key, user_id, seen_through, read_at)
      VALUES (gen_random_uuid()::text, ${input.orderId}, ${input.threadKey}, ${input.userId}, ${input.seenThrough}, ${input.at})
      ON CONFLICT (order_id, user_id, thread_key)
      DO UPDATE SET seen_through = EXCLUDED.seen_through, read_at = EXCLUDED.read_at
      WHERE comment_thread_reads.seen_through < EXCLUDED.seen_through
      RETURNING order_id, thread_key, user_id, seen_through, read_at
    )
    INSERT INTO read_receipt_moves (id, order_id, channel, thread_key, user_id, seen_through, moved_at)
    SELECT gen_random_uuid()::text, order_id, 'thread', thread_key, user_id, seen_through, read_at FROM moved
  `;
}

/**
 * First-seen times for the messages that carry a receipt: messageId → userId →
 * `moved_at` of the first logged move (of the message's thread or of
 * «Весь заказ») that covered it. One indexed query, only for those messages.
 */
export async function loadFirstSeen(
  orderId: string,
  messages: readonly { id: string; createdAt: Date; orderLineId: string | null }[],
  db: Db = prisma,
): Promise<FirstSeen> {
  const out: FirstSeen = {};
  if (messages.length === 0) return out;
  const ids = messages.map((m) => m.id);
  const created = messages.map((m) => m.createdAt);
  const keys = messages.map((m) => m.orderLineId ?? WHOLE_ORDER_THREAD_KEY);
  const rows = await db.$queryRaw<Array<{ message_id: string; user_id: string; first_at: Date }>>`
    SELECT c.message_id, mv.user_id, MIN(mv.moved_at) AS first_at
    FROM unnest(${ids}::text[], ${created}::timestamp[], ${keys}::text[]) AS c(message_id, created_at, thread_key)
    JOIN read_receipt_moves mv
      ON mv.order_id = ${orderId}
     AND mv.channel = 'thread'
     AND mv.thread_key IN (c.thread_key, ${WHOLE_ORDER_THREAD_KEY})
     AND mv.seen_through >= c.created_at
    GROUP BY c.message_id, mv.user_id
  `;
  for (const r of rows) (out[r.message_id] ??= {})[r.user_id] = r.first_at.toISOString();
  return out;
}

/**
 * Client chat: the reader loaded / wrote in the chat.
 * - `readTo` (unread badges): how far the chat is read (default: now), never back;
 * - `seenThrough` (receipts) moves only for a real view (null = not on screen), never back;
 *   `seen_at` = `at` follows it only when it moves.
 * One statement.
 */
export async function markClientChatRead(
  db: Db,
  input: { orderId: string; userId: string; readTo?: Date; at: Date; seenThrough: Date | null },
): Promise<void> {
  const through = input.seenThrough;
  const seenAt = through ? input.at : null;
  // seen_at = this call's time only when the watermark moved: then the move is logged too.
  await db.$executeRaw`
    WITH up AS (
    INSERT INTO client_message_reads (id, order_id, user_id, read_at, seen_through, seen_at)
    VALUES (gen_random_uuid()::text, ${input.orderId}, ${input.userId}, ${input.readTo ?? input.at},
            ${through}::timestamp, ${seenAt}::timestamp)
    ON CONFLICT (order_id, user_id) DO UPDATE SET
      read_at = GREATEST(client_message_reads.read_at, EXCLUDED.read_at),
      seen_at = CASE
        WHEN EXCLUDED.seen_through IS NOT NULL
         AND (client_message_reads.seen_through IS NULL OR client_message_reads.seen_through < EXCLUDED.seen_through)
        THEN EXCLUDED.seen_at ELSE client_message_reads.seen_at END,
      seen_through = CASE
        WHEN EXCLUDED.seen_through IS NOT NULL
         AND (client_message_reads.seen_through IS NULL OR client_message_reads.seen_through < EXCLUDED.seen_through)
        THEN EXCLUDED.seen_through ELSE client_message_reads.seen_through END
    RETURNING order_id, user_id, seen_through, seen_at
    )
    INSERT INTO read_receipt_moves (id, order_id, channel, thread_key, user_id, seen_through, moved_at)
    SELECT gen_random_uuid()::text, order_id, 'client', '', user_id, seen_through, seen_at
    FROM up
    WHERE ${seenAt}::timestamp IS NOT NULL AND up.seen_at = ${seenAt}::timestamp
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
  // The first logged move of that side that covered the message: stable when they later read more.
  const rows = await db.$queryRaw<Array<{ first_at: Date | null }>>(Prisma.sql`
    SELECT MIN(mv.moved_at) AS first_at
    FROM read_receipt_moves mv
    JOIN users u ON u.id = mv.user_id
    WHERE mv.order_id = ${orderId} AND mv.channel = 'client' AND mv.thread_key = ''
      AND mv.seen_through >= ${target.createdAt} AND ${roleFilter}
  `);
  const first = rows[0]?.first_at ?? null;
  return { messageId: target.id, seenAt: first ? first.toISOString() : null };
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
