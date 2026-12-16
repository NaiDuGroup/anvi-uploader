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

/** Why a file cannot be attached, or null. */
export function photoRejectReason(file: File, t: InboxDictionary): string | null {
  if (!discussionPhotoExt(file.type)) return t.photoBadType;
  if (file.size > DISCUSSION_PHOTO_MAX_BYTES) return t.photoTooLarge(DISCUSSION_PHOTO_MAX_BYTES / 1024 / 1024);
  return null;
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
          body: JSON.stringify({ orderId, channel, contentType: file.type, fileSize: file.size }),
        });
        if (!res.ok) throw new Error(String(res.status));
        const { uploadUrl, key, contentType } = (await res.json()) as { uploadUrl: string; key: string; contentType: string };
        await putWithProgress(uploadUrl, file, contentType, (p) => patch(localId, { progress: p }));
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
          if (prepared.file.size > DISCUSSION_PHOTO_MAX_BYTES) {
            setError(t.photoTooLarge(DISCUSSION_PHOTO_MAX_BYTES / 1024 / 1024));
            setDrafts((prev) => prev.filter((d) => d.localId !== localId));
            URL.revokeObjectURL(previewUrl);
            return;
          }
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

  const remove = useCallback((localId: string) => {
    setDrafts((prev) => {
      const d = prev.find((x) => x.localId === localId);
      if (d) URL.revokeObjectURL(d.previewUrl);
      return prev.filter((x) => x.localId !== localId);
    });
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
    setDrafts([]);
    setError(null);
  }, []);

  useEffect(
    () => () => {
      for (const d of draftsRef.current) URL.revokeObjectURL(d.previewUrl);
    },
    [],
  );

  // Another order in the same panel (Входящие): drop the drafts.
  const orderRef = useRef(orderId);
  useEffect(() => {
    if (orderRef.current === orderId) return;
    orderRef.current = orderId;
    clear();
  }, [orderId, clear]);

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
      const { images } = imageFilesOf(e.clipboardData?.files);
      if (images.length === 0) return;
      const hasText = Array.from(e.clipboardData.types ?? []).includes("text/plain");
      if (!hasText) e.preventDefault();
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

  return { drafts, error, setError, addFiles, remove, retry, clear, payload, onPaste, dropProps, dragging, uploading, failed, readyCount };
}
