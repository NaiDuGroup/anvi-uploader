import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { clientMessageUserInclude } from "@/lib/clientMessages";
import { orderMergeRu } from "@/lib/i18n/orderMerge/ru";
import { assertNotMergedAwayInTx, OrderMergedAwayError } from "@/lib/orderMerge/orderMergeServer";
import { deleteLocalFile, listLocalFiles, statLocalFile } from "@/lib/local-storage";
import { deleteObjects, getObjectMeta, isLocalObjectStorage, listObjectsPage } from "@/lib/r2";
import {
  DISCUSSION_PHOTO_MAX_BYTES,
  DISCUSSION_PHOTO_PREFIX,
  PENDING_PHOTO_MAX_AGE_MS,
  checkDiscussionPhoto,
  cleanPhotoFileName,
  isValidDiscussionPhotoKey,
  selectOrphanObjects,
  type AttachmentInput,
  type DiscussionChannel,
} from "./photos";

/**
 * Lifecycle of a chat photo:
 * 1. `upload-url` signs a PUT and records a *pending* row (no message yet,
 *    `uploadedById` = the uploader);
 * 2. sending a message attaches the sender's own pending rows to it (once:
 *    a second send of the same photo gets 409);
 * 3. × on an unsent draft deletes its pending row + object (`discard`);
 * 4. the daily cron removes pending rows older than a day and any object
 *    under `discussions/` that has no row at all.
 */

type AttachData = {
  storageKey: string;
  fileName: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  sortOrder: number;
};

export type AttachCheck =
  | { ok: true; rows: AttachData[] }
  | { ok: false; status: 400 | 409 | 413 | 415; error: string };

/** Raised inside the send transaction when a photo was attached meanwhile (double send). */
export class PhotoAlreadySentError extends Error {
  constructor() {
    super("photo_already_sent");
  }
}

async function storedSize(key: string): Promise<number | null> {
  if (isLocalObjectStorage()) return (await statLocalFile(key))?.size ?? null;
  return (await getObjectMeta(key))?.size ?? null;
}

/** Record an upload the moment its URL is signed (pending until a message takes it). */
export async function recordPendingPhoto(input: {
  orderId: string;
  channel: DiscussionChannel;
  key: string;
  fileName: string;
  mime: string;
  size: number;
  uploadedById: string;
}): Promise<void> {
  await prisma.messageAttachment.create({
    data: {
      orderId: input.orderId,
      channel: input.channel,
      storageKey: input.key,
      fileName: cleanPhotoFileName(input.fileName),
      mime: input.mime,
      sizeBytes: input.size,
      uploadedById: input.uploadedById,
    },
  });
}

/**
 * Photos a message wants to attach: each key must be one this order + channel
 * got an upload URL for (shape + pending row of this very user), uploaded
 * (exists), within the size limit and not attached to a message yet.
 */
export async function checkMessageAttachments(
  inputs: readonly AttachmentInput[],
  orderId: string,
  channel: DiscussionChannel,
  userId: string,
): Promise<AttachCheck> {
  if (inputs.length === 0) return { ok: true, rows: [] };
  const seen = new Set<string>();
  for (const a of inputs) {
    const photo = checkDiscussionPhoto(a.mime, a.size);
    if (!photo.ok) return { ok: false, status: photo.status, error: photo.error };
    if (!isValidDiscussionPhotoKey(a.key, orderId, channel, photo.mime) || seen.has(a.key)) {
      return { ok: false, status: 400, error: "invalid_photo_key" };
    }
    seen.add(a.key);
  }
  const pending = await prisma.messageAttachment.findMany({
    where: { storageKey: { in: [...seen] } },
    select: { storageKey: true, orderId: true, channel: true, uploadedById: true, commentId: true, clientMessageId: true },
  });
  const byKey = new Map(pending.map((p) => [p.storageKey, p]));
  const rows: AttachData[] = [];
  for (const [i, a] of inputs.entries()) {
    const p = byKey.get(a.key);
    if (!p || p.orderId !== orderId || p.channel !== channel || p.uploadedById !== userId) {
      return { ok: false, status: 400, error: "invalid_photo_key" };
    }
    if (p.commentId || p.clientMessageId) return { ok: false, status: 409, error: "photo_already_sent" };
    const size = await storedSize(a.key);
    if (size == null) return { ok: false, status: 400, error: "photo_not_uploaded" };
    if (size > DISCUSSION_PHOTO_MAX_BYTES) return { ok: false, status: 413, error: "photo_too_large" };
    rows.push({
      storageKey: a.key,
      fileName: cleanPhotoFileName(a.fileName),
      sizeBytes: size,
      width: a.width ?? null,
      height: a.height ?? null,
      sortOrder: i,
    });
  }
  return { ok: true, rows };
}

/**
 * Inside the send transaction: move each pending row onto the message. A row
 * that another request attached in the meantime aborts with {@link PhotoAlreadySentError}.
 */
export async function attachPendingPhotos(
  tx: Prisma.TransactionClient,
  rows: readonly AttachData[],
  target: { commentId: string } | { clientMessageId: string },
): Promise<void> {
  for (const r of rows) {
    const { count } = await tx.messageAttachment.updateMany({
      where: { storageKey: r.storageKey, commentId: null, clientMessageId: null },
      data: { ...target, fileName: r.fileName, sizeBytes: r.sizeBytes, width: r.width, height: r.height, sortOrder: r.sortOrder },
    });
    if (count !== 1) throw new PhotoAlreadySentError();
  }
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

/** × on an unsent draft: only the uploader's own pending photo of this order + chat. */
export async function discardPendingPhoto(input: {
  orderId: string;
  channel: DiscussionChannel;
  key: string;
  userId: string;
}): Promise<boolean> {
  const { count } = await prisma.messageAttachment.deleteMany({
    where: {
      storageKey: input.key,
      orderId: input.orderId,
      channel: input.channel,
      uploadedById: input.userId,
      commentId: null,
      clientMessageId: null,
    },
  });
  if (count === 0) return false;
  await deleteDiscussionObjects([input.key]);
  return true;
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
  try {
    const message = await prisma.$transaction(async (tx) => {
      await assertNotMergedAwayInTx(tx, input.orderId, "read");
      const created = await tx.clientMessage.create({
        data: { orderId: input.orderId, userId: input.userId, text: input.text.trim() },
      });
      await attachPendingPhotos(tx, check.rows, { clientMessageId: created.id });
      return tx.clientMessage.findUniqueOrThrow({ where: { id: created.id }, include: clientMessageUserInclude });
    });
    return { ok: true as const, message };
  } catch (error) {
    if (error instanceof PhotoAlreadySentError) return { ok: false as const, status: 409 as const, error: "photo_already_sent" };
    if (error instanceof OrderMergedAwayError) return { ok: false as const, status: 409 as const, error: orderMergeRu.orderGone };
    throw error;
  }
}

export type OrphanSweep = { pendingRemoved: number; strayObjectsRemoved: number; listed: number };

/**
 * Daily cleanup: pending photos never sent within a day (row + object), then
 * objects under `discussions/` older than a day with no row at all. At most
 * `limit` of each per run.
 */
export async function sweepDiscussionOrphans(now = new Date(), limit = 500): Promise<OrphanSweep> {
  const cutoff = new Date(now.getTime() - PENDING_PHOTO_MAX_AGE_MS);
  const stale = await prisma.messageAttachment.findMany({
    where: { commentId: null, clientMessageId: null, createdAt: { lt: cutoff } },
    select: { id: true, storageKey: true },
    take: limit,
  });
  if (stale.length > 0) {
    await deleteDiscussionObjects(stale.map((s) => s.storageKey));
    await prisma.messageAttachment.deleteMany({ where: { id: { in: stale.map((s) => s.id) } } });
  }

  // Objects nobody knows about (e.g. a row deleted while storage was down).
  const listed: { key: string; lastModified: Date }[] = [];
  if (isLocalObjectStorage()) {
    listed.push(...(await listLocalFiles(`${DISCUSSION_PHOTO_PREFIX}/`)));
  } else {
    let token: string | undefined;
    for (let page = 0; page < 20; page++) {
      const res = await listObjectsPage(`${DISCUSSION_PHOTO_PREFIX}/`, token);
      listed.push(...res.objects);
      if (!res.next) break;
      token = res.next;
    }
  }
  const old = listed.filter((o) => o.lastModified < cutoff).map((o) => o.key);
  const known = new Set<string>();
  for (let i = 0; i < old.length; i += 1000) {
    const rows = await prisma.messageAttachment.findMany({
      where: { storageKey: { in: old.slice(i, i + 1000) } },
      select: { storageKey: true },
    });
    for (const r of rows) known.add(r.storageKey);
  }
  const stray = selectOrphanObjects(listed, known, now, PENDING_PHOTO_MAX_AGE_MS, limit);
  await deleteDiscussionObjects(stray);
  return { pendingRemoved: stale.length, strayObjectsRemoved: stray.length, listed: listed.length };
}
