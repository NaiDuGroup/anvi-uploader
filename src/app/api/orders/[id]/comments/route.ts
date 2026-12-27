import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { z } from "zod";
import { assertNotMergedAwayInTx, OrderMergedAwayError } from "@/lib/orderMerge/orderMergeServer";
import { mergedAwayResponse } from "@/lib/orderMerge/orderMergeErrors";
import { COMMENT_DTO_INCLUDE, toCommentDto } from "@/lib/comments/commentDto";
import { resolveMentionUserIds } from "@/lib/comments/mentions";
import {
  deletedReplyAuthorNames,
  listMentionableStaff,
  markCommentsRead,
  markMentionsSeen,
  syncCommentMentions,
} from "@/lib/comments/mentionsDb";
import { attachmentsInputSchema, messageHasContent } from "@/lib/discussions/photos";
import { attachPendingPhotos, checkMessageAttachments, PhotoAlreadySentError } from "@/lib/discussions/photosServer";
import { reopenOnNewMessage } from "@/lib/comments/threads";
import {
  addThreadEvent,
  isLineThreadResolved,
  loadThreadEvents,
  loadThreadLines,
  lockLineThread,
} from "@/lib/comments/threadsDb";
import { loadFirstSeen, loadThreadReadRows, moveThreadWatermark, toThreadReads } from "@/lib/comments/readReceiptsDb";
import { newestCreatedAt, WHOLE_ORDER_THREAD_KEY } from "@/lib/comments/readReceipts";
import { orderInWorkshop, type AudienceOrder } from "@/lib/comments/audience";

/** Last message of each thread + every message with mentions (sorted oldest first in, any order out). */
function receiptCandidates<T extends { id: string; createdAt: Date; orderLineId: string | null; mentions: unknown[] }>(
  comments: readonly T[],
): T[] {
  const lastByThread = new Map<string, T>();
  const out = new Map<string, T>();
  for (const c of comments) {
    lastByThread.set(c.orderLineId ?? "", c);
    if (c.mentions.length > 0) out.set(c.id, c);
  }
  for (const c of lastByThread.values()) out.set(c.id, c);
  return [...out.values()];
}

/** The thread's line was deleted between the check and the write. */
class LineGoneError extends Error {}

const commentSchema = z.object({
  /** May be empty when photos come with the message. */
  text: z.string().max(1000).default(""),
  /** Photos uploaded via `/api/discussions/photos/upload-url` (channel `comments`). */
  attachments: attachmentsInputSchema,
  /** Staff picked in the «@» list; the server keeps only real staff still named in the text. */
  mentionedUserIds: z.array(z.string().max(64)).max(50).optional(),
  /** «Ответить»: a message of the same order. */
  replyToId: z.string().max(64).nullish(),
  /** Thread: a line of this order; null / omitted = «Весь заказ». A reply takes the original's line. */
  orderLineId: z.string().max(64).nullish(),
});

/**
 * GET — the order's staff discussion. `?threads=1` answers
 * `{ comments, lines, events, reads, audience, readBefore }` (line threads,
 * «Решено» log, read receipts per thread, what «Получат» needs, the reader's
 * watermarks before this load for the «Новое» divider) instead of the bare list
 * of messages.
 *
 * `?view=<lineId|all>` (sent only while someone is looking at the panel, see
 * `readerIsAttending`): the reader has SEEN that thread up to its newest
 * message in this answer. A line reads its own messages and mentions only;
 * `all` = «Весь заказ», which shows every message, reads the whole order. A
 * line that is gone counts as «Весь заказ» (the panel falls back to it too).
 * Nothing is written when the watermark would not move. `&through=<iso>` (tabs
 * opened before an update): the receipt goes no further than that.
 *
 * `?seen=0`: the panel is open but nobody looks at it (hidden tab, idle user) —
 * nothing is marked read, as in the client chat. No `view`: the whole order is
 * read, without a receipt.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  // Staff only: customers (and the accountant) never get a session here.
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id: orderId } = await params;
  const withThreads = request.nextUrl.searchParams.get("threads") === "1";
  const view = request.nextUrl.searchParams.get("view");
  const looking = request.nextUrl.searchParams.get("seen") !== "0";
  const throughParam = request.nextUrl.searchParams.get("through");
  const throughCap = throughParam && Number.isFinite(Date.parse(throughParam)) ? new Date(throughParam) : null;

  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { id: true, deletedAt: true, createdBy: true, sentToWorkshopBy: true, isWorkshop: true, status: true },
  });
  if (!order || order.deletedAt) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 });
  }

  const [comments, lines, readRows, events, chatWriters, myRead] = await Promise.all([
    prisma.comment.findMany({
      where: { orderId },
      include: COMMENT_DTO_INCLUDE,
      orderBy: { createdAt: "asc" },
    }),
    withThreads || (view && view !== "all") ? loadThreadLines(orderId) : Promise.resolve(null),
    withThreads || view ? loadThreadReadRows(orderId) : Promise.resolve([]),
    withThreads ? loadThreadEvents(orderId) : Promise.resolve([]),
    withThreads
      ? prisma.clientMessage.findMany({ where: { orderId }, distinct: ["userId"], select: { userId: true } })
      : Promise.resolve([]),
    prisma.commentRead.findUnique({ where: { orderId_userId: { orderId, userId: user.id } }, select: { readAt: true } }),
  ]);
  const deletedNames = await deletedReplyAuthorNames(comments);

  // What the reader looks at: one line thread, or every message of the order.
  const viewedLine = view && view !== "all" && lines?.some((l) => l.id === view) ? view : null;
  const shown = viewedLine ? comments.filter((c) => c.orderLineId === viewedLine) : comments;

  // Read up to the newest message of this answer, never up to the clock: a message whose
  // transaction commits later may be stamped before «now», and nobody has seen it.
  const newestShown = newestCreatedAt(shown);
  const readTo = looking && !viewedLine && newestShown && !(myRead && myRead.readAt >= newestShown) ? newestShown : null;
  const seenMentionIds = looking
    ? shown.flatMap((c) => c.mentions.filter((m) => m.userId === user.id && !m.seenAt).map((m) => m.id))
    : [];

  // Watermark of the viewed thread: its receipts, and for a line also what is unread there.
  let move: { threadKey: string; seenThrough: Date; at: Date } | null = null;
  if (view && looking) {
    const newest = newestCreatedAt(shown, throughCap);
    const threadKey = viewedLine ?? WHOLE_ORDER_THREAD_KEY;
    const mine = readRows.filter(
      (r) => r.userId === user.id && (r.threadKey === threadKey || (viewedLine && r.threadKey === WHOLE_ORDER_THREAD_KEY)),
    );
    const current = Math.max(0, ...mine.map((r) => r.seenThrough.getTime()));
    if (newest && newest.getTime() > current) move = { threadKey, seenThrough: newest, at: new Date() };
  }

  // Messages that can carry a receipt: the last one of each thread (the last of all is one
  // of them) and every message with @mentions — their first-seen times come from the move log.
  const receiptMessages = withThreads ? receiptCandidates(comments) : [];

  const [, , , firstSeen] = await Promise.all([
    readTo ? markCommentsRead(orderId, user.id, readTo) : null,
    seenMentionIds.length > 0 ? markMentionsSeen(seenMentionIds, new Date()) : null,
    move ? moveThreadWatermark(prisma, { orderId, userId: user.id, ...move }) : null,
    loadFirstSeen(orderId, receiptMessages),
  ]);

  const dtos = comments.map((c) => toCommentDto(c, user.id, deletedNames));
  if (!withThreads) return NextResponse.json(dtos);
  const rows = move
    ? [
        ...readRows.filter((r) => !(r.userId === user.id && r.threadKey === move.threadKey)),
        { threadKey: move.threadKey, userId: user.id, seenThrough: move.seenThrough, readAt: move.at },
      ]
    : readRows;
  const audience: AudienceOrder = {
    createdBy: order.createdBy,
    sentToWorkshopBy: order.sentToWorkshopBy,
    inWorkshop: orderInWorkshop(order),
    writerIds: [...new Set([...comments, ...chatWriters].map((w) => w.userId))],
    mentionedIds: [...new Set(comments.flatMap((c) => c.mentions.map((m) => m.userId)))],
  };
  return NextResponse.json({
    comments: dtos,
    lines: lines ?? [],
    events,
    reads: toThreadReads(rows),
    firstSeen,
    audience,
    readBefore: {
      order: myRead?.readAt ?? null,
      lines: Object.fromEntries(
        readRows
          .filter((r) => r.userId === user.id && r.threadKey !== WHOLE_ORDER_THREAD_KEY)
          .map((r) => [r.threadKey, r.seenThrough]),
      ),
    },
  });
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id: orderId } = await params;

  const order = await prisma.order.findUnique({ where: { id: orderId }, select: { id: true, deletedAt: true } });
  if (!order || order.deletedAt) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 });
  }

  try {
    const body = await request.json();
    const parsed = commentSchema.parse(body);
    const { mentionedUserIds, replyToId, attachments } = parsed;
    const text = parsed.text.trim();
    if (!messageHasContent(text, attachments.length)) {
      return NextResponse.json({ error: "Validation failed" }, { status: 400 });
    }
    const photos = await checkMessageAttachments(attachments, orderId, "comments", user.id);
    if (!photos.ok) {
      return NextResponse.json({ error: photos.error }, { status: photos.status });
    }

    let replyToUserId: string | null = null;
    let orderLineId: string | null = parsed.orderLineId ?? null;
    if (replyToId) {
      const original = await prisma.comment.findUnique({
        where: { id: replyToId },
        select: { orderId: true, userId: true, orderLineId: true },
      });
      if (!original || original.orderId !== orderId) {
        return NextResponse.json({ error: "Reply target not found" }, { status: 400 });
      }
      replyToUserId = original.userId;
      // A reply stays in the thread of the message it answers.
      orderLineId = original.orderLineId;
    }
    if (orderLineId) {
      const line = await prisma.orderLine.findUnique({ where: { id: orderLineId }, select: { orderId: true } });
      if (!line || line.orderId !== orderId) {
        return NextResponse.json({ error: "Line not found" }, { status: 400 });
      }
    }
    const threadLineId = orderLineId;

    const staff = await listMentionableStaff();
    const mentionIds = resolveMentionUserIds({
      text,
      requestedIds: mentionedUserIds ?? [],
      staff,
      authorId: user.id,
      replyToUserId,
    });

    const comment = await prisma.$transaction(async (tx) => {
      await assertNotMergedAwayInTx(tx, orderId, "read");
      if (threadLineId) {
        // Same lock as «Отметить решённой»: the auto-reopen below cannot race a press.
        await lockLineThread(tx, threadLineId);
        // The line may have been removed since the check above (order edited meanwhile).
        const still = await tx.orderLine.findUnique({ where: { id: threadLineId }, select: { orderId: true } });
        if (!still || still.orderId !== orderId) throw new LineGoneError();
      }
      const created = await tx.comment.create({
        data: { orderId, userId: user.id, text, replyToId: replyToId ?? null, replyToUserId, orderLineId },
      });
      // A new message in a resolved line thread reopens it (logged as by its author).
      if (orderLineId) {
        const reopen = reopenOnNewMessage(await isLineThreadResolved(orderLineId, tx));
        if (reopen) await addThreadEvent(tx, { orderId, orderLineId, ...reopen, byUserId: user.id });
      }
      await syncCommentMentions(tx, created.id, mentionIds);
      await attachPendingPhotos(tx, photos.rows, { commentId: created.id });
      return tx.comment.findUniqueOrThrow({ where: { id: created.id }, include: COMMENT_DTO_INCLUDE });
    });

    return NextResponse.json(toCommentDto(comment, user.id), { status: 201 });
  } catch (error) {
    if (error instanceof PhotoAlreadySentError) {
      return NextResponse.json({ error: "photo_already_sent" }, { status: 409 });
    }
    if (error instanceof OrderMergedAwayError) return mergedAwayResponse();
    if (error instanceof LineGoneError) {
      return NextResponse.json({ error: "Line not found" }, { status: 400 });
    }
    console.error("Failed to create comment:", error);
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Validation failed" }, { status: 400 });
    }
    return NextResponse.json({ error: "Failed to create comment" }, { status: 500 });
  }
}
