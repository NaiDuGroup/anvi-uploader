import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { z } from "zod";
import { COMMENT_DTO_INCLUDE, toCommentDto } from "@/lib/comments/commentDto";
import { resolveMentionUserIds } from "@/lib/comments/mentions";
import {
  deletedReplyAuthorNames,
  listMentionableStaff,
  markOrderMentionsSeen,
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
import { loadThreadReads, markThreadRead } from "@/lib/comments/readReceiptsDb";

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
 * `{ comments, lines, events, reads }` (line threads, «Решено» log, read
 * receipts per thread) instead of the bare list of messages.
 *
 * `?view=<lineId|all>` (sent only while the panel is on screen): the reader
 * is looking at that thread now — their receipt for it moves to «now».
 * `all` = «Весь заказ», which shows every message. A line that is gone
 * counts as «Весь заказ» (the panel falls back to it too).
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

  const order = await prisma.order.findUnique({ where: { id: orderId }, select: { id: true, deletedAt: true } });
  if (!order || order.deletedAt) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 });
  }

  // Taken before the messages are loaded: the read covers exactly what this answer shows.
  const viewedAt = new Date();
  const [comments, lines] = await Promise.all([
    prisma.comment.findMany({
      where: { orderId },
      include: COMMENT_DTO_INCLUDE,
      orderBy: { createdAt: "asc" },
    }),
    withThreads || (view && view !== "all") ? loadThreadLines(orderId) : Promise.resolve(null),
  ]);
  const deletedNames = await deletedReplyAuthorNames(comments);
  if (view) {
    const viewedLine = view !== "all" && lines?.some((l) => l.id === view) ? view : null;
    await markThreadRead(prisma, { orderId, userId: user.id, orderLineId: viewedLine, at: viewedAt });
  }

  // Opening the thread = reading it, mentions of me included.
  await Promise.all([
    prisma.commentRead.upsert({
      where: { orderId_userId: { orderId, userId: user.id } },
      update: { readAt: new Date() },
      create: { orderId, userId: user.id },
    }),
    markOrderMentionsSeen(orderId, user.id),
  ]);

  const dtos = comments.map((c) => toCommentDto(c, user.id, deletedNames));
  if (!withThreads) return NextResponse.json(dtos);
  const [events, reads] = await Promise.all([loadThreadEvents(orderId), loadThreadReads(orderId)]);
  return NextResponse.json({ comments: dtos, lines: lines ?? [], events, reads });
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
      await tx.commentRead.upsert({
        where: { orderId_userId: { orderId, userId: user.id } },
        update: { readAt: new Date() },
        create: { orderId, userId: user.id },
      });
      // Writing in a thread = having it open: the author's receipt for it moves on.
      await markThreadRead(tx, { orderId, userId: user.id, orderLineId, at: created.createdAt });
      return tx.comment.findUniqueOrThrow({ where: { id: created.id }, include: COMMENT_DTO_INCLUDE });
    });

    return NextResponse.json(toCommentDto(comment, user.id), { status: 201 });
  } catch (error) {
    if (error instanceof PhotoAlreadySentError) {
      return NextResponse.json({ error: "photo_already_sent" }, { status: 409 });
    }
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
