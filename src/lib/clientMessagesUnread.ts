import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { cabinetListedOrdersWhere } from "@/lib/cabinetOrderScope";

/**
 * Per-order count of client-channel messages that are unread for `userId`.
 *
 * "Unread" = newer than the reader's `client_message_reads` watermark AND
 * authored by the OTHER party:
 *   - audience "customer" → counts staff messages (role != customer)
 *   - audience "staff"    → counts customer messages (role = customer)
 * so staff are only notified about client replies, not colleagues' outgoing
 * messages, and clients are only notified about studio replies.
 */
export async function getUnreadClientMessageCountMap(
  orderIds: string[],
  userId: string,
  audience: "staff" | "customer",
): Promise<Map<string, number>> {
  if (orderIds.length === 0) return new Map();
  const authorFilter =
    audience === "staff"
      ? Prisma.sql`u.role = 'customer'`
      : Prisma.sql`u.role <> 'customer'`;
  const rows = await prisma.$queryRaw<Array<{ order_id: string; cnt: bigint }>>(
    Prisma.sql`
      SELECT m.order_id, COUNT(*)::bigint AS cnt
      FROM client_messages m
      JOIN users u ON u.id = m.user_id
      LEFT JOIN client_message_reads r
        ON r.order_id = m.order_id AND r.user_id = ${userId}
      WHERE m.order_id = ANY(${orderIds})
        AND ${authorFilter}
        AND (r.read_at IS NULL OR m.created_at > r.read_at)
      GROUP BY m.order_id
    `,
  );
  return new Map(rows.map((r) => [r.order_id, Number(r.cnt)]));
}

/** The newest unread studio message of one order (cabinet toast + order banner). Never who wrote it. */
export type UnreadStudioOrder = {
  orderId: string;
  orderNumber: number;
  /** Text of the newest unread studio message ("" for a photo-only one). */
  text: string;
  photoCount: number;
  /** ISO time of that message. */
  createdAt: string;
  /** Unread studio messages in the order. */
  count: number;
};

/**
 * Per order of the customer: the newest unread studio message + how many are
 * unread (staff authors only, newer than the reader's watermark). Newest order
 * first. Only orders the cabinet list shows ({@link cabinetListedOrdersWhere}),
 * so the badge, the list chip / filter and the notices agree. Internal staff
 * comments live in another table and never appear here.
 */
export async function getUnreadStudioMessagesByOrder(
  studioCustomerId: string,
  userId: string,
): Promise<UnreadStudioOrder[]> {
  const orders = await prisma.order.findMany({ where: cabinetListedOrdersWhere(studioCustomerId), select: { id: true } });
  if (orders.length === 0) return [];
  const orderIds = orders.map((o) => o.id);
  const rows = await prisma.$queryRaw<
    Array<{ order_id: string; order_number: number; text: string; created_at: Date; photo_count: bigint; cnt: bigint }>
  >(
    Prisma.sql`
      SELECT DISTINCT ON (m.order_id)
             m.order_id, o.order_number, m.text, m.created_at,
             (SELECT COUNT(*) FROM message_attachments a WHERE a.client_message_id = m.id)::bigint AS photo_count,
             COUNT(*) OVER (PARTITION BY m.order_id)::bigint AS cnt
      FROM client_messages m
      JOIN orders o ON o.id = m.order_id
      JOIN users u ON u.id = m.user_id
      LEFT JOIN client_message_reads r
        ON r.order_id = m.order_id AND r.user_id = ${userId}
      WHERE m.order_id = ANY(${orderIds})
        AND u.role <> 'customer'
        AND (r.read_at IS NULL OR m.created_at > r.read_at)
      ORDER BY m.order_id, m.created_at DESC
    `,
  );
  return rows
    .map((r) => ({
      orderId: r.order_id,
      orderNumber: r.order_number,
      text: r.text,
      photoCount: Number(r.photo_count),
      createdAt: r.created_at.toISOString(),
      count: Number(r.cnt),
    }))
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
}
