"use client";

import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent } from "react";
import { DISCUSSION_PHOTOS_PER_MESSAGE, type DiscussionChannel } from "@/lib/discussions/photos";
import type { InboxDictionary } from "@/lib/i18n/inbox/types";
import {
  imageFilesOf,
  photoDraftActions,
  photoPayload,
  type PhotoDraft,
  type PhotoDraftActions,
  type PhotoDraftCell,
} from "./photoDraftActions";

export {
  imageFilesOf,
  photoRejectReason,
  preparedPhotoRejectReason,
  type PhotoDraft,
} from "./photoDraftActions";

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

/** Composer side of photo drafts, wherever they are stored: paste, drop, what blocks «Send». */
export function usePhotoComposer(drafts: PhotoDraft[], error: string | null, actions: PhotoDraftActions, t: InboxDictionary) {
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const addFiles = (list: FileList | readonly File[] | null | undefined) => actions.addFiles(list, t);

  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
  const dropProps = {
    onDragEnter: (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth.current += 1;
      setDragging(true);
    },
    onDragOver: (e: DragEvent) => {
      if (!hasFiles(e)) return;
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
  // A message that came back joined the photos added since.
  const tooMany = drafts.length > DISCUSSION_PHOTOS_PER_MESSAGE;
  return {
    drafts,
    error,
    addFiles,
    remove: actions.remove,
    retry: actions.retry,
    /** Every photo of the draft was sent. */
    clear: () => actions.clearSent(drafts.map((d) => d.localId)),
    payload: () => photoPayload(drafts),
    /** Ctrl+V / Cmd+V: images are attached; plain text still pastes as usual. */
    onPaste: (e: ClipboardEvent) => {
      const images = clipboardImagesToAttach(e.clipboardData);
      if (images.length === 0) return; // text (or nothing) — the browser pastes it as usual
      e.preventDefault();
      addFiles(images);
    },
    dropProps,
    dragging,
    uploading,
    failed: failed || tooMany,
    readyCount: drafts.filter((d) => d.status === "done").length,
    /** Why «Send» is disabled because of photos (shown next to it), or null. */
    blockedReason: uploading ? t.photoUploading : failed ? t.photoFixFailed : tooMany ? t.photoTooMany(DISCUSSION_PHOTOS_PER_MESSAGE) : null,
  };
}

/** Drafts of one composer: the uploads read them outside React, the composer is told about each change. */
function localCell(onChange: (drafts: PhotoDraft[]) => void, setError: (message: string | null) => void): PhotoDraftCell {
  let current: PhotoDraft[] = [];
  return {
    get: () => current,
    update: (fn) => {
      current = fn(current);
      onChange(current);
    },
    setError,
  };
}

/**
 * Photo drafts that live and die with their composer (the client's cabinet):
 * leaving it with unsent photos deletes their uploads. Staff panels keep them
 * in the draft store instead (`useComposerDraft`).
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
  const actions = useMemo(
    () => photoDraftActions(localCell(setDrafts, setError), { orderId, channel }),
    [orderId, channel],
  );
  // Composer closed or another order: delete the unsent uploads.
  useEffect(() => () => void actions.discardAll(), [actions]);
  return usePhotoComposer(drafts, error, actions, t);
}
