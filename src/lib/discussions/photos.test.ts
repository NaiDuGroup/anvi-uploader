import { describe, expect, it } from "vitest";
import {
  DISCUSSION_PHOTO_MAX_BYTES,
  DISCUSSION_PHOTOS_PER_MESSAGE,
  attachmentsInputSchema,
  buildDiscussionPhotoKey,
  checkDiscussionPhoto,
  isValidDiscussionPhotoKey,
  messageHasContent,
  messagePreviewText,
  toAttachmentDto,
} from "./photos";
import { clientMessageSchema, serializeClientMessage } from "@/lib/clientMessages";
import { imageFilesOf, photoRejectReason } from "@/components/discussions/usePhotoDrafts";
import { inboxRu } from "@/lib/i18n/inbox/ru";

const ORDER = "0b6f3c1e-9a7d-4c3e-8f21-1a2b3c4d5e6f";
const OTHER = "7d1e2f3a-4b5c-4d6e-8f70-112233445566";
const ID = "AbCdEf_-1234";

describe("photo keys", () => {
  it("builds keys under discussions/<order>/<channel>/, never uploads/ or layouts/", () => {
    const key = buildDiscussionPhotoKey({ orderId: ORDER, channel: "client", mime: "image/png", now: 1765843200000, id: ID });
    expect(key).toBe(`discussions/${ORDER}/client/1765843200000-${ID}.png`);
    expect(key.startsWith("uploads/") || key.startsWith("layouts/")).toBe(false);
  });
  it("refuses a bad order id, type or random id", () => {
    expect(() => buildDiscussionPhotoKey({ orderId: "../x", channel: "client", mime: "image/png", now: 1, id: ID })).toThrow();
    expect(() => buildDiscussionPhotoKey({ orderId: ORDER, channel: "client", mime: "application/pdf", now: 1, id: ID })).toThrow();
    expect(() => buildDiscussionPhotoKey({ orderId: ORDER, channel: "client", mime: "image/png", now: 1, id: "../../etc" })).toThrow();
  });
  it("accepts only the exact shape for this order, channel and type", () => {
    const key = buildDiscussionPhotoKey({ orderId: ORDER, channel: "comments", mime: "image/jpeg", now: 1765843200000, id: ID });
    expect(isValidDiscussionPhotoKey(key, ORDER, "comments", "image/jpeg")).toBe(true);
    // Another order, the other channel (staff photo into the client chat), another type.
    expect(isValidDiscussionPhotoKey(key, OTHER, "comments", "image/jpeg")).toBe(false);
    expect(isValidDiscussionPhotoKey(key, ORDER, "client", "image/jpeg")).toBe(false);
    expect(isValidDiscussionPhotoKey(key, ORDER, "comments", "image/png")).toBe(false);
  });
  it("rejects traversal and foreign prefixes", () => {
    for (const k of [
      `discussions/${ORDER}/comments/../../uploads/1765843200000-${ID}.jpg`,
      `uploads/1765843200000-${ID}.jpg`,
      `layouts/${ORDER}/comments/1765843200000-${ID}.jpg`,
      `discussions/${ORDER}/comments/1765843200000-${ID}.jpg/../x.jpg`,
      `discussions/${ORDER}/comments/1765843200000-${ID}.jpg.html`,
      `/discussions/${ORDER}/comments/1765843200000-${ID}.jpg`,
      `discussions/${ORDER.toUpperCase()}x/comments/1765843200000-${ID}.jpg`,
    ]) {
      expect(isValidDiscussionPhotoKey(k, ORDER, "comments", "image/jpeg"), k).toBe(false);
    }
  });
});

describe("checkDiscussionPhoto", () => {
  it("accepts jpg/png/webp/gif up to 15 MB", () => {
    for (const t of ["image/jpeg", "image/png", "image/webp", "image/gif", "IMAGE/PNG"]) {
      expect(checkDiscussionPhoto(t, 1000).ok).toBe(true);
    }
    expect(checkDiscussionPhoto("image/jpeg", DISCUSSION_PHOTO_MAX_BYTES).ok).toBe(true);
  });
  it("refuses other types, too large and bad sizes", () => {
    expect(checkDiscussionPhoto("application/pdf", 10)).toMatchObject({ ok: false, status: 415 });
    expect(checkDiscussionPhoto("image/svg+xml", 10)).toMatchObject({ ok: false, status: 415 });
    expect(checkDiscussionPhoto("image/heic", 10)).toMatchObject({ ok: false, status: 415 });
    expect(checkDiscussionPhoto("image/jpeg", DISCUSSION_PHOTO_MAX_BYTES + 1)).toMatchObject({ ok: false, status: 413 });
    expect(checkDiscussionPhoto("image/jpeg", 0)).toMatchObject({ ok: false, status: 400 });
    expect(checkDiscussionPhoto("image/jpeg", "5")).toMatchObject({ ok: false, status: 400 });
    expect(checkDiscussionPhoto("image/jpeg", 1.5)).toMatchObject({ ok: false, status: 400 });
  });
});

describe("message payload", () => {
  const photo = { key: "k", fileName: "a.jpg", mime: "image/jpeg", size: 10 };
  it("at most 10 photos per message", () => {
    expect(attachmentsInputSchema.safeParse(Array(DISCUSSION_PHOTOS_PER_MESSAGE).fill(photo)).success).toBe(true);
    expect(attachmentsInputSchema.safeParse(Array(DISCUSSION_PHOTOS_PER_MESSAGE + 1).fill(photo)).success).toBe(false);
    expect(attachmentsInputSchema.safeParse([{ ...photo, size: DISCUSSION_PHOTO_MAX_BYTES + 1 }]).success).toBe(false);
  });
  it("text may be empty only with photos", () => {
    expect(messageHasContent("  ", 0)).toBe(false);
    expect(messageHasContent("", 1)).toBe(true);
    expect(clientMessageSchema.safeParse({ text: "" }).success).toBe(false);
    expect(clientMessageSchema.safeParse({ text: "", attachments: [photo] }).success).toBe(true);
    expect(clientMessageSchema.safeParse({ text: "hi" }).success).toBe(true);
  });
});

describe("DTO + preview text", () => {
  it("attachment DTO points at the access-checked route, not the storage key", () => {
    const dto = toAttachmentDto({ id: "a1", fileName: "x.png", mime: "image/png", sizeBytes: 5, width: 10, height: 20 });
    expect(dto).toEqual({ id: "a1", url: "/api/discussions/photos/a1", fileName: "x.png", mime: "image/png", size: 5, width: 10, height: 20 });
    expect(Object.keys(dto)).not.toContain("storageKey");
  });
  it("client message DTO carries photos", () => {
    const m = serializeClientMessage(
      {
        id: "m",
        text: "",
        createdAt: new Date(0),
        editedAt: null,
        userId: "u",
        user: { name: "n", displayName: null, role: "customer" },
        attachments: [{ id: "a1", fileName: "x.png", mime: "image/png", sizeBytes: 5, width: null, height: null }],
      },
      "u",
    );
    expect(m.attachments.map((a) => a.url)).toEqual(["/api/discussions/photos/a1"]);
  });
  it("photo-only messages read «Фото» / «Фото · 3»", () => {
    expect(messagePreviewText("", 1, inboxRu.photo)).toBe("Фото");
    expect(messagePreviewText(" \n", 3, inboxRu.photo)).toBe("Фото · 3");
    expect(messagePreviewText("Смотри", 3, inboxRu.photo)).toBe("Смотри");
    expect(messagePreviewText("", 0, inboxRu.photo)).toBe("");
  });
});

describe("composer file checks", () => {
  const f = (name: string, type: string, size = 10) => new File([new Uint8Array(size)], name, { type });
  it("splits images from other files", () => {
    const { images, others } = imageFilesOf([f("a.png", "image/png"), f("b.pdf", "application/pdf")]);
    expect(images.map((x) => x.name)).toEqual(["a.png"]);
    expect(others).toBe(1);
  });
  it("explains why a photo is refused", () => {
    expect(photoRejectReason(f("a.heic", "image/heic"), inboxRu)).toBe(inboxRu.photoBadType);
    expect(photoRejectReason(f("a.jpg", "image/jpeg", DISCUSSION_PHOTO_MAX_BYTES + 1), inboxRu)).toContain("15 МБ");
    expect(photoRejectReason(f("a.jpg", "image/jpeg"), inboxRu)).toBeNull();
  });
});
