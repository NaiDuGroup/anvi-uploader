import {
  DISCUSSION_PHOTO_MAX_BYTES,
  DISCUSSION_PHOTOS_PER_MESSAGE,
  PENDING_PHOTO_MAX_AGE_MS,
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
  /** The picked file, then its prepared (downscaled) version. */
  file?: File;
  key?: string;
  /** When the upload finished (epoch ms): an unsent one is removed by the server after a day. */
  uploadedAt?: number;
  mime?: string;
  size?: number;
  width?: number | null;
  height?: number | null;
};

/** Where the drafts live: the composer itself (cabinet) or the staff draft store (they outlive the panel). */
export type PhotoDraftCell = {
  get: () => PhotoDraft[];
  update: (fn: (prev: PhotoDraft[]) => PhotoDraft[]) => void;
  setError: (message: string | null) => void;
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

/** Uploads kept longer than this in a draft are sent again: the server removes unsent ones after a day. */
const REUPLOAD_AFTER_MS = PENDING_PHOTO_MAX_AGE_MS * 0.8;

export function isStaleUpload(d: Pick<PhotoDraft, "status" | "uploadedAt">, now: number): boolean {
  return d.status === "done" && d.uploadedAt !== undefined && now - d.uploadedAt > REUPLOAD_AFTER_MS;
}

/** Discard an uploaded-but-unsent photo on the server (fire and forget; a failure is left to the daily cron). */
async function discardOnServer(orderId: string, channel: DiscussionChannel, key: string): Promise<void> {
  await fetch("/api/discussions/photos/discard", {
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
 *
 * No React: everything works on the `cell`, so an upload that is running goes
 * on when its panel is closed and the draft is kept. A draft that is gone from
 * the cell (×, sent, dropped) has its upload deleted, even one still running.
 */
export function photoDraftActions(cell: PhotoDraftCell, { orderId, channel }: { orderId: string; channel: DiscussionChannel }) {
  const patch = (localId: string, p: Partial<PhotoDraft>) =>
    cell.update((prev) => prev.map((d) => (d.localId === localId ? { ...d, ...p } : d)));
  const gone = (localId: string) => !cell.get().some((d) => d.localId === localId);

  const upload = async (localId: string, file: File) => {
    patch(localId, { status: "uploading", progress: 0, key: undefined, uploadedAt: undefined });
    try {
      const res = await fetch("/api/discussions/photos/upload-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId, channel, contentType: file.type, fileSize: file.size, fileName: file.name }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const { uploadUrl, key, contentType } = (await res.json()) as { uploadUrl: string; key: string; contentType: string };
      // Removed (×, dropped, moved) while the URL was signed: its pending row must go too.
      if (gone(localId)) return void discardOnServer(orderId, channel, key);
      await putWithProgress(uploadUrl, file, contentType, (p) => patch(localId, { progress: p }));
      if (gone(localId)) return void discardOnServer(orderId, channel, key);
      patch(localId, { status: "done", progress: 1, key, uploadedAt: Date.now(), mime: contentType, size: file.size });
    } catch {
      patch(localId, { status: "error" });
    }
  };

  const addFiles = (list: FileList | readonly File[] | null | undefined, t: InboxDictionary) => {
    const { images, others } = imageFilesOf(list);
    const messages: string[] = [];
    if (others > 0) messages.push(t.photoBadType);
    const room = DISCUSSION_PHOTOS_PER_MESSAGE - cell.get().length;
    if (images.length > room) messages.push(t.photoTooMany(DISCUSSION_PHOTOS_PER_MESSAGE));
    const accepted: File[] = [];
    for (const f of images.slice(0, Math.max(0, room))) {
      const reason = photoRejectReason(f, t);
      if (reason) messages.push(reason);
      else accepted.push(f);
    }
    for (const original of accepted) {
      const localId = `p${++seq}`;
      const previewUrl = URL.createObjectURL(original);
      // The file is kept from the first moment: a photo moved while it is prepared is not lost.
      cell.update((prev) => [
        ...prev,
        { localId, previewUrl, fileName: original.name || "photo", status: "preparing", progress: 0, file: original },
      ]);
      void (async () => {
        const prepared = await preparePhoto(original).catch(() => ({ file: original, width: null, height: null }));
        const tooBig = preparedPhotoRejectReason(prepared.file.size, t);
        if (tooBig) {
          cell.update((prev) => prev.filter((d) => d.localId !== localId));
          cell.setError(tooBig);
          URL.revokeObjectURL(previewUrl);
          return;
        }
        // Dropped while it was being prepared: nothing to upload.
        if (gone(localId)) return;
        patch(localId, { file: prepared.file, fileName: prepared.file.name, width: prepared.width, height: prepared.height });
        await upload(localId, prepared.file);
      })();
    }
    cell.setError(messages.length ? [...new Set(messages)].join(" · ") : null);
  };

  /** Uploaded but never sent: delete it now instead of leaving it for the cron. */
  const drop = (list: readonly PhotoDraft[]): Promise<unknown> => {
    const ids = new Set(list.map((d) => d.localId));
    cell.update((prev) => prev.filter((d) => !ids.has(d.localId)));
    for (const d of list) URL.revokeObjectURL(d.previewUrl);
    return Promise.all(list.map((d) => (d.key ? discardOnServer(orderId, channel, d.key) : null)));
  };

  return {
    addFiles,
    remove: (localId: string) => {
      void drop(cell.get().filter((d) => d.localId === localId));
      cell.setError(null);
    },
    retry: (localId: string) => {
      const d = cell.get().find((x) => x.localId === localId);
      if (d?.file) void upload(localId, d.file);
    },
    /** After a successful send (the photos now belong to the message): only those that were sent. */
    clearSent: (localIds: readonly string[]) => {
      const sent = cell.get().filter((d) => localIds.includes(d.localId));
      cell.update((prev) => prev.filter((d) => !localIds.includes(d.localId)));
      for (const d of sent) URL.revokeObjectURL(d.previewUrl);
      cell.setError(null);
    },
    /** Drop every unsent photo and delete the uploads. */
    discardAll: () => {
      const done = drop(cell.get());
      cell.setError(null);
      return done;
    },
    /** Before a logout: delete the uploads, keep the photos in the draft. Returns «send them up again». */
    releaseUploads: async (): Promise<() => void> => {
      const uploaded = cell.get().filter((d) => d.key && d.file);
      for (const d of uploaded) patch(d.localId, { status: "uploading", progress: 0, key: undefined, uploadedAt: undefined });
      await Promise.all(uploaded.map((d) => discardOnServer(orderId, channel, d.key!)));
      return () => {
        for (const d of uploaded) if (!gone(d.localId)) void upload(d.localId, d.file!);
      };
    },
    /**
     * Up to `max` photos as files, to attach them in the other conversation
     * (uploads are bound to one channel); their uploads here are deleted. The
     * rest stay in this draft.
     */
    takeFiles: (max: number): File[] => {
      const taken = cell.get().filter((d) => d.file).slice(0, Math.max(0, max));
      void drop(taken);
      return taken.map((d) => d.file!);
    },
    /** Uploads close to the server's one-day limit are sent again. True when there were any. */
    refreshStale: (now = Date.now()): boolean => {
      const stale = cell.get().filter((d) => isStaleUpload(d, now) && d.file);
      for (const d of stale) void upload(d.localId, d.file!);
      return stale.length > 0;
    },
  };
}

export type PhotoDraftActions = ReturnType<typeof photoDraftActions>;

/** The `attachments` of the message POST. */
export function photoPayload(drafts: readonly PhotoDraft[]): AttachmentInput[] {
  return drafts
    .filter((d) => d.status === "done" && d.key && d.mime && d.size)
    .map((d) => ({
      key: d.key!,
      fileName: d.fileName,
      mime: d.mime!,
      size: d.size!,
      width: d.width ?? null,
      height: d.height ?? null,
    }));
}
