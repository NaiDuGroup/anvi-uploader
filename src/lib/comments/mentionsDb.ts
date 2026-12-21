import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { MENTIONABLE_ROLES, type MentionCandidate } from "./mentions";
import type { CommentWithDto } from "./commentDto";

type Tx = Prisma.TransactionClient | typeof prisma;

/** Staff that can be mentioned (and read the internal thread), sorted by shown name. */
export async function listMentionableStaff(db: Tx = prisma): Promise<MentionCandidate[]> {
  const rows = await db.user.findMany({
    where: { role: { in: [...MENTIONABLE_ROLES] } },
    select: { id: true, name: true, displayName: true, role: true },
  });
  return rows
    .map((u) => ({ id: u.id, name: (u.displayName ?? u.name).trim(), role: u.role }))
    .filter((u) => u.name.length > 0)
    .sort((a, b) => a.name.localeCompare(b.name, "ru"));
}

/**
 * Make the comment's mention rows exactly `userIds`: rows for removed users go,
 * new ones are added, kept ones keep their `seenAt`.
 */
export async function syncCommentMentions(db: Tx, commentId: string, userIds: readonly string[]): Promise<void> {
  await db.commentMention.deleteMany({
    where: { commentId, ...(userIds.length > 0 ? { userId: { notIn: [...userIds] } } : {}) },
  });
  if (userIds.length > 0) {
    await db.commentMention.createMany({
      data: userIds.map((userId) => ({ commentId, userId })),
      skipDuplicates: true,
    });
  }
}

/** The user has read the order's comments up to `readAt`. A slow older answer never moves it back. */
export async function markCommentsRead(orderId: string, userId: string, readAt: Date): Promise<void> {
  await prisma.$executeRaw`
    INSERT INTO comment_reads (id, order_id, user_id, read_at)
    VALUES (gen_random_uuid()::text, ${orderId}, ${userId}, ${readAt})
    ON CONFLICT (order_id, user_id) DO UPDATE SET read_at = GREATEST(comment_reads.read_at, EXCLUDED.read_at)
  `;
}

/** The user looked at the order's thread: every mention of them made there up to `readAt` is seen. */
export async function markOrderMentionsSeen(orderId: string, userId: string, readAt: Date): Promise<number> {
  const res = await prisma.commentMention.updateMany({
    where: { userId, seenAt: null, createdAt: { lte: readAt }, comment: { orderId } },
    data: { seenAt: readAt },
  });
  return res.count;
}

/** Orders (of `orderIds`) where `userId` has an unseen mention — the red «@» chip. */
export async function getUnseenMentionOrderIds(orderIds: readonly string[], userId: string): Promise<Set<string>> {
  if (orderIds.length === 0) return new Set();
  const rows = await prisma.$queryRaw<Array<{ order_id: string }>>`
    SELECT DISTINCT c.order_id
    FROM comment_mentions m
    JOIN comments c ON c.id = m.comment_id
    WHERE m.user_id = ${userId}
      AND m.seen_at IS NULL
      AND c.order_id = ANY(${[...orderIds]})
  `;
  return new Set(rows.map((r) => r.order_id));
}

/** Names of the authors of answered messages that were deleted since («сообщение удалено»). */
export async function deletedReplyAuthorNames(comments: readonly CommentWithDto[]): Promise<Map<string, string>> {
  const ids = [...new Set(comments.filter((c) => !c.replyTo && c.replyToUserId).map((c) => c.replyToUserId!))];
  if (ids.length === 0) return new Map();
  const users = await prisma.user.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true, displayName: true },
  });
  return new Map(users.map((u) => [u.id, u.displayName ?? u.name]));
}
