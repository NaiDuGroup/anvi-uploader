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

const commentSchema = z.object({
  /** May be empty when photos come with the message. */
  text: z.string().max(1000).default(""),
  /** Photos uploaded via `/api/discussions/photos/upload-url` (channel `comments`). */
  attachments: attachmentsInputSchema,
  /** Staff picked in the «@» list; the server keeps only real staff still named in the text. */
  mentionedUserIds: z.array(z.string().max(64)).max(50).optional(),
  /** «Ответить»: a message of the same order. */
  replyToId: z.string().max(64).nullish(),
});

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  // Staff only: customers (and the accountant) never get a session here.
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id: orderId } = await params;

  const order = await prisma.order.findUnique({ where: { id: orderId }, select: { id: true, deletedAt: true } });
  if (!order || order.deletedAt) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 });
  }

  const comments = await prisma.comment.findMany({
    where: { orderId },
    include: COMMENT_DTO_INCLUDE,
    orderBy: { createdAt: "asc" },
  });
  const deletedNames = await deletedReplyAuthorNames(comments);

  // Opening the thread = reading it, mentions of me included.
  await Promise.all([
    prisma.commentRead.upsert({
      where: { orderId_userId: { orderId, userId: user.id } },
      update: { readAt: new Date() },
      create: { orderId, userId: user.id },
    }),
    markOrderMentionsSeen(orderId, user.id),
  ]);

  return NextResponse.json(comments.map((c) => toCommentDto(c, user.id, deletedNames)));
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
    if (replyToId) {
      const original = await prisma.comment.findUnique({
        where: { id: replyToId },
        select: { orderId: true, userId: true },
      });
      if (!original || original.orderId !== orderId) {
        return NextResponse.json({ error: "Reply target not found" }, { status: 400 });
      }
      replyToUserId = original.userId;
    }

    const staff = await listMentionableStaff();
    const mentionIds = resolveMentionUserIds({
      text,
      requestedIds: mentionedUserIds ?? [],
      staff,
      authorId: user.id,
      replyToUserId,
    });

    const comment = await prisma.$transaction(async (tx) => {
      const created = await tx.comment.create({
        data: { orderId, userId: user.id, text, replyToId: replyToId ?? null, replyToUserId },
      });
      await syncCommentMentions(tx, created.id, mentionIds);
      await attachPendingPhotos(tx, photos.rows, { commentId: created.id });
      await tx.commentRead.upsert({
        where: { orderId_userId: { orderId, userId: user.id } },
        update: { readAt: new Date() },
        create: { orderId, userId: user.id },
      });
      return tx.comment.findUniqueOrThrow({ where: { id: created.id }, include: COMMENT_DTO_INCLUDE });
    });

    return NextResponse.json(toCommentDto(comment, user.id), { status: 201 });
  } catch (error) {
    if (error instanceof PhotoAlreadySentError) {
      return NextResponse.json({ error: "photo_already_sent" }, { status: 409 });
    }
    console.error("Failed to create comment:", error);
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Validation failed" }, { status: 400 });
    }
    return NextResponse.json({ error: "Failed to create comment" }, { status: 500 });
  }
}
