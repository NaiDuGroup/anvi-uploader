import { describe, expect, it } from "vitest";
import {
  DISCUSSION_PHOTO_MAX_BYTES,
  DISCUSSION_PHOTOS_PER_MESSAGE,
  attachmentsInputSchema,
  buildDiscussionPhotoKey,
  checkDiscussionPhoto,
  cleanPhotoFileName,
  isValidDiscussionPhotoKey,
  selectOrphanObjects,
  messageHasContent,
  messagePreviewText,
  toAttachmentDto,
} from "./photos";
import { clientMessageSchema, serializeClientMessage } from "@/lib/clientMessages";
import {
  clipboardImagesToAttach,
  imageFilesOf,
  photoRejectReason,
  preparedPhotoRejectReason,
} from "@/components/discussions/usePhotoDrafts";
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
    expect(photoRejectReason(f("a.jpg", "image/jpeg"), inboxRu)).toBeNull();
  });
  it("the 15 MB limit applies after downscaling; a GIF is checked as it is", () => {
    // A 20 MB camera JPEG may shrink: not refused up front.
    expect(photoRejectReason(f("a.jpg", "image/jpeg", 20 * 1024 * 1024), inboxRu)).toBeNull();
    expect(photoRejectReason(f("a.gif", "image/gif", DISCUSSION_PHOTO_MAX_BYTES + 1), inboxRu)).toContain("15 МБ");
    expect(preparedPhotoRejectReason(DISCUSSION_PHOTO_MAX_BYTES + 1, inboxRu)).toContain("15 МБ");
    expect(preparedPhotoRejectReason(3 * 1024 * 1024, inboxRu)).toBeNull();
  });
  it("paste: text from Excel / Word wins over the picture of the cells", () => {
    const img = f("image.png", "image/png");
    const clip = (types: Record<string, string>, files: File[]) => ({
      files: files as unknown as FileList,
      getData: (t: string) => types[t] ?? "",
    });
    expect(clipboardImagesToAttach(clip({}, [img]))).toHaveLength(1);
    expect(clipboardImagesToAttach(clip({ "text/plain": "A1\tB1" }, [img]))).toHaveLength(0);
    expect(clipboardImagesToAttach(clip({ "text/html": "<table><tr><td>1</td></tr></table>" }, [img]))).toHaveLength(0);
    expect(clipboardImagesToAttach(clip({ "text/plain": "   " }, [img]))).toHaveLength(1);
    expect(clipboardImagesToAttach(clip({ "text/plain": "hi" }, []))).toHaveLength(0);
    expect(clipboardImagesToAttach(null)).toEqual([]);
  });
});

describe("file names", () => {
  it("strips paths and control characters, caps the length", () => {
    expect(cleanPhotoFileName("a\r\nb\u0000c.jpg")).toBe("a b c.jpg");
    expect(cleanPhotoFileName("../../etc/passwd")).toBe("passwd");
    expect(cleanPhotoFileName("C:\\x\\Фото 1.png")).toBe("Фото 1.png");
    expect(cleanPhotoFileName("")).toBe("photo");
    expect(cleanPhotoFileName(42)).toBe("photo");
    const long = cleanPhotoFileName(`${"я".repeat(300)}.jpeg`);
    expect(long).toHaveLength(120);
    expect(long.endsWith(".jpeg")).toBe(true);
  });
});

describe("orphan sweep selection", () => {
  const now = new Date("2026-12-17T03:40:00Z");
  const day = 24 * 60 * 60 * 1000;
  const at = (h: number) => new Date(now.getTime() - h * 60 * 60 * 1000);
  const objs = [
    { key: `discussions/${ORDER}/client/1-a.jpg`, lastModified: at(30) }, // old, unknown → delete
    { key: `discussions/${ORDER}/client/2-b.jpg`, lastModified: at(30) }, // old, known → keep
    { key: `discussions/${ORDER}/client/3-c.jpg`, lastModified: at(2) }, // fresh upload → keep
    { key: `uploads/4-d.jpg`, lastModified: at(99) }, // other prefix → never
    { key: `discussions/../uploads/5-e.jpg`, lastModified: at(99) }, // traversal → never
    { key: `discussions/${ORDER}/comments/6-f.png`, lastModified: at(25) }, // old, unknown → delete
  ];
  it("old, unknown, inside the prefix only", () => {
    const known = new Set([`discussions/${ORDER}/client/2-b.jpg`]);
    expect(selectOrphanObjects(objs, known, now, day, 100)).toEqual([
      `discussions/${ORDER}/client/1-a.jpg`,
      `discussions/${ORDER}/comments/6-f.png`,
    ]);
  });
  it("respects the batch limit", () => {
    expect(selectOrphanObjects(objs, new Set(), now, day, 1)).toEqual([`discussions/${ORDER}/client/1-a.jpg`]);
  });
});
