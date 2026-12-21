"use client";

import { useCallback, useEffect, useRef, useState, type ClipboardEvent, type DragEvent } from "react";
import {
  DISCUSSION_PHOTO_MAX_BYTES,
  DISCUSSION_PHOTOS_PER_MESSAGE,
  discussionPhotoExt,
  type AttachmentInput,
  type DiscussionChannel,
} from "@/lib/discussions/photos";
import type { InboxDictionary } from "@/lib/i18n/inbox/types";
import { preparePhoto } from "./preparePhoto";

export type PhotoDraft = {
  localId: string;
  previewUrl: string;
  fileName: string;
  status: "preparing" | "uploading" | "done" | "error";
  progress: number;
  file?: File;
  key?: string;
  mime?: string;
  size?: number;
  width?: number | null;
  height?: number | null;
};

/** Image files of a clipboard / drop (other files are reported, not added). */
export function imageFilesOf(list: FileList | readonly File[] | null | undefined): { images: File[]; others: number } {
  const files = list ? Array.from(list) : [];
  const images = files.filter((f) => f.type.startsWith("image/"));
  return { images, others: files.length - images.length };
}

/**
 * Why a file cannot be attached, or null — before preparing it. The size
 * limit is checked here only for GIFs (sent as they are); other photos are
 * checked after {@link preparePhoto} drew them smaller, so a 20 MB camera
 * JPEG that shrinks below 15 MB is fine.
 */
export function photoRejectReason(file: File, t: InboxDictionary): string | null {
  if (!discussionPhotoExt(file.type)) return t.photoBadType;
  if (file.type === "image/gif" && file.size > DISCUSSION_PHOTO_MAX_BYTES) {
    return t.photoTooLarge(DISCUSSION_PHOTO_MAX_BYTES / 1024 / 1024);
  }
  return null;
}

/** Size check after preparing (the bytes that will actually be uploaded). */
export function preparedPhotoRejectReason(size: number, t: InboxDictionary): string | null {
  return size > DISCUSSION_PHOTO_MAX_BYTES ? t.photoTooLarge(DISCUSSION_PHOTO_MAX_BYTES / 1024 / 1024) : null;
}

/**
 * Paste rule: when the clipboard carries text (Excel / Word / Sheets put both
 * the text and a picture of the cells), paste the text only — attach images
 * only for a pure image paste (screenshot, copied photo).
 */
export function clipboardImagesToAttach(data: Pick<DataTransfer, "files" | "getData"> | null | undefined): File[] {
  if (!data) return [];
  const text = (data.getData("text/plain") || "").trim() || (data.getData("text/html") || "").trim();
  if (text) return [];
  return imageFilesOf(data.files).images;
}

/** Discard an uploaded-but-unsent photo on the server (fire and forget). */
function discardOnServer(orderId: string, channel: DiscussionChannel, key: string): void {
  void fetch("/api/discussions/photos/discard", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ orderId, channel, key }),
    keepalive: true,
  }).catch(() => {});
}

function putWithProgress(url: string, file: File, contentType: string, onProgress: (p: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", contentType);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(String(xhr.status))));
    xhr.onerror = () => reject(new Error("network"));
    xhr.send(file);
  });
}

let seq = 0;

/**
 * Photos waiting in a composer: prepared (downscaled), uploaded at once to
 * `discussions/<orderId>/<channel>/…` with progress, removable, retryable.
 * `payload()` = the `attachments` of the message POST.
 */
export function usePhotoDrafts({
  orderId,
  channel,
  t,
}: {
  orderId: string;
  channel: DiscussionChannel;
  t: InboxDictionary;
}) {
  const [drafts, setDrafts] = useState<PhotoDraft[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const draftsRef = useRef(drafts);
  draftsRef.current = drafts;
  const dragDepth = useRef(0);

  const patch = useCallback((localId: string, p: Partial<PhotoDraft>) => {
    setDrafts((prev) => prev.map((d) => (d.localId === localId ? { ...d, ...p } : d)));
  }, []);

  const upload = useCallback(
    async (localId: string, file: File) => {
      patch(localId, { status: "uploading", progress: 0 });
      try {
        const res = await fetch("/api/discussions/photos/upload-url", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ orderId, channel, contentType: file.type, fileSize: file.size, fileName: file.name }),
        });
        if (!res.ok) throw new Error(String(res.status));
        const { uploadUrl, key, contentType } = (await res.json()) as { uploadUrl: string; key: string; contentType: string };
        // Removed (×, panel closed, moved) while the URL was signed: its pending row must go too.
        const gone = () => !draftsRef.current.some((d) => d.localId === localId);
        if (gone()) {
          discardOnServer(orderId, channel, key);
          return;
        }
        await putWithProgress(uploadUrl, file, contentType, (p) => patch(localId, { progress: p }));
        if (gone()) {
          discardOnServer(orderId, channel, key);
          return;
        }
        patch(localId, { status: "done", progress: 1, key, mime: contentType, size: file.size });
      } catch {
        patch(localId, { status: "error" });
      }
    },
    [orderId, channel, patch],
  );

  const addFiles = useCallback(
    (list: FileList | readonly File[] | null | undefined) => {
      const { images, others } = imageFilesOf(list);
      const messages: string[] = [];
      if (others > 0) messages.push(t.photoBadType);
      const room = DISCUSSION_PHOTOS_PER_MESSAGE - draftsRef.current.length;
      if (images.length > room) messages.push(t.photoTooMany(DISCUSSION_PHOTOS_PER_MESSAGE));
      const accepted: File[] = [];
      for (const f of images.slice(0, Math.max(0, room))) {
        const reason = photoRejectReason(f, t);
        if (reason) messages.push(reason);
        else accepted.push(f);
      }
      setError(messages.length ? [...new Set(messages)].join(" · ") : null);
      for (const original of accepted) {
        const localId = `p${++seq}`;
        const previewUrl = URL.createObjectURL(original);
        setDrafts((prev) => [...prev, { localId, previewUrl, fileName: original.name || "photo", status: "preparing", progress: 0 }]);
        void (async () => {
          const prepared = await preparePhoto(original).catch(() => ({ file: original, width: null, height: null }));
          const tooBig = preparedPhotoRejectReason(prepared.file.size, t);
          if (tooBig) {
            setError(tooBig);
            setDrafts((prev) => prev.filter((d) => d.localId !== localId));
            URL.revokeObjectURL(previewUrl);
            return;
          }
          // Dropped while it was being prepared: nothing to upload.
          if (!draftsRef.current.some((d) => d.localId === localId)) return;
          patch(localId, {
            file: prepared.file,
            fileName: prepared.file.name,
            width: prepared.width,
            height: prepared.height,
          });
          await upload(localId, prepared.file);
        })();
      }
    },
    [t, patch, upload],
  );

  const orderChannelRef = useRef({ orderId, channel });
  const remove = useCallback((localId: string) => {
    const d = draftsRef.current.find((x) => x.localId === localId);
    if (d) {
      URL.revokeObjectURL(d.previewUrl);
      // Uploaded but never sent: delete it now instead of leaving it for the cron.
      if (d.key) discardOnServer(orderChannelRef.current.orderId, orderChannelRef.current.channel, d.key);
    }
    setDrafts((prev) => prev.filter((x) => x.localId !== localId));
    setError(null);
  }, []);

  const retry = useCallback(
    (localId: string) => {
      const d = draftsRef.current.find((x) => x.localId === localId);
      if (d?.file) void upload(localId, d.file);
    },
    [upload],
  );

  /** After a successful send (the photos now belong to the message). */
  const clear = useCallback(() => {
    for (const d of draftsRef.current) URL.revokeObjectURL(d.previewUrl);
    draftsRef.current = [];
    setDrafts([]);
    setError(null);
  }, []);

  /** Drop unsent drafts and delete their uploads (panel closed, another order opened). */
  const discardAll = useCallback(() => {
    const { orderId: o, channel: c } = orderChannelRef.current;
    for (const d of draftsRef.current) {
      URL.revokeObjectURL(d.previewUrl);
      if (d.key) discardOnServer(o, c, d.key);
    }
    draftsRef.current = [];
    setDrafts([]);
    setError(null);
  }, []);

  /**
   * The draft photos as files (to attach them in the other conversation:
   * uploads are channel-bound), then drop the drafts and delete their uploads
   * here — no pending row is left behind.
   */
  const takeFiles = useCallback((): File[] => {
    const files = draftsRef.current.map((d) => d.file).filter((f): f is File => f instanceof File);
    discardAll();
    return files;
  }, [discardAll]);

  // Panel closed with unsent photos: delete their uploads.
  useEffect(() => () => discardAll(), [discardAll]);

  // Another order in the same panel (Входящие): drop the drafts of the old one.
  useEffect(() => {
    const prev = orderChannelRef.current;
    if (prev.orderId === orderId && prev.channel === channel) return;
    discardAll();
    orderChannelRef.current = { orderId, channel };
  }, [orderId, channel, discardAll]);

  const payload = useCallback((): AttachmentInput[] => {
    return draftsRef.current
      .filter((d) => d.status === "done" && d.key && d.mime && d.size)
      .map((d) => ({
        key: d.key!,
        fileName: d.fileName,
        mime: d.mime!,
        size: d.size!,
        width: d.width ?? null,
        height: d.height ?? null,
      }));
  }, []);

  /** Ctrl+V / Cmd+V: images are attached; plain text still pastes as usual. */
  const onPaste = useCallback(
    (e: ClipboardEvent) => {
      const images = clipboardImagesToAttach(e.clipboardData);
      if (images.length === 0) return; // text (or nothing) — the browser pastes it as usual
      e.preventDefault();
      addFiles(images);
    },
    [addFiles],
  );

  const dropProps = {
    onDragEnter: (e: DragEvent) => {
      if (!Array.from(e.dataTransfer?.types ?? []).includes("Files")) return;
      e.preventDefault();
      dragDepth.current += 1;
      setDragging(true);
    },
    onDragOver: (e: DragEvent) => {
      if (!Array.from(e.dataTransfer?.types ?? []).includes("Files")) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    },
    onDragLeave: () => {
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setDragging(false);
    },
    onDrop: (e: DragEvent) => {
      if (!e.dataTransfer?.files?.length) return;
      e.preventDefault();
      dragDepth.current = 0;
      setDragging(false);
      addFiles(e.dataTransfer.files);
    },
  };

  const uploading = drafts.some((d) => d.status === "preparing" || d.status === "uploading");
  const failed = drafts.some((d) => d.status === "error");
  const readyCount = drafts.filter((d) => d.status === "done").length;
  /** Why «Send» is disabled because of photos (shown next to it), or null. */
  const blockedReason = uploading ? t.photoUploading : failed ? t.photoFixFailed : null;

  return {
    drafts,
    error,
    setError,
    addFiles,
    remove,
    retry,
    clear,
    discardAll,
    takeFiles,
    payload,
    onPaste,
    dropProps,
    dragging,
    uploading,
    failed,
    readyCount,
    blockedReason,
  };
}
