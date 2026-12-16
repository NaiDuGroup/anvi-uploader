import { z } from "zod";

/**
 * Photos in order conversations (pure rules, no DB / storage).
 *
 * Storage: main bucket, `discussions/<orderId>/<channel>/<ms>-<id>.<ext>`.
 * The bucket's lifecycle rules only cover `uploads/` (180 days) and
 * `layouts/` (30 days), so these objects are kept for good. Never put chat
 * photos under those two prefixes.
 *
 * Channels: `comments` = staff-internal thread (staff only), `client` =
 * the chat with the order's client (staff + that client).
 */

export const DISCUSSION_PHOTO_PREFIX = "discussions";
export const DISCUSSION_CHANNELS = ["comments", "client"] as const;
export type DiscussionChannel = (typeof DISCUSSION_CHANNELS)[number];

export const DISCUSSION_PHOTO_MAX_BYTES = 15 * 1024 * 1024;
export const DISCUSSION_PHOTOS_PER_MESSAGE = 10;
/** Client-side: photos whose long side is above this are re-encoded smaller before upload. */
export const DISCUSSION_PHOTO_MAX_SIDE = 2560;

/** Accepted types and the extension the key gets for each. HEIC is not decodable in most browsers. */
export const DISCUSSION_PHOTO_TYPES: Readonly<Record<string, string>> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

export function isDiscussionChannel(v: unknown): v is DiscussionChannel {
  return typeof v === "string" && (DISCUSSION_CHANNELS as readonly string[]).includes(v);
}

export function discussionPhotoExt(mime: string): string | null {
  return DISCUSSION_PHOTO_TYPES[mime.toLowerCase()] ?? null;
}

/** An upload never sent in a message is removed after this long (daily cron). */
export const PENDING_PHOTO_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * Stored / shown file name: no path, no control characters (CR/LF, tabs…),
 * at most 120 characters (the extension kept).
 */
export function cleanPhotoFileName(name: unknown): string {
  const raw = typeof name === "string" ? name : "";
  const base = (raw.split(/[/\\]/).pop() ?? "")
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!base) return "photo";
  if (base.length <= 120) return base;
  const dot = base.lastIndexOf(".");
  const ext = dot > 0 && base.length - dot <= 8 ? base.slice(dot) : "";
  return base.slice(0, 120 - ext.length) + ext;
}

/**
 * Cron: objects under `discussions/` older than `maxAgeMs` that no row knows
 * (neither sent nor pending). Never anything outside the prefix; at most `limit`.
 */
export function selectOrphanObjects(
  objects: readonly { key: string; lastModified: Date }[],
  knownKeys: ReadonlySet<string>,
  now: Date,
  maxAgeMs: number,
  limit: number,
): string[] {
  const cutoff = now.getTime() - maxAgeMs;
  const out: string[] = [];
  for (const o of objects) {
    if (out.length >= limit) break;
    if (!o.key.startsWith(`${DISCUSSION_PHOTO_PREFIX}/`) || o.key.includes("..")) continue;
    if (o.lastModified.getTime() >= cutoff) continue;
    if (knownKeys.has(o.key)) continue;
    out.push(o.key);
  }
  return out;
}

/** Order ids are UUIDs (uuid() default); anything else is refused before it reaches a key. */
const ORDER_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY_ID_RE = "[0-9]{10,16}-[A-Za-z0-9_-]{12}";

export function isOrderIdForKey(orderId: string): boolean {
  return ORDER_ID_RE.test(orderId);
}

export function buildDiscussionPhotoKey(input: {
  orderId: string;
  channel: DiscussionChannel;
  mime: string;
  now: number;
  id: string;
}): string {
  const ext = discussionPhotoExt(input.mime);
  if (!ext) throw new Error("unsupported photo type");
  if (!isOrderIdForKey(input.orderId)) throw new Error("bad order id");
  if (!/^[A-Za-z0-9_-]{12}$/.test(input.id)) throw new Error("bad id");
  return `${DISCUSSION_PHOTO_PREFIX}/${input.orderId.toLowerCase()}/${input.channel}/${input.now}-${input.id}.${ext}`;
}

/**
 * The key a message may attach: exactly the shape {@link buildDiscussionPhotoKey}
 * makes, for this order and channel, with the extension of the declared type.
 * Rules out path tricks (`..`, other prefixes, another order's or the staff
 * thread's photos posted into the client chat).
 */
export function isValidDiscussionPhotoKey(
  key: string,
  orderId: string,
  channel: DiscussionChannel,
  mime: string,
): boolean {
  const ext = discussionPhotoExt(mime);
  if (!ext || !isOrderIdForKey(orderId)) return false;
  const re = new RegExp(`^${DISCUSSION_PHOTO_PREFIX}/${orderId.toLowerCase()}/${channel}/${KEY_ID_RE}\\.${ext}$`);
  return re.test(key);
}

export type PhotoUploadCheck =
  | { ok: true; mime: string; ext: string; size: number }
  | { ok: false; status: 400 | 413 | 415; error: "invalid_size" | "photo_too_large" | "unsupported_photo_type" };

/** Declared type + size of one photo (upload URL request and the attach payload). */
export function checkDiscussionPhoto(contentType: unknown, fileSize: unknown): PhotoUploadCheck {
  if (typeof fileSize !== "number" || !Number.isSafeInteger(fileSize) || fileSize <= 0) {
    return { ok: false, status: 400, error: "invalid_size" };
  }
  if (fileSize > DISCUSSION_PHOTO_MAX_BYTES) return { ok: false, status: 413, error: "photo_too_large" };
  const mime = typeof contentType === "string" ? contentType.trim().toLowerCase() : "";
  const ext = discussionPhotoExt(mime);
  if (!ext) return { ok: false, status: 415, error: "unsupported_photo_type" };
  return { ok: true, mime, ext, size: fileSize };
}

/** One photo in a message POST (after a successful upload). */
export const attachmentInputSchema = z.object({
  key: z.string().min(1).max(300),
  fileName: z.string().max(500).default("photo"),
  mime: z.string().max(50),
  size: z.number().int().positive().max(DISCUSSION_PHOTO_MAX_BYTES),
  width: z.number().int().positive().max(100_000).nullish(),
  height: z.number().int().positive().max(100_000).nullish(),
});
export type AttachmentInput = z.infer<typeof attachmentInputSchema>;

export const attachmentsInputSchema = z.array(attachmentInputSchema).max(DISCUSSION_PHOTOS_PER_MESSAGE).default([]);

/** Message body: text may be empty only when photos come with it. */
export function messageHasContent(text: string, attachmentCount: number): boolean {
  return text.trim().length > 0 || attachmentCount > 0;
}

export type AttachmentDTO = {
  id: string;
  /** Same-origin route that checks access, then serves / redirects to the object. */
  url: string;
  fileName: string;
  mime: string;
  size: number;
  width: number | null;
  height: number | null;
};

export function discussionPhotoUrl(id: string): string {
  return `/api/discussions/photos/${id}`;
}

export function toAttachmentDto(a: {
  id: string;
  fileName: string;
  mime: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
}): AttachmentDTO {
  return {
    id: a.id,
    url: discussionPhotoUrl(a.id),
    fileName: a.fileName,
    mime: a.mime,
    size: a.sizeBytes,
    width: a.width,
    height: a.height,
  };
}

/** Text for lists / quotes: the message text, or «Фото» / «Фото · 3» for a photo-only one. */
export function messagePreviewText(
  text: string,
  photoCount: number,
  photoLabel: (n: number) => string,
): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat) return flat;
  return photoCount > 0 ? photoLabel(photoCount) : "";
}
