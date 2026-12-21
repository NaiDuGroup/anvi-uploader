"use client";

import { useEffect, useMemo } from "react";
import { create } from "zustand";
import { photoDraftActions, type PhotoDraftActions } from "@/components/discussions/photoDraftActions";
import { usePhotoComposer } from "@/components/discussions/usePhotoDrafts";
import {
  afterSend,
  draftKey,
  EMPTY_DRAFT,
  isIdleDraft,
  joinDraftTexts,
  sendFailed,
  startSend,
  type ComposerDraft,
  type DraftChannel,
  type Outgoing,
} from "@/lib/comments/composerDrafts";
import { forgetMentionableStaff } from "@/lib/comments/mentionableStaffClient";
import type { Conversation } from "@/lib/comments/notices";
import { DISCUSSION_PHOTOS_PER_MESSAGE } from "@/lib/discussions/photos";
import type { InboxDictionary } from "@/lib/i18n/inbox/types";

/**
 * Discussions of orders, whatever page they are opened from: the wide window
 * over the page (one for the whole admin app, drawn by the shell), the unsent
 * messages of every conversation, and which conversations are on screen.
 */

export type DiscussionTarget = {
  orderId: string;
  /** Null when the opener does not know it: the window shows it once the order is loaded. */
  orderNumber: number | null;
  channel: DraftChannel;
  /** Line thread to open; null = «Весь заказ». */
  lineId: string | null;
};

interface DiscussionsState {
  /** The window over the page (null = closed). `n` changes with every opening. */
  target: (DiscussionTarget & { n: number }) | null;
  open: (target: DiscussionTarget) => void;
  close: () => void;
  /** Unsent messages by `draftKey(order, channel)`: kept until sent or cleared. */
  drafts: Readonly<Record<string, ComposerDraft>>;
  /** Whose drafts these are: another user in the same tab never sees them. */
  ownerId: string | null;
  /** Conversations on screen now (a window, «Входящие») and their thread: no notice about them. */
  openConversations: Conversation[];
  /** Discussion windows drawn over the page now. */
  windows: number;
}

let openings = 0;

export const useDiscussions = create<DiscussionsState>((set) => ({
  target: null,
  open: (target) => set({ target: { ...target, n: ++openings } }),
  close: () => set({ target: null }),
  drafts: {},
  ownerId: null,
  openConversations: [],
  windows: 0,
}));

/** The calling panel shows this conversation (`lineId`: only that line's thread) while it is mounted. */
export function useConversationOnScreen(orderId: string, channel: Conversation["channel"], lineId: string | null = null): void {
  useEffect(() => {
    const mine: Conversation = { orderId, channel, lineId };
    useDiscussions.setState((s) => ({ openConversations: [...s.openConversations, mine] }));
    return () => useDiscussions.setState((s) => ({ openConversations: s.openConversations.filter((c) => c !== mine) }));
  }, [orderId, channel, lineId]);
}

// ── unsent messages ──

export function readDraft(orderId: string, channel: DraftChannel): ComposerDraft {
  return useDiscussions.getState().drafts[draftKey(orderId, channel)] ?? EMPTY_DRAFT;
}

export function updateDraft(orderId: string, channel: DraftChannel, change: (d: ComposerDraft) => ComposerDraft): void {
  const key = draftKey(orderId, channel);
  useDiscussions.setState((s) => {
    const next = change(s.drafts[key] ?? EMPTY_DRAFT);
    if (!isIdleDraft(next)) return { drafts: { ...s.drafts, [key]: next } };
    if (!s.drafts[key]) return s;
    const rest = { ...s.drafts };
    delete rest[key];
    return { drafts: rest };
  });
}

/** Photos of one draft. They work on the store, so a closed panel does not stop an upload. */
export function draftPhotoActions(orderId: string, channel: DraftChannel): PhotoDraftActions {
  return photoDraftActions(
    {
      get: () => readDraft(orderId, channel).photos,
      update: (fn) => updateDraft(orderId, channel, (d) => ({ ...d, photos: fn(d.photos) })),
      setError: (photoError) => updateDraft(orderId, channel, (d) => ({ ...d, photoError })),
    },
    { orderId, channel },
  );
}

/** Take the message out of the composer to send it. Null = one is on its way already (a second Enter). */
export function beginSend(orderId: string, channel: DraftChannel, lineId: string | null = null): Outgoing | null {
  if (readDraft(orderId, channel).sending) return null;
  updateDraft(orderId, channel, (d) => startSend(d, lineId));
  return readDraft(orderId, channel).sending;
}

/** The answer came. On the store, not on a panel: it may be closed or show another order by now. */
export function endSend(orderId: string, channel: DraftChannel, sent: Outgoing, result: "sent" | "failed" | "photosGone"): void {
  updateDraft(orderId, channel, (d) =>
    result === "sent" ? afterSend(d, sent) : sendFailed(d, sent, { photosGone: result === "photosGone" }),
  );
  if (result !== "failed") for (const p of sent.photos) URL.revokeObjectURL(p.previewUrl);
}

/** The unsent message of a conversation and its photos, for the panel that shows it. */
export function useComposerDraft(orderId: string, channel: DraftChannel, t: InboxDictionary) {
  const draft = useDiscussions((s) => s.drafts[draftKey(orderId, channel)] ?? EMPTY_DRAFT);
  const actions = useMemo(() => draftPhotoActions(orderId, channel), [orderId, channel]);
  const photos = usePhotoComposer(draft.photos, draft.photoError, actions, t);
  useEffect(() => {
    actions.refreshStale();
    // «Only JPG, PNG…» is about what was just tried, not about the kept draft.
    return () => updateDraft(orderId, channel, (d) => ({ ...d, photoError: null }));
  }, [actions, orderId, channel]);
  return {
    draft,
    update: (change: Partial<ComposerDraft> | ((d: ComposerDraft) => ComposerDraft)) =>
      updateDraft(orderId, channel, typeof change === "function" ? change : (d) => ({ ...d, ...change })),
    photos,
    refreshStalePhotos: actions.refreshStale,
  };
}

/**
 * «Перенести в комментарии»: the client chat draft joins the comments draft of
 * the order. Photos are uploaded again there (an upload is bound to one
 * conversation); those over the limit of a message stay in the client chat. A
 * text over the limit is moved whole: the composer says it is too long.
 */
export function moveDraftToComments(orderId: string, t: InboxDictionary): void {
  const text = readDraft(orderId, "client").text;
  updateDraft(orderId, "client", (d) => ({ ...d, text: "" }));
  updateDraft(orderId, "comments", (d) => ({ ...d, text: joinDraftTexts(d.text, text), lineId: d.lineId ?? null, moved: true }));
  const room = DISCUSSION_PHOTOS_PER_MESSAGE - readDraft(orderId, "comments").photos.length;
  const files = draftPhotoActions(orderId, "client").takeFiles(room);
  if (files.length > 0) draftPhotoActions(orderId, "comments").addFiles(files, t);
}

/**
 * Logout: unsent messages are forgotten only when the session has really ended.
 * Their uploads are deleted before (that needs the session); when `logout`
 * fails, the photos are sent up again and nothing is lost.
 */
export async function logoutWithDrafts(logout: () => Promise<Response | null>): Promise<Response | null> {
  const restore = await Promise.all(
    Object.keys(useDiscussions.getState().drafts).map((key) => {
      const [orderId, channel] = key.split("|") as [string, DraftChannel];
      return draftPhotoActions(orderId, channel).releaseUploads();
    }),
  );
  const res = await logout();
  if (res?.ok) forgetDrafts();
  else for (const upload of restore) upload();
  return res;
}

function forgetDrafts(): void {
  for (const d of Object.values(useDiscussions.getState().drafts)) {
    for (const p of [...d.photos, ...(d.sending?.photos ?? [])]) URL.revokeObjectURL(p.previewUrl);
  }
  useDiscussions.setState({ drafts: {}, target: null });
}

/**
 * The shell shows this user. After a session ended and somebody else signed in
 * without a page reload, nothing of the previous one may remain: drafts, the
 * open window, who «me» is. True when the user changed.
 */
export function bindDiscussionsTo(userId: string): boolean {
  const { ownerId } = useDiscussions.getState();
  if (ownerId === userId) return false;
  // The uploads belong to the previous user's session: the daily cleanup removes them.
  forgetDrafts();
  useDiscussions.setState({ ownerId: userId });
  if (ownerId === null) return false;
  forgetMentionableStaff();
  return true;
}
