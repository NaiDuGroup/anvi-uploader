import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { WORKSHOP_PHASE_STATUSES } from "@/lib/orderStatusFromLines";
import { isMentionableRole } from "./mentions";
import {
  CLIENT_ESCALATE_MS,
  isStudioAdminRole,
  orderInWorkshop,
  seesWaitingClients,
  sortReasons,
  type AudienceOrder,
  type AudienceReason,
  type AudienceUser,
} from "./audience";

/**
 * SQL twin of `audience.ts`: the reader's own messages of the last
 * {@link DISCUSSION_DAYS} days, set-based, in one statement — the orders list
 * polls it every 10 s. Keep the two in step (the integration test compares
 * them message by message).
 *
 * Unread, as everywhere: newer than the reader's watermarks
 * ({@link COMMENT_UNREAD_SQL}), not in DELIVERED / deleted orders; an unseen
 * @mention stays unread wherever it is.
 */

/** Older messages never notify («Входящие» looks back this far). */
export const DISCUSSION_DAYS = 30;

export function discussionsSince(now: Date): Date {
  return new Date(now.getTime() - DISCUSSION_DAYS * 24 * 60 * 60 * 1000);
}

/** The two watermarks of a comment `c`: the whole order's (`cr`) and that of its own line thread (`tr`). */
export function commentWatermarksSql(userId: string | Prisma.Sql): Prisma.Sql {
  return Prisma.sql`
      LEFT JOIN comment_reads cr ON cr.order_id = c.order_id AND cr.user_id = ${userId}
      LEFT JOIN comment_thread_reads tr
        ON tr.order_id = c.order_id AND tr.user_id = ${userId} AND tr.thread_key = c.order_line_id`;
}
/** Read = covered by either: seen in «Весь заказ» (or marked in bulk), or in its line thread. */
export const COMMENT_UNREAD_SQL = Prisma.sql`((cr.read_at IS NULL OR c.created_at > cr.read_at)
          AND (tr.seen_through IS NULL OR c.created_at > tr.seen_through))`;

/**
 * These lines are about to be deleted: their comments move to «Весь заказ», where
 * the readers' marks of the line no longer count. Whoever read them there gets the
 * order's watermark moved — only up to their first unread comment anywhere in the
 * order, so nothing unread is hidden. A comment read after that one turns unread again.
 */
export async function keepReadOfDeletedLines(tx: Prisma.TransactionClient, orderId: string, lineIds: readonly string[]): Promise<void> {
  if (lineIds.length === 0) return;
  await tx.$executeRaw(Prisma.sql`
    INSERT INTO comment_reads (id, order_id, user_id, read_at)
    SELECT gen_random_uuid()::text, ${orderId}, r.user_id, x.read_to
    FROM comment_thread_reads r
    CROSS JOIN LATERAL (
      SELECT MAX(b.created_at) AS read_to FROM comments b
      WHERE b.order_id = ${orderId} AND b.created_at < COALESCE((
        SELECT MIN(c.created_at) FROM comments c
        ${commentWatermarksSql(Prisma.sql`r.user_id`)}
        WHERE c.order_id = ${orderId} AND c.user_id <> r.user_id AND ${COMMENT_UNREAD_SQL}
      ), 'infinity'::timestamp)
    ) x
    WHERE r.order_id = ${orderId} AND r.thread_key = ANY(${[...lineIds]}) AND x.read_to IS NOT NULL
    GROUP BY r.user_id, x.read_to
    ON CONFLICT (order_id, user_id) DO UPDATE SET read_at = GREATEST(comment_reads.read_at, EXCLUDED.read_at)
  `);
}

const ADMIN_ROLES_SQL = Prisma.sql`('admin', 'superadmin')`;
const NEVER = Prisma.sql`false`;

/**
 * `WITH … fm AS (…)`: one row per message that is for the reader:
 * channel, id, order_id, order_line_id, author_id, created_at, notice_at, unread,
 * and the reason flags (r_*), plus `waiting_since` of the order.
 *
 * `orderIds`: only these orders (a page of the list), else every order.
 * `unreadOnly`: read messages are dropped before anything is computed.
 */
export function forMeCte(
  reader: AudienceUser,
  now: Date,
  opts: { orderIds?: readonly string[]; unreadOnly: boolean },
): Prisma.Sql {
  const since = discussionsSince(now);
  const escalatedBefore = new Date(now.getTime() - CLIENT_ESCALATE_MS);
  const escalateMinutes = Prisma.raw(`interval '${CLIENT_ESCALATE_MS / 60_000} minutes'`);
  const scopeC = opts.orderIds ? Prisma.sql`AND c.order_id = ANY(${[...opts.orderIds]})` : Prisma.empty;
  const scopeM = opts.orderIds ? Prisma.sql`AND m.order_id = ANY(${[...opts.orderIds]})` : Prisma.empty;
  // A page of the list: the ids themselves (index lookups); everything: the orders that have messages.
  const inScope = opts.orderIds
    ? Prisma.sql`x.order_id = ANY(${[...opts.orderIds]})`
    : Prisma.sql`x.order_id IN (SELECT order_id FROM ids)`;
  const unreadC = opts.unreadOnly
    ? Prisma.sql`AND (${COMMENT_UNREAD_SQL} OR (mm.id IS NOT NULL AND mm.seen_at IS NULL))`
    : Prisma.empty;
  const unreadM = opts.unreadOnly ? Prisma.sql`AND (r.read_at IS NULL OR m.created_at > r.read_at)` : Prisma.empty;
  const isAdminReader = isStudioAdminRole(reader.role);
  const clientMessages = seesWaitingClients(reader.role)
    ? Prisma.sql`
      UNION ALL
      SELECT 'client'::text AS channel, m.id, m.order_id, NULL::text AS order_line_id, m.user_id AS author_id,
             m.created_at, false AS replied, false AS mentioned, false AS mention_unseen, NULL::timestamp AS mentioned_at,
             (r.read_at IS NULL OR m.created_at > r.read_at) AS past_watermark
      FROM client_messages m
      JOIN users cu ON cu.id = m.user_id AND cu.role = 'customer'
      LEFT JOIN client_message_reads r ON r.order_id = m.order_id AND r.user_id = ${reader.id}
      WHERE m.created_at >= ${since} ${scopeM} ${unreadM}`
    : Prisma.empty;
  const workshopRule =
    reader.role === "workshop" ? Prisma.sql`(g.channel = 'comments' AND f.in_workshop AND au.role <> 'workshop')` : NEVER;
  const unownedRule = isAdminReader ? Prisma.sql`(NOT f.has_admin)` : NEVER;
  return Prisma.sql`
    WITH msgs AS MATERIALIZED (
      SELECT 'comments'::text AS channel, c.id, c.order_id, c.order_line_id, c.user_id AS author_id,
             c.created_at, COALESCE(c.reply_to_user_id = ${reader.id}, false) AS replied,
             (mm.id IS NOT NULL) AS mentioned, (mm.id IS NOT NULL AND mm.seen_at IS NULL) AS mention_unseen,
             mm.created_at AS mentioned_at,
             ${COMMENT_UNREAD_SQL} AS past_watermark
      FROM comments c
      ${commentWatermarksSql(reader.id)}
      LEFT JOIN comment_mentions mm ON mm.comment_id = c.id AND mm.user_id = ${reader.id}
      WHERE (c.created_at >= ${since} OR mm.created_at >= ${since}) AND c.user_id <> ${reader.id} ${scopeC} ${unreadC}
      ${clientMessages}
    ),
    ids AS MATERIALIZED (SELECT DISTINCT order_id FROM msgs),
    people AS (
      SELECT x.order_id, x.user_id, true AS wrote FROM comments x WHERE ${inScope}
      UNION ALL
      SELECT x.order_id, x.user_id, true FROM client_messages x WHERE ${inScope}
      UNION ALL
      SELECT x.order_id, y.user_id, false FROM comments x JOIN comment_mentions y ON y.comment_id = x.id WHERE ${inScope}
    ),
    parts AS MATERIALIZED (
      SELECT q.order_id,
             bool_or(q.wrote AND q.user_id = ${reader.id}) AS wrote,
             bool_or(NOT q.wrote AND q.user_id = ${reader.id}) AS mentioned_before,
             bool_or(a.role IN ${ADMIN_ROLES_SQL}) AS has_admin
      FROM people q JOIN users a ON a.id = q.user_id
      GROUP BY q.order_id
    ),
    chat AS (
      SELECT x.order_id, x.created_at, (a.role = 'customer') AS from_client
      FROM client_messages x JOIN users a ON a.id = x.user_id
      WHERE ${inScope}
    ),
    waits AS MATERIALIZED (
      SELECT w.order_id, MIN(w.created_at) AS waiting_since
      FROM chat w
      LEFT JOIN (SELECT order_id, MAX(created_at) AS at FROM chat WHERE NOT from_client GROUP BY order_id) s
        ON s.order_id = w.order_id
      WHERE w.from_client AND (s.at IS NULL OR w.created_at > s.at)
      GROUP BY w.order_id
    ),
    flags AS MATERIALIZED (
      SELECT o.id AS order_id, o.status,
             COALESCE(o.created_by = ${reader.id}, false) AS is_creator,
             COALESCE(o.sent_to_workshop_by = ${reader.id}, false) AS is_sender,
             COALESCE(p.wrote, false) AS wrote,
             COALESCE(p.mentioned_before, false) AS mentioned_before,
             (o.is_workshop AND o.status IN (${Prisma.join([...WORKSHOP_PHASE_STATUSES])})) AS in_workshop,
             (COALESCE(p.has_admin, false)
               OR COALESCE(ca.role IN ${ADMIN_ROLES_SQL}, false)
               OR COALESCE(sa.role IN ${ADMIN_ROLES_SQL}, false)) AS has_admin,
             -- A delivered order is closed: nobody waits there («Клиенты ждут» says the same).
             (CASE WHEN o.status <> 'DELIVERED' THEN w.waiting_since END) AS waiting_since
      FROM orders o
      JOIN ids ON ids.order_id = o.id
      LEFT JOIN parts p ON p.order_id = o.id
      LEFT JOIN waits w ON w.order_id = o.id
      LEFT JOIN users ca ON ca.id = o.created_by
      LEFT JOIN users sa ON sa.id = o.sent_to_workshop_by
      WHERE o.deleted_at IS NULL
    ),
    judged AS (
      SELECT g.*, f.waiting_since,
             (CASE WHEN f.status = 'DELIVERED' THEN g.mention_unseen ELSE g.past_watermark OR g.mention_unseen END) AS unread,
             f.is_creator AS r_created, f.is_sender AS r_sent, f.wrote AS r_wrote, f.mentioned_before AS r_mentioned_before,
             ${workshopRule} AS r_workshop, ${unownedRule} AS r_unowned,
             (g.channel = 'client' AND f.waiting_since IS NOT NULL AND g.created_at >= f.waiting_since
               AND f.waiting_since < ${escalatedBefore}) AS r_waiting
      FROM msgs g
      JOIN flags f ON f.order_id = g.order_id
      JOIN users au ON au.id = g.author_id
    ),
    fm AS (
      SELECT j.*,
             CASE WHEN j.r_waiting AND NOT (j.r_created OR j.r_sent OR j.r_wrote OR j.r_mentioned_before OR j.r_unowned)
                  THEN GREATEST(j.created_at, j.waiting_since + ${escalateMinutes})
                  -- A tag added by an edit is news when it was added (GREATEST skips NULL).
                  ELSE GREATEST(j.created_at, j.mentioned_at) END AS notice_at
      FROM judged j
      WHERE j.mentioned OR j.replied OR j.r_created OR j.r_sent OR j.r_wrote OR j.r_mentioned_before
         OR j.r_workshop OR j.r_unowned OR j.r_waiting
    )
  `;
}

export type ForMeFlags = {
  mentioned: boolean;
  replied: boolean;
  r_created: boolean;
  r_sent: boolean;
  r_wrote: boolean;
  r_mentioned_before: boolean;
  r_workshop: boolean;
  r_unowned: boolean;
  r_waiting: boolean;
};

/** Flags of an `fm` row → reasons (same wording rules as `commentReasons`). */
export function reasonsFromFlags(f: ForMeFlags): AudienceReason[] {
  const out: AudienceReason[] = [];
  if (f.replied) out.push("reply");
  else if (f.mentioned) out.push("mention");
  else if (f.r_mentioned_before) out.push("mentionedBefore");
  if (f.r_created) out.push("created");
  if (f.r_sent) out.push("sent");
  if (f.r_wrote) out.push("wrote");
  if (f.r_workshop) out.push("workshop");
  if (f.r_unowned) out.push("unowned");
  if (f.r_waiting) out.push("clientWaiting");
  return sortReasons(out);
}

/**
 * Per order: the threads (line id, null = «Весь заказ») that hold a comment
 * unread for the reader. A row of «Входящие» opens one line thread only when
 * nothing waits in another one.
 */
export async function unreadThreadsForMe(
  reader: AudienceUser,
  orderIds: readonly string[],
  now = new Date(),
): Promise<Map<string, (string | null)[]>> {
  const out = new Map<string, (string | null)[]>();
  if (orderIds.length === 0) return out;
  const rows = await prisma.$queryRaw<Array<{ order_id: string; order_line_id: string | null }>>(Prisma.sql`
    ${forMeCte(reader, now, { orderIds, unreadOnly: true })}
    SELECT DISTINCT order_id, order_line_id FROM fm WHERE unread AND channel = 'comments'
  `);
  for (const r of rows) out.set(r.order_id, [...(out.get(r.order_id) ?? []), r.order_line_id]);
  return out;
}

export type UnreadForMe = { comments: number; client: number };

/** Per order of a page: unread messages for the reader (the red badges). One statement for the whole page. */
export async function unreadForMeByOrder(
  reader: AudienceUser,
  orderIds: readonly string[],
  now = new Date(),
): Promise<Map<string, UnreadForMe>> {
  const out = new Map<string, UnreadForMe>();
  if (orderIds.length === 0 || !isMentionableRole(reader.role)) return out;
  const rows = await prisma.$queryRaw<Array<{ order_id: string; comments: bigint; client: bigint }>>(Prisma.sql`
    ${forMeCte(reader, now, { orderIds, unreadOnly: true })}
    SELECT order_id,
           COUNT(*) FILTER (WHERE channel = 'comments')::bigint AS comments,
           COUNT(*) FILTER (WHERE channel = 'client')::bigint AS client
    FROM fm WHERE unread
    GROUP BY order_id
  `);
  for (const r of rows) out.set(r.order_id, { comments: Number(r.comments), client: Number(r.client) });
  return out;
}

/** What the rule needs about one order, from its own rows (composer «Получат», tests). */
export async function loadAudienceOrder(orderId: string): Promise<AudienceOrder | null> {
  const [order, writers, clientWriters, mentions] = await Promise.all([
    prisma.order.findUnique({
      where: { id: orderId },
      select: { createdBy: true, sentToWorkshopBy: true, isWorkshop: true, status: true },
    }),
    prisma.comment.findMany({ where: { orderId }, distinct: ["userId"], select: { userId: true } }),
    prisma.clientMessage.findMany({ where: { orderId }, distinct: ["userId"], select: { userId: true } }),
    prisma.commentMention.findMany({ where: { comment: { orderId } }, distinct: ["userId"], select: { userId: true } }),
  ]);
  if (!order) return null;
  return {
    createdBy: order.createdBy,
    sentToWorkshopBy: order.sentToWorkshopBy,
    inWorkshop: orderInWorkshop(order),
    writerIds: [...new Set([...writers, ...clientWriters].map((w) => w.userId))],
    mentionedIds: mentions.map((m) => m.userId),
  };
}
