import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { replySnippet } from "./mentions";
import type { ThreadLine } from "./threads";
import type { OrderMeta } from "./orderMeta";
import { loadThreadLinesForOrders } from "./threadsDb";

/**
 * «Входящие» (/admin/inbox): what needs the reader's attention across orders.
 *
 * - mentions — «Меня упомянули»: unseen first, then recently seen (30 days);
 * - dealers  — «Дилеры ждут ответа»: the order's latest client-chat message is
 *              from the client (no studio reply after it), oldest wait first;
 *              live orders only (not delivered, cancelled or deleted). Any
 *              cabinet client, dealers get a chip. Not for the workshop role
 *              (they do not answer clients);
 * - unread   — «Все непрочитанные»: orders with internal comments or client
 *              messages newer than the reader's read watermark (same rule as
 *              the orders list: closed orders do not count).
 *
 * Every query is bounded by {@link INBOX_DAYS} and the indexes on
 * comment_mentions(user_id, …) / client_messages(created_at).
 */
export const INBOX_DAYS = 30;
export const INBOX_LIMIT = 100;

export type InboxTab = "mentions" | "dealers" | "unread";

export type InboxItem = {
  key: string;
  tab: InboxTab;
  orderId: string;
  orderNumber: number;
  clientName: string | null;
  /** «3 позиции · Отправлен в цех · Срочно» under the row (`orderMetaParts`). */
  orderMeta?: OrderMeta;
  isDealerOrder: boolean;
  /** Which thread the row opens. */
  channel: "comments" | "client";
  authorName: string;
  authorRole: string;
  /** Message text (may be "" for a photo-only message: show «Фото · N» then). */
  snippet: string;
  /** Photos in the message shown. */
  photoCount: number;
  /** ISO time of the message shown. */
  at: string;
  /** Mention not seen yet / client message not read by me / anything unread. */
  unread: boolean;
  unreadComments: number;
  unreadClientMessages: number;
  /** «Меня упомянули»: mentions of the reader in this order (one row per order). */
  mentionCount?: number;
  /** Thread of the message shown (a line of the order) — the row opens it. */
  orderLineId?: string | null;
  /** That line, for «#14950 · Строка 2 · Кружка». */
  line?: ThreadLine | null;
};

export type InboxCounts = { mentions: number; dealers: number };

function since(now: Date): Date {
  return new Date(now.getTime() - INBOX_DAYS * 24 * 60 * 60 * 1000);
}

/** Client shown on a row: the order's own name, else the linked client card (company, then person). */
export function orderClientName(
  clientName: string | null,
  studioClient: { companyName: string | null; personName: string | null } | null | undefined,
): string | null {
  return clientName?.trim() || studioClient?.companyName?.trim() || studioClient?.personName?.trim() || null;
}

/** Row meta: status, «Срочно» (prio flag or a dealer urgency not waived), number of lines (one indexed count). */
const ORDER_META_SQL = Prisma.sql`o.status AS order_status,
             (o.is_prio OR (o.urgency_by_dealer_at IS NOT NULL AND o.urgency_fee_waived_at IS NULL)) AS urgent,
             (SELECT COUNT(*)::int FROM order_lines ol WHERE ol.order_id = o.id) AS line_count`;

/** SQL twin of {@link orderClientName} (`o` = orders, `sc` = clients). */
const CLIENT_NAME_SQL = Prisma.sql`COALESCE(NULLIF(TRIM(o.client_name), ''), NULLIF(TRIM(sc.company_name), ''), NULLIF(TRIM(sc.person_name), ''))`;

type MentionRow = {
  seenAt: Date | null;
  comment: {
    text: string;
    createdAt: Date;
    orderLineId?: string | null;
    _count: { attachments: number };
    user: { name: string; displayName: string | null; role: string };
    order: {
      id: string;
      orderNumber: number;
      clientName: string | null;
      studioClient: { isDealer: boolean; companyName: string | null; personName: string | null } | null;
      status?: string;
      isPrio?: boolean;
      urgencyByDealerAt?: Date | null;
      urgencyFeeWaivedAt?: Date | null;
      _count?: { orderLines: number };
    };
  };
};

/**
 * «Меня упомянули»: one row per order (the thread), newest mention first. The
 * row shows the newest mention, how many there are and whether any is unseen.
 * The order never depends on seen / unseen, so a row does not jump away
 * while the reader looks at it.
 */
export function groupMentionRows(rows: readonly MentionRow[]): InboxItem[] {
  const byOrder = new Map<string, { newest: MentionRow; count: number; unseen: number }>();
  for (const m of rows) {
    const g = byOrder.get(m.comment.order.id);
    if (!g) {
      byOrder.set(m.comment.order.id, { newest: m, count: 1, unseen: m.seenAt ? 0 : 1 });
    } else {
      g.count += 1;
      if (!m.seenAt) g.unseen += 1;
      if (m.comment.createdAt > g.newest.comment.createdAt) g.newest = m;
    }
  }
  return [...byOrder.values()]
    .sort((a, b) => b.newest.comment.createdAt.getTime() - a.newest.comment.createdAt.getTime())
    .map(({ newest: m, count, unseen }) => ({
      key: `mention:${m.comment.order.id}`,
      tab: "mentions" as const,
      orderId: m.comment.order.id,
      orderNumber: m.comment.order.orderNumber,
      clientName: orderClientName(m.comment.order.clientName, m.comment.order.studioClient),
      isDealerOrder: m.comment.order.studioClient?.isDealer === true,
      orderMeta: m.comment.order.status
        ? {
            lineCount: m.comment.order._count?.orderLines ?? 0,
            status: m.comment.order.status,
            urgent:
              m.comment.order.isPrio === true ||
              (m.comment.order.urgencyByDealerAt != null && m.comment.order.urgencyFeeWaivedAt == null),
          }
        : undefined,
      channel: "comments" as const,
      authorName: m.comment.user.displayName ?? m.comment.user.name,
      authorRole: m.comment.user.role,
      snippet: replySnippet(m.comment.text, 140),
      photoCount: m.comment._count.attachments,
      at: m.comment.createdAt.toISOString(),
      unread: unseen > 0,
      unreadComments: 0,
      unreadClientMessages: 0,
      mentionCount: count,
      orderLineId: m.comment.orderLineId ?? null,
    }));
}

export async function inboxMentions(userId: string, now = new Date()): Promise<InboxItem[]> {
  const rows = await prisma.commentMention.findMany({
    where: {
      userId,
      createdAt: { gte: since(now) },
      comment: { order: { deletedAt: null } },
    },
    orderBy: { createdAt: "desc" },
    take: INBOX_LIMIT * 3,
    select: {
      seenAt: true,
      comment: {
        select: {
          text: true,
          createdAt: true,
          orderLineId: true,
          _count: { select: { attachments: true } },
          user: { select: { name: true, displayName: true, role: true } },
          order: {
            select: {
              id: true,
              orderNumber: true,
              clientName: true,
              studioClient: { select: { isDealer: true, companyName: true, personName: true } },
              status: true,
              isPrio: true,
              urgencyByDealerAt: true,
              urgencyFeeWaivedAt: true,
              _count: { select: { orderLines: true } },
            },
          },
        },
      },
    },
  });
  const items = groupMentionRows(rows).slice(0, INBOX_LIMIT);
  // «#14950 · Строка 2 · Кружка»: the line of the newest mention.
  const withLine = items.filter((i) => i.orderLineId);
  if (withLine.length > 0) {
    const lines = await loadThreadLinesForOrders([...new Set(withLine.map((i) => i.orderId))]);
    for (const i of withLine) i.line = lines.get(i.orderId)?.find((l) => l.id === i.orderLineId) ?? null;
  }
  return items;
}

type DealerRow = {
  message_id: string;
  photo_count: number;
  order_id: string;
  text: string;
  created_at: Date;
  author_name: string;
  order_number: number;
  client_name: string | null;
  is_dealer: boolean | null;
  order_status: string;
  urgent: boolean;
  line_count: number;
  unread: boolean;
};

function dealersWaitingSql(userId: string, now: Date, countOnly: boolean): Prisma.Sql {
  const head = countOnly
    ? Prisma.sql`SELECT COUNT(*)::bigint AS n`
    : Prisma.sql`SELECT l.id AS message_id, l.order_id, l.text, l.created_at,
             COALESCE(u.display_name, u.name) AS author_name,
             o.order_number, ${CLIENT_NAME_SQL} AS client_name, ${ORDER_META_SQL}, sc.is_dealer,
             (r.read_at IS NULL OR l.created_at > r.read_at) AS unread,
             (SELECT COUNT(*)::int FROM message_attachments a WHERE a.client_message_id = l.id) AS photo_count`;
  const tail = countOnly
    ? Prisma.sql`AND (r.read_at IS NULL OR l.created_at > r.read_at)`
    : Prisma.sql`ORDER BY l.created_at ASC LIMIT ${INBOX_LIMIT}`;
  return Prisma.sql`
    WITH latest AS (
      SELECT DISTINCT ON (m.order_id) m.id, m.order_id, m.user_id, m.text, m.created_at
      FROM client_messages m
      WHERE m.created_at >= ${since(now)}
      ORDER BY m.order_id, m.created_at DESC
    )
    ${head}
    FROM latest l
    JOIN users u ON u.id = l.user_id AND u.role = 'customer'
    JOIN orders o ON o.id = l.order_id
      AND o.deleted_at IS NULL
      AND o.cancelled_at IS NULL
      AND o.status <> 'DELIVERED'
    LEFT JOIN clients sc ON sc.id = o.client_id
    LEFT JOIN client_message_reads r ON r.order_id = l.order_id AND r.user_id = ${userId}
    WHERE TRUE
    ${tail}
  `;
}

export async function inboxDealersWaiting(userId: string, now = new Date()): Promise<InboxItem[]> {
  const rows = await prisma.$queryRaw<DealerRow[]>(dealersWaitingSql(userId, now, false));
  return rows.map((r) => ({
    key: `dealer:${r.message_id}`,
    tab: "dealers" as const,
    orderId: r.order_id,
    orderNumber: r.order_number,
    clientName: r.client_name,
    isDealerOrder: r.is_dealer === true,
    orderMeta: { lineCount: Number(r.line_count ?? 0), status: r.order_status, urgent: r.urgent === true },
    channel: "client" as const,
    authorName: r.author_name,
    authorRole: "customer",
    snippet: replySnippet(r.text, 140),
    photoCount: Number(r.photo_count ?? 0),
    at: r.created_at.toISOString(),
    unread: r.unread,
    unreadComments: 0,
    unreadClientMessages: 0,
  }));
}

type UnreadRow = {
  order_id: string;
  order_number: number;
  client_name: string | null;
  is_dealer: boolean | null;
  order_status: string;
  urgent: boolean;
  line_count: number;
  comments_cnt: bigint;
  client_cnt: bigint;
  last_at: Date;
};

type LastMessageRow = {
  order_id: string;
  photo_count: number;
  text: string;
  created_at: Date;
  author_name: string;
  author_role: string;
};

export async function inboxUnread(userId: string, now = new Date()): Promise<InboxItem[]> {
  const from = since(now);
  const rows = await prisma.$queryRaw<UnreadRow[]>`
    WITH c AS (
      SELECT c.order_id, COUNT(*)::bigint AS cnt, MAX(c.created_at) AS last_at
      FROM comments c
      LEFT JOIN comment_reads cr ON cr.order_id = c.order_id AND cr.user_id = ${userId}
      WHERE c.created_at >= ${from}
        AND c.user_id <> ${userId}
        AND (cr.read_at IS NULL OR c.created_at > cr.read_at)
      GROUP BY c.order_id
    ),
    m AS (
      SELECT m.order_id, COUNT(*)::bigint AS cnt, MAX(m.created_at) AS last_at
      FROM client_messages m
      JOIN users u ON u.id = m.user_id AND u.role = 'customer'
      LEFT JOIN client_message_reads r ON r.order_id = m.order_id AND r.user_id = ${userId}
      WHERE m.created_at >= ${from}
        AND (r.read_at IS NULL OR m.created_at > r.read_at)
      GROUP BY m.order_id
    )
    SELECT o.id AS order_id, o.order_number, ${CLIENT_NAME_SQL} AS client_name, ${ORDER_META_SQL}, sc.is_dealer,
           COALESCE(c.cnt, 0)::bigint AS comments_cnt,
           COALESCE(m.cnt, 0)::bigint AS client_cnt,
           GREATEST(c.last_at, m.last_at) AS last_at
    FROM orders o
    LEFT JOIN c ON c.order_id = o.id
    LEFT JOIN m ON m.order_id = o.id
    LEFT JOIN clients sc ON sc.id = o.client_id
    WHERE (c.order_id IS NOT NULL OR m.order_id IS NOT NULL)
      AND o.deleted_at IS NULL
      AND o.status <> 'DELIVERED'
    ORDER BY last_at DESC
    LIMIT ${INBOX_LIMIT}
  `;
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.order_id);
  const [lastComments, lastClient] = await Promise.all([
    prisma.$queryRaw<LastMessageRow[]>`
      SELECT DISTINCT ON (c.order_id) c.order_id, c.text, c.created_at,
             COALESCE(u.display_name, u.name) AS author_name, u.role AS author_role,
             (SELECT COUNT(*)::int FROM message_attachments a WHERE a.comment_id = c.id) AS photo_count
      FROM comments c JOIN users u ON u.id = c.user_id
      WHERE c.order_id = ANY(${ids}) AND c.user_id <> ${userId}
      ORDER BY c.order_id, c.created_at DESC
    `,
    prisma.$queryRaw<LastMessageRow[]>`
      SELECT DISTINCT ON (m.order_id) m.order_id, m.text, m.created_at,
             COALESCE(u.display_name, u.name) AS author_name, u.role AS author_role,
             (SELECT COUNT(*)::int FROM message_attachments a WHERE a.client_message_id = m.id) AS photo_count
      FROM client_messages m JOIN users u ON u.id = m.user_id AND u.role = 'customer'
      WHERE m.order_id = ANY(${ids})
      ORDER BY m.order_id, m.created_at DESC
    `,
  ]);
  const commentBy = new Map(lastComments.map((r) => [r.order_id, r]));
  const clientBy = new Map(lastClient.map((r) => [r.order_id, r]));
  const out: InboxItem[] = [];
  for (const r of rows) {
    const commentsCnt = Number(r.comments_cnt);
    const clientCnt = Number(r.client_cnt);
    const c = commentsCnt > 0 ? commentBy.get(r.order_id) : undefined;
    const m = clientCnt > 0 ? clientBy.get(r.order_id) : undefined;
    // The newer of the two unread threads is the one the row opens.
    const useClient = m && (!c || m.created_at > c.created_at);
    const last = useClient ? m : c;
    if (!last) continue;
    out.push({
      key: `unread:${r.order_id}`,
      tab: "unread",
      orderId: r.order_id,
      orderNumber: r.order_number,
      clientName: r.client_name,
      isDealerOrder: r.is_dealer === true,
      orderMeta: { lineCount: Number(r.line_count ?? 0), status: r.order_status, urgent: r.urgent === true },
      channel: useClient ? "client" : "comments",
      authorName: last.author_name,
      authorRole: last.author_role,
      snippet: replySnippet(last.text, 140),
      photoCount: Number(last.photo_count ?? 0),
      at: last.created_at.toISOString(),
      unread: true,
      unreadComments: commentsCnt,
      unreadClientMessages: clientCnt,
    });
  }
  return out;
}

/** The workshop does not answer clients: no «Дилеры ждут ответа» tab or count for them. */
export function seesWaitingClients(role: string): boolean {
  return role !== "workshop";
}

/**
 * Nav counter: unseen mentions + client messages that wait for an answer and I
 * have not read (the latter not for the workshop role).
 */
export async function inboxCounts(userId: string, role: string, now = new Date()): Promise<InboxCounts> {
  const [mentions, dealerRows] = await Promise.all([
    prisma.commentMention.count({
      where: { userId, seenAt: null, comment: { order: { deletedAt: null } } },
    }),
    seesWaitingClients(role)
      ? prisma.$queryRaw<Array<{ n: bigint }>>(dealersWaitingSql(userId, now, true))
      : Promise.resolve([{ n: BigInt(0) }]),
  ]);
  return { mentions, dealers: Number(dealerRows[0]?.n ?? 0) };
}
