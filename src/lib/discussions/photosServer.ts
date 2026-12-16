import "server-only";
import { prisma } from "@/lib/prisma";
import { clientMessageUserInclude } from "@/lib/clientMessages";
import { deleteLocalFile, statLocalFile } from "@/lib/local-storage";
import { deleteObjects, getObjectMeta, isLocalObjectStorage } from "@/lib/r2";
import {
  DISCUSSION_PHOTO_MAX_BYTES,
  DISCUSSION_PHOTO_PREFIX,
  checkDiscussionPhoto,
  isValidDiscussionPhotoKey,
  type AttachmentInput,
  type DiscussionChannel,
} from "./photos";

type AttachmentRow = {
  orderId: string;
  channel: DiscussionChannel;
  storageKey: string;
  fileName: string;
  mime: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  sortOrder: number;
  uploadedById: string;
};

export type AttachCheck =
  | { ok: true; rows: AttachmentRow[] }
  | { ok: false; status: 400 | 413 | 415; error: string };

async function storedSize(key: string): Promise<number | null> {
  if (isLocalObjectStorage()) return (await statLocalFile(key))?.size ?? null;
  return (await getObjectMeta(key))?.size ?? null;
}

/**
 * Photos a message wants to attach: each key must be one this order + channel
 * got an upload URL for (shape check), uploaded (exists), within the size limit
 * and not attached to another message yet.
 */
export async function checkMessageAttachments(
  inputs: readonly AttachmentInput[],
  orderId: string,
  channel: DiscussionChannel,
  uploadedById: string,
): Promise<AttachCheck> {
  const rows: AttachmentRow[] = [];
  const seen = new Set<string>();
  for (const [i, a] of inputs.entries()) {
    const photo = checkDiscussionPhoto(a.mime, a.size);
    if (!photo.ok) return { ok: false, status: photo.status, error: photo.error };
    if (!isValidDiscussionPhotoKey(a.key, orderId, channel, photo.mime) || seen.has(a.key)) {
      return { ok: false, status: 400, error: "invalid_photo_key" };
    }
    seen.add(a.key);
    const size = await storedSize(a.key);
    if (size == null) return { ok: false, status: 400, error: "photo_not_uploaded" };
    if (size > DISCUSSION_PHOTO_MAX_BYTES) return { ok: false, status: 413, error: "photo_too_large" };
    rows.push({
      orderId,
      channel,
      storageKey: a.key,
      fileName: (a.fileName || "photo").slice(0, 200),
      mime: photo.mime,
      sizeBytes: size,
      width: a.width ?? null,
      height: a.height ?? null,
      sortOrder: i,
      uploadedById,
    });
  }
  if (rows.length > 0) {
    const taken = await prisma.messageAttachment.count({ where: { storageKey: { in: rows.map((r) => r.storageKey) } } });
    if (taken > 0) return { ok: false, status: 400, error: "invalid_photo_key" };
  }
  return { ok: true, rows };
}

/** Delete chat photo objects (only keys under `discussions/`). Storage errors are logged, never thrown. */
export async function deleteDiscussionObjects(input: readonly string[]): Promise<void> {
  const keys = input.filter((k) => k.startsWith(`${DISCUSSION_PHOTO_PREFIX}/`) && !k.includes(".."));
  if (keys.length === 0) return;
  try {
    if (isLocalObjectStorage()) {
      await Promise.all(keys.map((k) => deleteLocalFile(k)));
      return;
    }
    for (let i = 0; i < keys.length; i += 1000) await deleteObjects(keys.slice(i, i + 1000));
  } catch (error) {
    console.error("discussion photo delete failed:", error);
  }
}

/** Storage keys of every chat photo of these orders (before they are deleted for good). */
export async function discussionKeysForOrders(orderIds: readonly string[]): Promise<string[]> {
  if (orderIds.length === 0) return [];
  const rows = await prisma.messageAttachment.findMany({
    where: { orderId: { in: [...orderIds] } },
    select: { storageKey: true },
  });
  return rows.map((r) => r.storageKey);
}

/** The message is created with its photos in one transaction (`clientMessageUserInclude` shape). */
export async function createClientMessageWithPhotos(input: {
  orderId: string;
  userId: string;
  text: string;
  attachments: readonly AttachmentInput[];
}) {
  const check = await checkMessageAttachments(input.attachments, input.orderId, "client", input.userId);
  if (!check.ok) return check;
  const message = await prisma.$transaction(async (tx) => {
    const created = await tx.clientMessage.create({
      data: { orderId: input.orderId, userId: input.userId, text: input.text.trim() },
    });
    if (check.rows.length > 0) {
      await tx.messageAttachment.createMany({
        data: check.rows.map((r) => ({ ...r, clientMessageId: created.id })),
      });
    }
    return tx.clientMessage.findUniqueOrThrow({ where: { id: created.id }, include: clientMessageUserInclude });
  });
  return { ok: true as const, message };
}
