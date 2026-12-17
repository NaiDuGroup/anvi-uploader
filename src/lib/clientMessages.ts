import { z } from "zod";
import { attachmentsInputSchema, messageHasContent, toAttachmentDto, type AttachmentDTO } from "@/lib/discussions/photos";

/**
 * Shared validation for posting a client-channel message (staff or cabinet):
 * text, photos (already uploaded via `/api/discussions/photos/upload-url`), or both.
 */
export const clientMessageSchema = z
  .object({
    text: z.string().max(1000).default(""),
    attachments: attachmentsInputSchema,
  })
  .refine((v) => messageHasContent(v.text, v.attachments.length), { message: "empty_message" });

export type ClientMessageDTO = {
  id: string;
  text: string;
  createdAt: Date;
  editedAt: Date | null;
  /** True when the author is studio staff (role !== "customer"). */
  isStaff: boolean;
  /** True when the author is the requesting user. */
  isOwn: boolean;
  /** Author's display name. Empty for staff in the cabinet API (the client sees «Студия», never who). */
  authorName: string;
  /** Photos (the message may be photo-only: `text` is then ""). */
  attachments: AttachmentDTO[];
};

type RawClientMessage = {
  id: string;
  text: string;
  createdAt: Date;
  editedAt: Date | null;
  userId: string;
  user: { name: string; displayName: string | null; role: string };
  attachments?: { id: string; fileName: string; mime: string; sizeBytes: number; width: number | null; height: number | null }[];
};

/** Prisma `include` shared by both message routes so author fields stay in sync. */
export const clientMessageUserInclude = {
  user: { select: { name: true, displayName: true, role: true } },
  attachments: {
    orderBy: { sortOrder: "asc" },
    select: { id: true, fileName: true, mime: true, sizeBytes: true, width: true, height: true },
  },
} as const;

export function serializeClientMessage(
  m: RawClientMessage,
  currentUserId: string,
  opts: { hideStaffNames?: boolean } = {},
): ClientMessageDTO {
  const isStaff = m.user.role !== "customer";
  return {
    id: m.id,
    text: m.text,
    createdAt: m.createdAt,
    editedAt: m.editedAt,
    isStaff,
    isOwn: m.userId === currentUserId,
    authorName: isStaff && opts.hideStaffNames ? "" : (m.user.displayName ?? m.user.name),
    attachments: (m.attachments ?? []).map(toAttachmentDto),
  };
}
