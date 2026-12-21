import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { replySnippet } from "./mentions";
import type { ThreadLine } from "./threads";
import type { OrderMeta } from "./orderMeta";
import { loadThreadLinesForOrders } from "./threadsDb";
import { seesWaitingClients, type AudienceReason, type AudienceUser } from "./audience";
import {
  COMMENT_UNREAD_SQL,
  commentWatermarksSql,
  DISCUSSION_DAYS,
  forMeCte,
  reasonsFromFlags,
  unreadThreadsForMe,
  type ForMeFlags,
} from "./audienceDb";

export { seesWaitingClients };

/**
 * «Входящие» (/admin/inbox): what needs the reader's attention across orders.
 *
 * - me       — «Для меня» (default): one row per order with a message for the
 *              reader (the rule of `audience.ts`), unread first, then recently
 *              seen (30 days);
 * - mentions — «Меня отметили»: by time (30 days);
 * - dealers  — «Клиенты ждут»: the order's latest client-chat message is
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
export const INBOX_DAYS = DISCUSSION_DAYS;
export const INBOX_LIMIT = 100;

export type InboxTab = "me" | "mentions" | "dealers" | "unread";

export type InboxItem = {
  key: string;
  tab: InboxTab;
  orderId: string;
  orderNumber: number;
  clientName: string | null;
  /** «3 позиции · Отправлен в цех · Срочно» under the row. */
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
  /** «Для меня»: why the message shown is for the reader, most personal first. */
  reasons?: AudienceReason[];
  /** «Для меня»: the client waits for an answer since (ISO; null = nobody waits). */
  waitingSince?: string | null;
  /** «Меня отметили»: mentions of the reader in this order (one row per order). */
  mentionCount?: number;
  /** Thread of the message shown (a line of the order) — the row opens it (`rowThread`). */
  orderLineId?: string | null;
  /** «Для меня», «Меня отметили»: threads with comments unread for the reader (null = «Весь заказ»). */
  unreadThreads?: (string | null)[];
  /** That line, for «#14950 · Строка 2 · Кружка». */
  line?: ThreadLine | null;
};

export type InboxCounts = {
  /** «Для меня»: orders with something unread for the reader (nav counter, the only red one). */
  me: number;
  mentions: number;
  dealers: number;
};

/** An unread message for the reader, as the notice in the corner shows it. */
export type InboxNotice = {
  /** Message id. */
  id: string;
  /** What was announced: a tag added to an old comment is news again, so it has a key of its own. */
  key: string;
  channel: "comments" | "client";
  orderId: string;
  orderNumber: number;
  clientName: string | null;
  orderLineId: string | null;
  authorName: string;
  authorRole: string;
  /** Message text ("" for a photo-only message). */
  snippet: string;
  photoCount: number;
  /** ISO time it became a notice (a client's message is escalated 30 minutes later). */
  at: string;
  reasons: AudienceReason[];
};

/** `/api/inbox/counts`: the counters + the newest unread messages for the reader, one light answer. */
export type InboxPulse = InboxCounts & {
  notices: InboxNotice[];
  /** Server time of the answer (ISO): the next poll shows only what came later. */
  now: string;
};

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
 * «Меня отметили»: one row per order (the thread), newest mention first. The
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

export async function inboxMentions(reader: AudienceUser, now = new Date()): Promise<InboxItem[]> {
  const userId = reader.id;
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
  return withThreads(reader, groupMentionRows(rows).slice(0, INBOX_LIMIT), now);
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
      ${commentWatermarksSql(userId)}
      WHERE c.created_at >= ${from}
        AND c.user_id <> ${userId}
        AND ${COMMENT_UNREAD_SQL}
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

type ForMeRow = ForMeFlags & {
  id: string;
  channel: "comments" | "client";
  order_id: string;
  order_line_id: string | null;
  text: string;
  created_at: Date;
  notice_at: Date;
  mentioned_at: Date | null;
  unread: boolean;
  waiting_since: Date | null;
  photo_count: number;
  author_name: string;
  author_role: string;
  order_number: number;
  client_name: string | null;
};

/** Text, author, photos and order of the `fm` rows picked by `p` (a CTE / subquery alias). */
const FOR_ME_ROW_SQL = Prisma.sql`
  p.*, COALESCE(tc.text, tm.text, '') AS text,
  (SELECT COUNT(*)::int FROM message_attachments a
    WHERE (p.channel = 'comments' AND a.comment_id = p.id) OR (p.channel = 'client' AND a.client_message_id = p.id)) AS photo_count,
  COALESCE(au.display_name, au.name) AS author_name, au.role AS author_role,
  o.order_number, ${CLIENT_NAME_SQL} AS client_name`;
const FOR_ME_JOINS_SQL = Prisma.sql`
  LEFT JOIN comments tc ON p.channel = 'comments' AND tc.id = p.id
  LEFT JOIN client_messages tm ON p.channel = 'client' AND tm.id = p.id
  JOIN users au ON au.id = p.author_id
  JOIN orders o ON o.id = p.order_id
  LEFT JOIN clients sc ON sc.id = o.client_id`;

/**
 * «Для меня»: one row per order — its newest unread message for the reader,
 * else the newest one they have seen. Unread orders first, each part newest first.
 */
export async function inboxForMe(reader: AudienceUser, now = new Date()): Promise<InboxItem[]> {
  const rows = await prisma.$queryRaw<
    Array<
      ForMeRow & {
        is_dealer: boolean | null;
        order_status: string;
        urgent: boolean;
        line_count: number;
        unread_comments: bigint;
        unread_client: bigint;
        unread_mention: boolean;
      }
    >
  >(Prisma.sql`
    ${forMeCte(reader, now, { unreadOnly: false })},
    picked AS (
      SELECT DISTINCT ON (fm.order_id) fm.*
      FROM fm ORDER BY fm.order_id, fm.unread DESC, fm.created_at DESC, fm.id
    ),
    p AS (
      SELECT * FROM picked ORDER BY unread DESC, created_at DESC, id LIMIT ${INBOX_LIMIT}
    ),
    sums AS (
      SELECT order_id,
             COUNT(*) FILTER (WHERE unread AND channel = 'comments')::bigint AS unread_comments,
             COUNT(*) FILTER (WHERE unread AND channel = 'client')::bigint AS unread_client,
             bool_or(unread AND mentioned AND NOT replied) AS unread_mention
      FROM fm GROUP BY order_id
    )
    SELECT ${FOR_ME_ROW_SQL}, ${ORDER_META_SQL}, sc.is_dealer,
           s.unread_comments, s.unread_client, s.unread_mention
    FROM p
    JOIN sums s ON s.order_id = p.order_id
    ${FOR_ME_JOINS_SQL}
    ORDER BY p.unread DESC, p.created_at DESC, p.id
  `);
  const items = rows.map((r): InboxItem => {
    const reasons = reasonsFromFlags(r);
    return {
      key: `me:${r.order_id}`,
      tab: "me",
      orderId: r.order_id,
      orderNumber: r.order_number,
      clientName: r.client_name,
      isDealerOrder: r.is_dealer === true,
      orderMeta: { lineCount: Number(r.line_count ?? 0), status: r.order_status, urgent: r.urgent === true },
      channel: r.channel,
      authorName: r.author_name,
      authorRole: r.author_role,
      snippet: replySnippet(r.text, 140),
      photoCount: Number(r.photo_count ?? 0),
      at: r.created_at.toISOString(),
      unread: r.unread,
      unreadComments: Number(r.unread_comments),
      unreadClientMessages: Number(r.unread_client),
      // An older unread @mention under a newer message is still the main reason.
      reasons: r.unread_mention && !reasons.includes("mention") ? ["mention", ...reasons] : reasons,
      waitingSince: seesWaitingClients(reader.role) ? (r.waiting_since?.toISOString() ?? null) : null,
      orderLineId: r.order_line_id,
    };
  });
  return withThreads(reader, items, now);
}

/** «#14950 · Строка 2 · Кружка»: the line of the message shown, and which threads of the order are unread. */
async function withThreads(reader: AudienceUser, items: InboxItem[], now: Date): Promise<InboxItem[]> {
  const unread = await unreadThreadsForMe(reader, items.map((i) => i.orderId), now);
  for (const i of items) i.unreadThreads = unread.get(i.orderId) ?? [];
  const withLine = items.filter((i) => i.orderLineId);
  if (withLine.length > 0) {
    const lines = await loadThreadLinesForOrders([...new Set(withLine.map((i) => i.orderId))]);
    for (const i of withLine) i.line = lines.get(i.orderId)?.find((l) => l.id === i.orderLineId) ?? null;
  }
  return items;
}

/** The newest unread messages of one answer: enough to say «и ещё N». */
export const NOTICE_LIMIT = 20;

/**
 * The poll of the admin shell: counters and the newest unread messages for the
 * reader. `mentions` / `dealers` are the grey counters of the other tabs.
 */
export async function inboxPulse(reader: AudienceUser, now = new Date()): Promise<InboxPulse> {
  const [rows, mentions, dealerRows] = await Promise.all([
    prisma.$queryRaw<Array<ForMeRow & { orders_total: bigint }>>(Prisma.sql`
      ${forMeCte(reader, now, { unreadOnly: true })},
      p AS (
        SELECT * FROM fm WHERE unread ORDER BY notice_at DESC, id LIMIT ${NOTICE_LIMIT}
      )
      SELECT ${FOR_ME_ROW_SQL},
             (SELECT COUNT(DISTINCT order_id) FROM fm WHERE unread)::bigint AS orders_total
      FROM p
      ${FOR_ME_JOINS_SQL}
      ORDER BY p.notice_at DESC, p.id
    `),
    prisma.commentMention.count({
      where: { userId: reader.id, seenAt: null, comment: { order: { deletedAt: null } } },
    }),
    seesWaitingClients(reader.role)
      ? prisma.$queryRaw<Array<{ n: bigint }>>(dealersWaitingSql(reader.id, now, true))
      : Promise.resolve([{ n: BigInt(0) }]),
  ]);
  return {
    me: Number(rows[0]?.orders_total ?? 0),
    mentions,
    dealers: Number(dealerRows[0]?.n ?? 0),
    now: now.toISOString(),
    notices: rows.map((r) => ({
      id: r.id,
      key: r.mentioned_at ? `${r.id}@${r.mentioned_at.getTime()}` : r.id,
      channel: r.channel,
      orderId: r.order_id,
      orderNumber: r.order_number,
      clientName: r.client_name,
      orderLineId: r.order_line_id,
      authorName: r.author_name,
      authorRole: r.author_role,
      snippet: replySnippet(r.text, 140),
      photoCount: Number(r.photo_count ?? 0),
      at: r.notice_at.toISOString(),
      reasons: reasonsFromFlags(r),
    })),
  };
}

/**
 * «Отметить всё прочитанным», up to `seenAt` = the moment of the data the user
 * looked at (what came later was not on the screen and stays unread). Each
 * order is marked up to its newest message by then, not up to that moment: a
 * message still being saved now, stamped a bit earlier, stays unread.
 * - comments of every live order and @mentions;
 * - clients' messages only of orders where they are for this user now. The
 *   others are not theirs yet: marked read, they would never reach the user
 *   when the client has waited 30 minutes.
 * Read receipts are not touched: nobody opened these messages.
 */
export async function markEverythingRead(reader: AudienceUser, seenAt: Date, now = new Date()): Promise<void> {
  const upTo = seenAt < now ? seenAt : now;
  await prisma.$transaction([
    prisma.$executeRaw`
      INSERT INTO comment_reads (id, order_id, user_id, read_at)
      SELECT gen_random_uuid(), x.order_id, ${reader.id}, x.newest
      FROM (
        SELECT c.order_id, MAX(c.created_at) AS newest
        FROM comments c
        JOIN orders o ON o.id = c.order_id AND o.deleted_at IS NULL
        ${commentWatermarksSql(reader.id)}
        WHERE c.created_at <= ${upTo} AND ${COMMENT_UNREAD_SQL}
        GROUP BY c.order_id
      ) x
      ON CONFLICT (order_id, user_id) DO UPDATE SET read_at = GREATEST(comment_reads.read_at, EXCLUDED.read_at)
    `,
    prisma.$executeRaw(Prisma.sql`
      INSERT INTO client_message_reads (id, order_id, user_id, read_at)
      ${forMeCte(reader, upTo, { unreadOnly: true })}
      SELECT gen_random_uuid(), x.order_id, ${reader.id}, x.newest
      FROM (
        SELECT order_id, MAX(created_at) AS newest FROM fm
        WHERE channel = 'client' AND unread AND created_at <= ${upTo}
        GROUP BY order_id
      ) x
      ON CONFLICT (order_id, user_id) DO UPDATE SET read_at = GREATEST(client_message_reads.read_at, EXCLUDED.read_at)
    `),
    prisma.commentMention.updateMany({
      where: { userId: reader.id, seenAt: null, createdAt: { lte: upTo } },
      data: { seenAt: now },
    }),
  ]);
}
