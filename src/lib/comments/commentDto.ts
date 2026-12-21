import type { Prisma } from "@prisma/client";
import { replySnippet } from "./mentions";
import { toAttachmentDto, type AttachmentDTO } from "@/lib/discussions/photos";

/** What the comment routes load for every message. */
export const COMMENT_DTO_INCLUDE = {
  user: { select: { id: true, name: true, displayName: true, role: true } },
  replyTo: {
    select: {
      id: true,
      text: true,
      user: { select: { name: true, displayName: true } },
      _count: { select: { attachments: true } },
    },
  },
  attachments: {
    orderBy: { sortOrder: "asc" },
    select: { id: true, fileName: true, mime: true, sizeBytes: true, width: true, height: true },
  },
  mentions: {
    select: {
      id: true,
      userId: true,
      seenAt: true,
      user: { select: { name: true, displayName: true } },
    },
  },
} satisfies Prisma.CommentInclude;

export type CommentWithDto = Prisma.CommentGetPayload<{ include: typeof COMMENT_DTO_INCLUDE }>;

export type CommentDTO = {
  id: string;
  text: string;
  createdAt: Date;
  editedAt: Date | null;
  userId: string;
  userName: string;
  userRole: string;
  isOwn: boolean;
  /** Quote of the answered message; `deleted` when it is gone. Null = not a reply. */
  replyTo: {
    id: string | null;
    userName: string | null;
    snippet: string | null;
    deleted: boolean;
    /** Photos of the answered message (a photo-only message quotes as «Фото»). */
    photoCount?: number;
  } | null;
  /** Photos of this message (may be the only content: `text` is then ""). */
  attachments: AttachmentDTO[];
  /** Thread: the order line it belongs to; null = «Весь заказ». */
  orderLineId: string | null;
  /** Mentioned staff (ids + shown names) — the composer keeps them when editing, bubbles chip them. */
  mentions: { userId: string; name: string }[];
  /** This message mentions the reader. */
  mentionsMe: boolean;
};

export function toCommentDto(
  c: CommentWithDto,
  viewerId: string,
  replyToUserNames?: ReadonlyMap<string, string>,
): CommentDTO {
  let replyTo: CommentDTO["replyTo"] = null;
  if (c.replyTo) {
    replyTo = {
      id: c.replyTo.id,
      userName: c.replyTo.user.displayName ?? c.replyTo.user.name,
      snippet: replySnippet(c.replyTo.text),
      deleted: false,
      photoCount: c.replyTo._count.attachments,
    };
  } else if (c.replyToUserId) {
    replyTo = {
      id: null,
      userName: replyToUserNames?.get(c.replyToUserId) ?? null,
      snippet: null,
      deleted: true,
    };
  }
  return {
    id: c.id,
    text: c.text,
    createdAt: c.createdAt,
    editedAt: c.editedAt,
    userId: c.userId,
    userName: c.user.displayName ?? c.user.name,
    userRole: c.user.role,
    isOwn: c.userId === viewerId,
    replyTo,
    mentions: c.mentions.map((m) => ({ userId: m.userId, name: m.user.displayName ?? m.user.name })),
    mentionsMe: c.mentions.some((m) => m.userId === viewerId),
    attachments: c.attachments.map(toAttachmentDto),
    orderLineId: c.orderLineId,
  };
}
